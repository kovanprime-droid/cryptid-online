import { useEffect, useMemo, useState } from "react";
import {
  CellId,
  GameState,
  LogEntry,
  askTargets,
  clueText,
  colOf,
  cubeCells,
  hasOwnDisc,
  rowOf,
  searchCells,
  searchDiscCells,
} from "@cryptid/engine";
import { Board } from "./Board";
import { PLAYER_COLORS } from "./colors";
import type { ClientAction, ClientView } from "./net";

/**
 * Режимы выбора на поле:
 *  - pick: выбрать клетку для Вопроса/Поиска;
 *  - disc: Поиск на клетке, где уже есть свой диск — выбрать другую клетку для диска.
 */
type Pick = { kind: "none" } | { kind: "disc"; searchCell: CellId };

export function Game({ view, send }: { view: ClientView; send: (a: ClientAction) => void }) {
  const g = view.game!;
  const seats = view.seats!;
  const me = view.mySeat;
  // Своя заметка у клиента есть, чужих — нет. Проверки движка используют только заметку игрока,
  // за которого спрашивают, поэтому их можно вызывать на виде игрока.
  const s = g as unknown as GameState;
  const [selected, setSelected] = useState<CellId | null>(null);
  const [pick, setPick] = useState<Pick>({ kind: "none" });

  const myTurn = me !== null && g.current === me && g.phase !== "finished";
  const lastCell = useMemo(() => lastActionCell(g.log), [g.log]);

  // после любого изменения партии сбрасываем выбор
  useEffect(() => {
    setSelected(null);
    setPick({ kind: "none" });
  }, [g.log.length, g.phase, g.current]);

  let allowed: Set<CellId> | null = null;
  let prompt = "";
  if (g.phase === "finished") {
    prompt = "";
  } else if (!myTurn) {
    prompt = waitingText(g.phase, seats[g.current].name);
  } else if (g.phase === "setup") {
    allowed = new Set(cubeCells(s, me!));
    prompt = "Поставьте стартовый куб: выберите клетку, где по вашей заметке Криптида нет.";
  } else if (g.phase === "penalty") {
    allowed = new Set(cubeCells(s, me!));
    prompt = "Штрафной куб: выберите клетку, где по вашей заметке Криптида нет.";
  } else if (pick.kind === "disc") {
    allowed = new Set(searchDiscCells(s, me!, pick.searchCell));
    prompt = "Ваш диск уже стоит на этой клетке. Выберите другую подходящую клетку для диска.";
  } else {
    const can = new Set<CellId>();
    for (const c of s.board.cells) if (askTargets(s, me!, c.id).length > 0 || searchCells(s, me!).includes(c.id)) can.add(c.id);
    allowed = can;
    prompt = selected === null ? "Ваш ход. Выберите клетку для Вопроса или Поиска." : "Выберите действие для этой клетки.";
  }

  const onCell = (id: CellId) => {
    if (!myTurn || !allowed?.has(id)) return;
    if (g.phase === "setup") send({ type: "placeStartCube", cell: id });
    else if (g.phase === "penalty") send({ type: "placePenaltyCube", cell: id });
    else if (pick.kind === "disc") send({ type: "search", cell: pick.searchCell, discCell: id });
    else setSelected(id);
  };

  const doSearch = (cell: CellId) => {
    if (hasOwnDisc(s, me!, cell) && searchDiscCells(s, me!, cell).length > 0) {
      setPick({ kind: "disc", searchCell: cell });
      setSelected(cell);
    } else send({ type: "search", cell });
  };

  const targets = selected !== null && myTurn && g.phase === "turn" && pick.kind === "none" ? askTargets(s, me!, selected) : [];
  const canSearch = selected !== null && myTurn && g.phase === "turn" && pick.kind === "none" && searchCells(s, me!).includes(selected);

  return (
    <div className="game" data-seat={me ?? ""} data-phase={g.phase} data-current={g.current}>
      <div className="board-wrap">
        <Board
          board={g.board}
          tokens={g.tokens}
          allowed={allowed}
          selected={selected}
          lastCell={lastCell}
          answer={g.answer}
          onCellClick={onCell}
        />
      </div>
      <aside className="panel">
        {me !== null && (
          <section className="me">
            <div className="who">
              <Swatch p={me} /> Вы: <b>{seats[me].name}</b>
            </div>
            <div className={"clue" + (g.myClue?.negated ? " neg" : "")} data-testid="my-clue">
              {g.myClue ? clueText(g.myClue) : ""}
            </div>
          </section>
        )}

        {g.phase === "finished" ? (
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
          </section>
        ) : (
          <section className={"prompt" + (myTurn ? " mine" : "")} data-testid="prompt">
            <p>{prompt}</p>
            {selected !== null && pick.kind === "none" && myTurn && g.phase === "turn" && (
              <div className="actions">
                <div className="cell-name">Клетка: {cellName(selected)}</div>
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
            {pick.kind === "disc" && (
              <button className="ghost" onClick={() => setPick({ kind: "none" })}>
                Отмена
              </button>
            )}
          </section>
        )}

        <section className="players">
          <h3>Игроки (по порядку хода)</h3>
          <ol>
            {seats.map((p, i) => (
              <li key={i} className={i === g.current && g.phase !== "finished" ? "current" : ""}>
                <Swatch p={i} /> {p.name}
                {i === me ? " (вы)" : ""}
                {!p.connected && <WaitLeft seconds={p.secondsLeft} />}
              </li>
            ))}
          </ol>
        </section>

        <section className="log">
          <h3>Ход игры</h3>
          <ol reversed>
            {[...g.log].reverse().map((e, i) => {
              const t = logText(e, seats.map((x) => x.name));
              return t ? <li key={i}>{t}</li> : null;
            })}
          </ol>
        </section>

        <section className="legend">
          ● диск — «здесь может быть», ■ куб — «здесь нет». ▲ монумент, ⌂ хижина. Пунктир чёрный — медведи, красный —
          ягуары. Белый пунктир — клетка последнего хода. Наведите мышь на клетку — подсказка.
        </section>
      </aside>
    </div>
  );
}

function Swatch({ p }: { p: number }) {
  return <span className="swatch" style={{ background: PLAYER_COLORS[p] }} />;
}

function waitingText(phase: string, name: string): string {
  if (phase === "setup") return `${name} ставит стартовый куб.`;
  if (phase === "penalty") return `${name} ставит штрафной куб.`;
  return `Ходит ${name}.`;
}

export function cellName(id: CellId): string {
  return `столбец ${colOf(id) + 1}, ряд ${rowOf(id) + 1}`;
}

function lastActionCell(log: LogEntry[]): CellId | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (e.type === "ask" || e.type === "search") return e.cell;
  }
  return null;
}

const KIND = { disc: "диск", cube: "куб" } as const;

function logText(e: LogEntry, names: string[]): string | null {
  switch (e.type) {
    case "startCube":
      return `${names[e.player]}: стартовый куб — ${cellName(e.cell)}`;
    case "skipCube":
      return `${names[e.player]}: нет клетки для ${e.reason === "setup" ? "стартового" : "штрафного"} куба — пропуск`;
    case "ask":
      return `${names[e.player]} спросил(а) ${names[e.target]} про ${cellName(e.cell)} → ${KIND[e.answer]}`;
    case "search": {
      const ans = e.answers.map((a) => `${names[a.player]}: ${KIND[a.kind]}`).join(", ");
      const disc = e.discCell !== null && e.discCell !== e.cell ? ` (свой диск — на ${cellName(e.discCell)})` : "";
      return `${names[e.player]} ищет на ${cellName(e.cell)}${disc} → ${ans || "ответов нет"}${e.success ? " — НАШЁЛ!" : " — неудача"}`;
    }
    case "penaltyCube":
      return `${names[e.player]}: штрафной куб — ${cellName(e.cell)}`;
    case "end":
      return e.reason === "found" ? `Партия окончена: победил(а) ${names[e.winner!]}` : "Партия прервана";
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
