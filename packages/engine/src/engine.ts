import { Clue, cellMatches, Mode } from "./clues";
import { Deal } from "./generator";
import { HintCategory } from "./hint";
import { CellId, CELL_COUNT, allCells } from "./hex";
import { Board } from "./board";

/**
 * Движок правил: состояние + действие → новое состояние.
 * Ответы на Вопрос и Поиск даёт система по заметке отвечающего (ключевое решение 1).
 * Игроки обозначаются индексом в порядке хода; «по часовой стрелке» / «игрок слева» = следующий индекс.
 */
export type TokenKind = "disc" | "cube";
export interface Token {
  player: number;
  kind: TokenKind;
}

export type Phase = "setup" | "turn" | "penalty" | "finished";

export type LogEntry =
  | { type: "startCube"; player: number; cell: CellId }
  | { type: "skipCube"; player: number; reason: "setup" | "penalty" }
  | { type: "ask"; player: number; target: number; cell: CellId; answer: TokenKind }
  | { type: "search"; player: number; cell: CellId; discCell: CellId | null; answers: { player: number; kind: TokenKind }[]; success: boolean }
  | { type: "penaltyCube"; player: number; cell: CellId }
  | { type: "hintVote"; player: number; agree: boolean }
  | { type: "hintRevealed" }
  | { type: "end"; winner: number | null; reason: "found" | "abandoned" };

export interface GameState {
  mode: Mode;
  board: Board;
  playerCount: number;
  /** Скрыто: заметки всех игроков. */
  clues: Clue[];
  /** Скрыто: клетка Криптида. */
  answer: CellId;
  /** Скрыто до открытия: общая подсказка. */
  hint: HintCategory | null;
  hintVotes: boolean[];
  hintRevealed: boolean;
  /** tokens[cell] — фишки на клетке в порядке выкладки. */
  tokens: Token[][];
  phase: Phase;
  current: number;
  /** Сколько ходов раздачи стартовых кубов сделано (всего 2 × игроков). */
  setupStep: number;
  /** Игрок, который должен поставить штрафной куб (фаза penalty). */
  penaltyPlayer: number | null;
  /** Чей ход после штрафного куба. */
  afterPenalty: number | null;
  winner: number | null;
  endReason: "found" | "abandoned" | null;
  log: LogEntry[];
}

export type Action =
  | { type: "placeStartCube"; player: number; cell: CellId }
  | { type: "ask"; player: number; cell: CellId; target: number }
  | { type: "search"; player: number; cell: CellId; discCell?: CellId }
  | { type: "placePenaltyCube"; player: number; cell: CellId }
  | { type: "voteHint"; player: number; agree: boolean }
  | { type: "abandon" };

export type Result = { ok: true; state: GameState } | { ok: false; error: string };

// ---------- создание ----------

export function createGame(deal: Deal): GameState {
  const n = deal.clues.length;
  const s: GameState = {
    mode: deal.mode,
    board: deal.board,
    playerCount: n,
    clues: deal.clues,
    answer: deal.answer,
    hint: deal.hint,
    hintVotes: new Array(n).fill(false),
    hintRevealed: false,
    tokens: Array.from({ length: CELL_COUNT }, () => []),
    phase: "setup",
    current: 0,
    setupStep: 0,
    penaltyPlayer: null,
    afterPenalty: null,
    winner: null,
    endReason: null,
    log: [],
  };
  skipSetupIfStuck(s);
  return s;
}

// ---------- проверки ----------

export function hasCube(s: GameState, cell: CellId): boolean {
  return s.tokens[cell].some((t) => t.kind === "cube");
}
export function hasOwnToken(s: GameState, player: number, cell: CellId): boolean {
  return s.tokens[cell].some((t) => t.player === player);
}
export function hasOwnDisc(s: GameState, player: number, cell: CellId): boolean {
  return s.tokens[cell].some((t) => t.player === player && t.kind === "disc");
}
export function fits(s: GameState, player: number, cell: CellId): boolean {
  return cellMatches(s.board, s.clues[player], cell);
}

/** Куб (стартовый или штрафной): клетка не подходит по заметке, кубов нет, своей фишки нет. */
export function canPlaceCube(s: GameState, player: number, cell: CellId): boolean {
  return validCell(cell) && !hasCube(s, cell) && !hasOwnToken(s, player, cell) && !fits(s, player, cell);
}
export function cubeCells(s: GameState, player: number): CellId[] {
  return allCells().filter((c) => canPlaceCube(s, player, c));
}

