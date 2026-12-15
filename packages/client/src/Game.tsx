import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CellId,
  GameState,
  HintCategory,
  LogEntry,
  askTargets,
  cellMatches,
  clueText,
  cubeCells,
  hasOwnDisc,
  hintText,
  hintVotesNeeded,
  searchCells,
  searchDiscCells,
  structureAt,
} from "@cryptid/engine";
import { Board, COLOR_NAME, TERRAIN_NAME } from "./Board";
import { PLAYER_COLORS } from "./colors";
import { HistoryItem, Part, cellName, historyItems, lastActionCell, turnNumber } from "./history";
import { MARKS, MARK_SYM, Mark, Notebook, clearMarks, cycleMark, loadNotebook, notebookKey, saveNotebook, setAbout, toggleMark } from "./notebook";
import type { ClientAction, ClientView } from "./net";

/**
 * Режимы выбора на поле:
 *  - pick: выбрать клетку для Вопроса/Поиска;
 *  - disc: Поиск на клетке, где уже есть свой диск — выбрать другую клетку для диска.
 */
type Pick = { kind: "none" } | { kind: "disc"; searchCell: CellId };

const storage = typeof localStorage !== "undefined" ? localStorage : undefined;

export function Game({ roomId, view, send }: { roomId: string; view: ClientView; send: (a: ClientAction) => void }) {
  const g = view.game!;
  const seats = view.seats!;
  const names = seats.map((x) => x.name);
  const me = view.mySeat;
  // Своя заметка у клиента есть, чужих — нет. Проверки движка используют только заметку игрока,
  // за которого спрашивают, поэтому их можно вызывать на виде игрока.
  const s = g as unknown as GameState;
  const [selected, setSelected] = useState<CellId | null>(null);
  const [pick, setPick] = useState<Pick>({ kind: "none" });
  const [hover, setHover] = useState<CellId | null>(null);
  const [highlight, setHighlight] = useState<CellId[]>([]);
  const [tool, setTool] = useState<Mark | null>(null);
  const [showMine, setShowMine] = useState(false);

  // ---------- личный блокнот ----------
  const nbKey = me !== null ? notebookKey(roomId, me) : null;
  const [nb, setNb] = useState<Notebook>(() => loadNotebook(storage, nbKey ?? ""));
  useEffect(() => setNb(loadNotebook(storage, nbKey ?? "")), [nbKey]);
  const updateNb = useCallback(
    (f: (n: Notebook) => Notebook) =>
      setNb((prev) => {
        const next = f(prev);
        if (nbKey) saveNotebook(storage, nbKey, next);
        return next;
      }),
    [nbKey],
  );

  const finished = g.phase === "finished";
  const myTurn = me !== null && g.current === me && !finished;
  const lastCell = useMemo(() => lastActionCell(g.log), [g.log]);
  const lastAdded = useMemo(() => lastAddedTokens(g.log), [g.log]);
  const history = useMemo(() => historyItems(g.log), [g.log]);

  // после любого изменения партии сбрасываем выбор
  useEffect(() => {
    setSelected(null);
    setPick({ kind: "none" });
  }, [g.log.length, g.phase, g.current]);

  // «Ваш ход» в заголовке вкладки — видно, даже если вкладка в фоне
  useEffect(() => {
    document.title = finished ? "Партия окончена — Криптид" : myTurn ? "● Ваш ход — Криптид" : "Криптид онлайн";
    return () => {
      document.title = "Криптид онлайн";
    };
  }, [myTurn, finished]);

  // Esc — отмена выбора и выход из режима блокнота
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setSelected(null);
      setPick({ kind: "none" });
      setTool(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const myCells = useMemo(() => {
    if (!showMine || !g.myClue) return null;
    return new Set(s.board.cells.filter((c) => cellMatches(s.board, g.myClue!, c.id)).map((c) => c.id));
  }, [showMine, g.myClue, s.board]);

  let allowed: Set<CellId> | null = null;
  let prompt = "";
  if (finished) {
    prompt = "";
  } else if (!myTurn) {
    prompt = waitingText(g.phase, seats[g.current].name);
  } else if (g.phase === "setup") {
    allowed = new Set(cubeCells(s, me!));
    prompt = "Поставьте стартовый куб: выберите подсвеченную клетку, где по вашей заметке Криптида нет.";
  } else if (g.phase === "penalty") {
    allowed = new Set(cubeCells(s, me!));
    prompt = "Штрафной куб: выберите подсвеченную клетку, где по вашей заметке Криптида нет.";
  } else if (pick.kind === "disc") {
    allowed = new Set(searchDiscCells(s, me!, pick.searchCell));
    prompt = "Ваш диск уже стоит на этой клетке. Выберите другую подходящую клетку для диска.";
  } else {
    const can = new Set<CellId>();
    const sc = new Set(searchCells(s, me!));
    for (const c of s.board.cells) if (sc.has(c.id) || askTargets(s, me!, c.id).length > 0) can.add(c.id);
    allowed = can;
    prompt = selected === null ? "Ваш ход! Выберите клетку для Вопроса или Поиска." : "Выберите действие для клетки.";
  }
  // в режиме блокнота поле не затемняем: пометки можно ставить где угодно
  const boardAllowed = tool ? null : allowed;

  const onCell = (id: CellId) => {
    if (tool) {
      if (me !== null) updateNb((n) => toggleMark(n, id, tool));
      return;
    }
    if (!myTurn || !allowed?.has(id)) return;
    if (g.phase === "setup") send({ type: "placeStartCube", cell: id });
    else if (g.phase === "penalty") send({ type: "placePenaltyCube", cell: id });
    else if (pick.kind === "disc") send({ type: "search", cell: pick.searchCell, discCell: id });
    else setSelected(id);
  };
  const onMark = useCallback((id: CellId) => updateNb((n) => cycleMark(n, id)), [updateNb]);

  const doSearch = (cell: CellId) => {
    if (hasOwnDisc(s, me!, cell) && searchDiscCells(s, me!, cell).length > 0) {
      setPick({ kind: "disc", searchCell: cell });
      setSelected(cell);
    } else send({ type: "search", cell });
  };

  const targets = selected !== null && myTurn && g.phase === "turn" && pick.kind === "none" ? askTargets(s, me!, selected) : [];
  const canSearch = selected !== null && myTurn && g.phase === "turn" && pick.kind === "none" && searchCells(s, me!).includes(selected);

  const P = ({ p }: { p: number }) => <PlayerName p={p} name={names[p]} me={me} />;

  return (
    <div className="game" data-seat={me ?? ""} data-phase={g.phase} data-current={g.current}>
      <header className="topbar">
        <span className="logo">Криптид</span>
        <span className="chip">{g.mode === "advanced" ? "Продвинутый режим" : "Стандартный режим"}</span>
        {!finished && g.phase !== "setup" && <span className="chip">Ход {turnNumber(g.log)}</span>}
        {!finished && (
          <span className={"turn" + (myTurn ? " mine" : "")} data-testid="turn">
            {myTurn ? (
              "Ваш ход!"
            ) : (
              <>
                Ходит <P p={g.current} />
              </>
            )}
          </span>
        )}
        {finished && <span className="turn">Партия окончена</span>}
      </header>

      <div className="board-wrap">
        <Board
          board={g.board}
          tokens={g.tokens}
          allowed={boardAllowed}
          selected={selected}
          lastCell={lastCell}
          lastAdded={lastAdded}
          answer={g.answer}
          highlight={highlight}
          marks={nb.marks}
          myCells={myCells}
          onCellClick={onCell}
          onCellMark={onMark}
          onCellHover={setHover}
        />
        <CellInfo cell={hover} g={s} names={names} mark={hover !== null ? nb.marks[hover] : undefined} />
      </div>

      <aside className="panel">
        {me !== null && (
          <section className="me">
            <div className="who">
              <Swatch p={me} /> Вы: <b>{seats[me].name}</b>
            </div>
            <div className={"clue" + (g.myClue?.negated ? " neg" : "")} data-testid="my-clue">
              <span className="clue-label">Моя заметка</span>
              {g.myClue ? clueText(g.myClue) : ""}
            </div>
            {!finished && (
              <label className="check">
                <input type="checkbox" checked={showMine} onChange={(e) => setShowMine(e.target.checked)} data-testid="show-mine" /> Показать клетки,
                подходящие по моей заметке
              </label>
            )}
          </section>
        )}

        {finished ? (
          <section className="result" data-testid="result">
            {g.endReason === "found" ? (
              <h2>
                <Swatch p={g.winner!} /> {seats[g.winner!].name} {g.winner === me ? "(вы) " : ""}нашёл(ла) Криптида!
              </h2>
            ) : (
              <h2>Партия прервана: игрок не вернулся вовремя.</h2>
            )}
            <p>Логово отмечено звездой ★ на поле.</p>
            <h3>Заметки всех игроков</h3>
            <ul className="clues">
              {g.clues.map((c, i) => (
                <li key={i}>
                  <Swatch p={i} /> <b>{seats[i].name}:</b> {c ? clueText(c) : "?"}
                </li>
              ))}
            </ul>
            <a className="button" href={location.pathname}>
              Новая игра
            </a>
          </section>
        ) : (
          <section className={"prompt" + (myTurn ? " mine" : "")} data-testid="prompt">
            <p>{tool ? `Режим блокнота: нажимайте на клетки, чтобы ставить «${MARK_SYM[tool]}». Ход сейчас не делается.` : prompt}</p>
            {tool && (
              <button className="ghost" onClick={() => setTool(null)}>
                Выйти из режима блокнота
              </button>
            )}
            {!tool && selected !== null && pick.kind === "none" && myTurn && g.phase === "turn" && (
              <div className="actions">
                <div className="cell-name">Клетка {cellName(selected)}</div>
                {targets.length > 0 && (
                  <div>
                    Спросить:{" "}
                    {targets.map((t) => (
                      <button key={t} onClick={() => send({ type: "ask", cell: selected, target: t })} data-testid={`ask-${t}`}>
                        <Swatch p={t} /> {seats[t].name}
                      </button>
                    ))}
                  </div>
                )}
                {targets.length === 0 && <div className="cell-name">Спросить про эту клетку некого: у всех соперников тут уже есть фишка.</div>}
                {canSearch && (
                  <button className="search" onClick={() => doSearch(selected)} data-testid="search">
                    Искать здесь (Поиск)
                  </button>
                )}
                <button className="ghost" onClick={() => setSelected(null)}>
                  Отмена
                </button>
              </div>
            )}
            {!tool && pick.kind === "disc" && (
              <button className="ghost" onClick={() => setPick({ kind: "none" })}>
                Отмена
              </button>
            )}
          </section>
        )}

        <HintBox hintRevealed={g.hintRevealed} hint={g.hint} votes={g.hintVotes} names={names} me={me} finished={finished} send={send} />

        <section className="players">
          <h3>Игроки (по порядку хода)</h3>
          <ol>
            {seats.map((p, i) => {
              const own = g.tokens.flat().filter((t) => t.player === i);
              return (
                <li key={i} className={i === g.current && !finished ? "current" : ""}>
                  <Swatch p={i} /> {p.name}
                  {i === me ? " (вы)" : ""}
                  <span className="counts" title="Диски и кубы на поле">
                    ● {own.filter((t) => t.kind === "disc").length} ■ {own.filter((t) => t.kind === "cube").length}
                  </span>
                  {!p.connected && <WaitLeft seconds={p.secondsLeft} />}
                </li>
              );
            })}
          </ol>
        </section>

        {me !== null && (
          <section className="notebook" data-testid="notebook">
            <h3>Мой блокнот</h3>
            <p className="hint">Пометки видите только вы. Выберите значок и нажимайте на клетки, или щёлкайте по клетке правой кнопкой мыши.</p>
            <div className="tools">
              {MARKS.map((m) => (
                <button
                  key={m.mark}
                  className={"tool mark-" + m.mark + (tool === m.mark ? " on" : "")}
                  title={m.title}
                  onClick={() => setTool(tool === m.mark ? null : m.mark)}
                  data-testid={`tool-${m.mark}`}
                >
                  {m.sym}
                </button>
              ))}
              <ClearButton onClear={() => updateNb(clearMarks)} />
            </div>
            {seats.map((p, i) =>
              i === me ? null : (
                <label key={i} className="about">
                  <span>
                    <Swatch p={i} /> Догадки о заметке {p.name}:
                  </span>
                  <textarea
                    rows={2}
                    value={nb.about[i] ?? ""}
                    placeholder="например: не вода; рядом с медведями?"
                    onChange={(e) => updateNb((n) => setAbout(n, i, e.target.value))}
                  />
                </label>
              ),
            )}
          </section>
        )}

        <section className="log">
          <h3>История ходов</h3>
          <p className="hint">Наведите на запись — клетка подсветится на поле.</p>
          <ol reversed data-testid="history">
            {[...history].reverse().map((h) => (
              <HistoryRow key={h.index} h={h} names={names} me={me} onHover={setHighlight} />
            ))}
          </ol>
        </section>

        <details className="legend">
          <summary>Обозначения</summary>
          <p>
            ● диск — «здесь может быть», ■ куб — «здесь нет». ▲ монумент, ⌂ хижина. Чёрный пунктир — территория медведей, красная линия —
            ягуаров. Белый пунктир — клетка последнего хода. Клетки названы как в «Морском бое»: буква столбца и номер ряда (В5).
          </p>
          <p>Esc — отменить выбор.</p>
        </details>
      </aside>
    </div>
  );
}

/** Стирание пометок с подтверждением вторым нажатием (без окна confirm, оно блокирует вкладку). */
function ClearButton({ onClear }: { onClear: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      className={"ghost small" + (armed ? " danger" : "")}
      onClick={() => {
        if (armed) {
          onClear();
          setArmed(false);
        } else setArmed(true);
      }}
    >
      {armed ? "Точно стереть все?" : "Стереть пометки"}
    </button>
  );
}

function HintBox(props: {
  hintRevealed: boolean;
  hint: HintCategory | null;
  votes: boolean[];
  names: string[];
  me: number | null;
  finished: boolean;
  send: (a: ClientAction) => void;
}) {
  const { hintRevealed, hint, votes, names, me, finished, send } = props;
  const n = names.length;
  const need = hintVotesNeeded(n);
  const count = votes.filter(Boolean).length;
  if (hintRevealed && hint) {
    return (
      <section className="hintbox open" data-testid="hint">
        <h3>💡 Общая подсказка</h3>
        <p className="hint-text">{hintText(hint)}</p>
      </section>
    );
  }
  if (finished) {
    return hint ? (
      <section className="hintbox" data-testid="hint">
        <h3>Общая подсказка (не открывалась)</h3>
        <p className="hint-text">{hintText(hint)}</p>
      </section>
    ) : null;
  }
  const mine = me !== null && votes[me];
  return (
    <section className="hintbox" data-testid="hint">
      <h3>Общая подсказка</h3>
      <p className="hint">
        Откроется для всех, когда согласятся {need === n ? "все игроки" : `${need} из ${n} игроков`}. Голосовать и отзывать голос можно в любой
        момент.
      </p>
      <div className="votes">
        <span className="vote-count" data-testid="vote-count">
          Голосов: {count} из {need}
        </span>
        {votes.map((v, i) => (v ? <span key={i} className="voter" style={{ borderColor: PLAYER_COLORS[i] }}>{names[i]}</span> : null))}
      </div>
      {me !== null && (
        <button className={mine ? "ghost" : ""} onClick={() => send({ type: "voteHint", agree: !mine })} data-testid="vote-hint">
          {mine ? "Отозвать голос" : "Голосую за подсказку"}
        </button>
      )}
    </section>
  );
}

function HistoryRow({ h, names, me, onHover }: { h: HistoryItem; names: string[]; me: number | null; onHover: (c: CellId[]) => void }) {
  return (
    <li
      className={"h-" + h.kind + (h.success ? " success" : "")}
      onMouseEnter={() => onHover(h.cells)}
      onMouseLeave={() => onHover([])}
      onClick={() => onHover(h.cells)}
    >
      <span className="h-icon">{h.icon}</span>
      <span>
        {h.parts.map((p, i) => (
          <PartView key={i} p={p} names={names} me={me} />
        ))}
      </span>
    </li>
  );
}

function PartView({ p, names, me }: { p: Part; names: string[]; me: number | null }) {
  switch (p.t) {
    case "text":
      return <>{p.v}</>;
    case "player":
      return <PlayerName p={p.p} name={names[p.p]} me={me} />;
    case "cell":
      return <b className="cellref">{cellName(p.c)}</b>;
    case "token":
      return (
        <span className={"tok " + p.kind} style={{ background: PLAYER_COLORS[p.p] }} title={p.kind === "disc" ? "диск" : "куб"}>
          {p.kind === "disc" ? "диск" : "куб"}
        </span>
      );
  }
}

function PlayerName({ p, name, me }: { p: number; name: string; me: number | null }) {
  return (
    <span className="pname" style={{ borderBottomColor: PLAYER_COLORS[p] }}>
      {name}
      {p === me ? " (вы)" : ""}
    </span>
  );
}

/** Строка под полем: что за клетка под курсором. */
function CellInfo({ cell, g, names, mark }: { cell: CellId | null; g: GameState; names: string[]; mark: Mark | undefined }) {
  if (cell === null) return <div className="cellinfo muted">Наведите мышь на клетку, чтобы увидеть, что на ней.</div>;
  const c = g.board.cells[cell];
  const st = structureAt(g.board, cell);
  const parts = [TERRAIN_NAME[c.terrain]];
  if (c.animal) parts.push(`территория ${c.animal === "B" ? "медведей" : "ягуаров"}`);
  if (st) parts.push(`${st.kind === "monument" ? "монумент" : "хижина"} (${COLOR_NAME[st.color]})`);
  const toks = g.tokens[cell];
  return (
    <div className="cellinfo" data-testid="cellinfo">
      <b>{cellName(cell)}</b>: {parts.join(", ")}
      {toks.length > 0 && (
        <>
          {" · "}
          {toks.map((t, i) => (
            <span key={i} className={"tok " + t.kind} style={{ background: PLAYER_COLORS[t.player] }}>
              {names[t.player]}: {t.kind === "disc" ? "диск" : "куб"}
            </span>
          ))}
        </>
      )}
      {mark && <span className="mymark"> · моя пометка {MARK_SYM[mark]}</span>}
    </div>
  );
}

function Swatch({ p }: { p: number }) {
  return <span className="swatch" style={{ background: PLAYER_COLORS[p] }} />;
}

function waitingText(phase: string, name: string): string {
  if (phase === "setup") return `${name} ставит стартовый куб.`;
  if (phase === "penalty") return `${name} ставит штрафной куб.`;
  return `Ходит ${name}. Пока можно делать пометки в блокноте.`;
}

/** Какие фишки появились последним действием — для поочерёдной анимации ответов на Поиск. */
function lastAddedTokens(log: LogEntry[]): { cell: CellId; count: number } | null {
  const e = log.at(-1);
  if (!e) return null;
  switch (e.type) {
    case "ask":
      return { cell: e.cell, count: 1 };
    case "search":
      return { cell: e.cell, count: e.answers.length + (e.discCell === e.cell ? 1 : 0) };
    case "startCube":
    case "penaltyCube":
      return { cell: e.cell, count: 1 };
    default:
      return null;
  }
}

/** «Отключился, ждём ещё 4:12» — обратный отсчёт от последнего значения с сервера. */
function WaitLeft({ seconds }: { seconds: number | null }) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    setLeft(seconds);
    if (seconds === null) return;
    const start = Date.now();
    const t = setInterval(() => setLeft(Math.max(0, seconds - Math.floor((Date.now() - start) / 1000))), 1000);
    return () => clearInterval(t);
  }, [seconds]);
  if (left === null) return <span className="off"> — отключился</span>;
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, "0");
  return (
    <span className="off" data-testid="wait-left">
      {" "}
      — отключился, ждём ещё {mm}:{ss}
    </span>
  );
}