/** Кого можно спросить про клетку: соперники без своей фишки на ней (п. 6 журнала). */
export function askTargets(s: GameState, player: number, cell: CellId): number[] {
  if (!validCell(cell) || hasCube(s, cell)) return [];
  const out: number[] = [];
  for (let p = 0; p < s.playerCount; p++) if (p !== player && !hasOwnToken(s, p, cell)) out.push(p);
  return out;
}

/** Клетки, где можно начать Поиск: подходит по своей заметке, нет кубов. */
export function searchCells(s: GameState, player: number): CellId[] {
  return allCells().filter((c) => !hasCube(s, c) && fits(s, player, c));
}

/** Куда поставить диск, если на клетке Поиска уже есть свой диск: подходит по заметке, своей фишки нет. */
export function searchDiscCells(s: GameState, player: number, searchCell: CellId): CellId[] {
  return allCells().filter((c) => c !== searchCell && fits(s, player, c) && !hasOwnToken(s, player, c));
}

export function hintVotesNeeded(playerCount: number): number {
  return playerCount <= 3 ? playerCount : playerCount - 1;
}

function validCell(c: CellId): boolean {
  return Number.isInteger(c) && c >= 0 && c < CELL_COUNT;
}
function validPlayer(s: GameState, p: number): boolean {
  return Number.isInteger(p) && p >= 0 && p < s.playerCount;
}

// ---------- применение действий ----------

const fail = (error: string): Result => ({ ok: false, error });

export function applyAction(prev: GameState, action: Action): Result {
  if (prev.phase === "finished") return fail("Партия окончена");
  const s: GameState = structuredClone(prev);

  if (action.type === "abandon") {
    finish(s, null, "abandoned");
    return { ok: true, state: s };
  }
  if (!validPlayer(s, action.player)) return fail("Нет такого игрока");

  if (action.type === "voteHint") {
    if (s.hintRevealed) return fail("Подсказка уже открыта");
    if (s.hint === null) return fail("Для этой раздачи нет общей подсказки");
    s.hintVotes[action.player] = action.agree;
    s.log.push({ type: "hintVote", player: action.player, agree: action.agree });
    if (s.hintVotes.filter(Boolean).length >= hintVotesNeeded(s.playerCount)) {
      s.hintRevealed = true;
      s.log.push({ type: "hintRevealed" });
    }
    return { ok: true, state: s };
  }

  const p = action.player;
  switch (action.type) {
    case "placeStartCube": {
      if (s.phase !== "setup") return fail("Стартовые кубы уже расставлены");
      if (p !== s.current) return fail("Сейчас не ваша очередь");
      if (!canPlaceCube(s, p, action.cell)) return fail("Сюда нельзя поставить куб");
      s.tokens[action.cell].push({ player: p, kind: "cube" });
      s.log.push({ type: "startCube", player: p, cell: action.cell });
      advanceSetup(s);
      return { ok: true, state: s };
    }

    case "ask": {
      if (s.phase !== "turn") return fail("Сейчас нельзя задать Вопрос");
      if (p !== s.current) return fail("Сейчас не ваш ход");
      if (!validCell(action.cell)) return fail("Нет такой клетки");
      if (hasCube(s, action.cell)) return fail("На клетке с кубом нельзя спрашивать");
      if (!validPlayer(s, action.target) || action.target === p) return fail("Спросить можно только соперника");
      if (hasOwnToken(s, action.target, action.cell)) return fail("У этого соперника уже есть фишка на клетке");
      const kind: TokenKind = fits(s, action.target, action.cell) ? "disc" : "cube";
      s.tokens[action.cell].push({ player: action.target, kind });
      s.log.push({ type: "ask", player: p, target: action.target, cell: action.cell, answer: kind });
      if (kind === "cube") startPenalty(s, p);
      else s.current = next(s, p);
      return { ok: true, state: s };
    }

    case "search": {
      if (s.phase !== "turn") return fail("Сейчас нельзя выполнить Поиск");
      if (p !== s.current) return fail("Сейчас не ваш ход");
      const cell = action.cell;
      if (!validCell(cell)) return fail("Нет такой клетки");
      if (hasCube(s, cell)) return fail("На клетке с кубом нельзя искать");
      if (!fits(s, p, cell)) return fail("Искать можно только на клетке, подходящей по вашей заметке");
      let discCell: CellId | null = null;
      if (hasOwnDisc(s, p, cell)) {
        const options = searchDiscCells(s, p, cell);
        if (options.length > 0) {
          if (action.discCell === undefined || !options.includes(action.discCell))
            return fail("Ваш диск уже здесь: выберите другую подходящую клетку для диска");
          discCell = action.discCell;
        }
        // нет вариантов — диск не ставится (как п. 7 журнала для кубов)
      } else {
        discCell = cell;
      }
      if (discCell !== null) s.tokens[discCell].push({ player: p, kind: "disc" });

      const answers: { player: number; kind: TokenKind }[] = [];
      let refuted = false;
      for (let i = 1; i < s.playerCount && !refuted; i++) {
        const q = (p + i) % s.playerCount;
        if (hasOwnDisc(s, q, cell)) continue; // уже есть диск — пропускает
        const kind: TokenKind = fits(s, q, cell) ? "disc" : "cube";
        s.tokens[cell].push({ player: q, kind });
        answers.push({ player: q, kind });
        if (kind === "cube") refuted = true;
      }
      s.log.push({ type: "search", player: p, cell, discCell, answers, success: !refuted });
      if (refuted) startPenalty(s, p);
      else finish(s, p, "found");
      return { ok: true, state: s };
    }

    case "placePenaltyCube": {
      if (s.phase !== "penalty") return fail("Сейчас не нужно ставить штрафной куб");
      if (p !== s.penaltyPlayer) return fail("Штрафной куб ставит другой игрок");
      if (!canPlaceCube(s, p, action.cell)) return fail("Сюда нельзя поставить куб");
      s.tokens[action.cell].push({ player: p, kind: "cube" });
      s.log.push({ type: "penaltyCube", player: p, cell: action.cell });
      endPenalty(s);
      return { ok: true, state: s };
    }
  }
}

function next(s: GameState, p: number): number {
  return (p + 1) % s.playerCount;
}

function advanceSetup(s: GameState) {
  s.setupStep++;
  s.current = s.setupStep % s.playerCount;
  skipSetupIfStuck(s);
}

/** Решение 7: если подходящих клеток для куба нет — куб не ставится. */
function skipSetupIfStuck(s: GameState) {
  while (s.phase === "setup") {
    if (s.setupStep >= 2 * s.playerCount) {
      s.phase = "turn";
      s.current = 0;
      return;
    }
    if (cubeCells(s, s.current).length > 0) return;
    s.log.push({ type: "skipCube", player: s.current, reason: "setup" });
    s.setupStep++;
    s.current = s.setupStep % s.playerCount;
  }
}

function startPenalty(s: GameState, p: number) {
  s.afterPenalty = next(s, p);
  s.penaltyPlayer = p;
  s.phase = "penalty";
  s.current = p;
  if (cubeCells(s, p).length === 0) {
    s.log.push({ type: "skipCube", player: p, reason: "penalty" });
    endPenalty(s);
  }
}

function endPenalty(s: GameState) {
  s.phase = "turn";
  s.current = s.afterPenalty!;
  s.penaltyPlayer = null;
  s.afterPenalty = null;
}

function finish(s: GameState, winner: number | null, reason: "found" | "abandoned") {
  s.phase = "finished";
  s.winner = winner;
  s.endReason = reason;
  s.log.push({ type: "end", winner, reason });
}

// ---------- что видит игрок ----------

/**
 * Состояние для отправки игроку: без чужих заметок, клетки Криптида и неоткрытой подсказки.
 * После конца партии показывается всё (ключевое решение 6).
 * viewer = null — зритель (видит только поле).
 */
export interface PlayerView extends Omit<GameState, "clues" | "answer" | "hint"> {
  viewer: number | null;
  myClue: Clue | null;
  clues: (Clue | null)[];
  answer: CellId | null;
  hint: HintCategory | null;
}

export function viewFor(s: GameState, viewer: number | null): PlayerView {
  const over = s.phase === "finished";
  const { clues, answer, hint, ...pub } = structuredClone(s);
  return {
    ...pub,
    viewer,
    myClue: viewer !== null ? clues[viewer] : null,
    clues: clues.map((c, i) => (over || i === viewer ? c : null)),
    answer: over ? answer : null,
    hint: over || s.hintRevealed ? hint : null,
  };
}
