import { Board, buildCells, Color, Structure, STRUCTURE_KINDS, TilePlacement } from "./board";
import { allClues, Clue, clueKey, clueCells, Mode } from "./clues";
import { generateHint, HintCategory } from "./hint";
import { CellId, CELL_COUNT } from "./hex";
import { createRng, Rng, randInt, shuffle } from "./rng";

export interface Deal {
  mode: Mode;
  board: Board;
  /** clues[i] — заметка i-го игрока (в порядке хода). */
  clues: Clue[];
  /** Клетка Криптида. */
  answer: CellId;
  /** Общая подсказка (правдивая) или null. */
  hint: HintCategory | null;
}

export interface GeneratorOptions {
  /**
   * Продвинутый режим: сколько отрицательных заметок допускается.
   * По умолчанию минимум 1, максимум — все (см. открытый вопрос в журнале).
   */
  minNegated?: number;
  maxNegated?: number;
}

const STANDARD_COLORS: Color[] = ["white", "green", "blue"];
const ADVANCED_COLORS: Color[] = ["white", "green", "blue", "black"];

export function randomLayout(rng: Rng): TilePlacement[] {
  return shuffle(rng, [1, 2, 3, 4, 5, 6]).map((tile) => ({ tile, rotated: rng() < 0.5 }));
}

/** Строения: по монументу и хижине каждого цвета (п. 3 журнала), каждое на своей клетке. */
export function randomStructures(rng: Rng, mode: Mode): Structure[] {
  const colors = mode === "standard" ? STANDARD_COLORS : ADVANCED_COLORS;
  const cells = shuffle(rng, Array.from({ length: CELL_COUNT }, (_, i) => i));
  const out: Structure[] = [];
  for (const color of colors) for (const kind of STRUCTURE_KINDS) out.push({ kind, color, cell: cells[out.length] });
  return out;
}

function intersect(sets: Set<CellId>[]): Set<CellId> {
  const [first, ...rest] = sets;
  const out = new Set<CellId>();
  for (const id of first) if (rest.every((s) => s.has(id))) out.add(id);
  return out;
}

/** Ровно одна клетка, все заметки разные, ни одна не лишняя. */
export function isValidClueSet(board: Board, clues: Clue[]): { ok: boolean; answer?: CellId } {
  const keys = new Set(clues.map(clueKey));
  if (keys.size !== clues.length) return { ok: false };
  const sets = clues.map((c) => clueCells(board, c));
  const all = intersect(sets);
  if (all.size !== 1) return { ok: false };
  for (let i = 0; i < sets.length; i++) {
    const without = sets.filter((_, j) => j !== i);
    if (intersect(without).size === 1) return { ok: false }; // заметка i лишняя
  }
  return { ok: true, answer: [...all][0] };
}

function* combinations(n: number, k: number, start = 0, acc: number[] = []): Generator<number[]> {
  if (acc.length === k) {
    yield acc.slice();
    return;
  }
  for (let i = start; i <= n - (k - acc.length); i++) {
    acc.push(i);
    yield* combinations(n, k, i + 1, acc);
    acc.pop();
  }
}

/** Подобрать заметки для готового поля. Возвращает null, если на этом поле не вышло. */
export function pickClues(
  rng: Rng,
  board: Board,
  mode: Mode,
  players: number,
  opts: GeneratorOptions = {},
): { clues: Clue[]; answer: CellId } | null {
  const minNeg = mode === "advanced" ? (opts.minNegated ?? 1) : 0;
  const maxNeg = mode === "advanced" ? (opts.maxNegated ?? players) : 0;
  const all = allClues(mode)
    .map((c) => ({ c, cells: clueCells(board, c) }))
    // заметка, которой подходят все клетки или ни одна, бесполезна
    .filter((x) => x.cells.size > 0 && x.cells.size < CELL_COUNT);

  // Пробуем случайные клетки-логова в случайном порядке.
  for (const answer of shuffle(rng, Array.from({ length: CELL_COUNT }, (_, i) => i)).slice(0, 12)) {
    const cand = shuffle(
      rng,
      all.filter((x) => x.cells.has(answer)),
    );
    if (cand.length < players) continue;
    const found: Clue[][] = [];
    for (const combo of combinations(cand.length, players)) {
      const clues = combo.map((i) => cand[i].c);
      const neg = clues.filter((c) => c.negated).length;
      if (neg < minNeg || neg > maxNeg) continue;
      const sets = combo.map((i) => cand[i].cells);
      const inter = intersect(sets);
      if (inter.size !== 1) continue;
      let redundant = false;
      for (let i = 0; i < sets.length && !redundant; i++)
        if (intersect(sets.filter((_, j) => j !== i)).size === 1) redundant = true;
      if (redundant) continue;
      if (new Set(clues.map(clueKey)).size !== clues.length) continue;
      found.push(clues);
      if (found.length >= 50) break;
    }
    if (found.length) {
      const clues = shuffle(rng, found[randInt(rng, found.length)]);
      return { clues, answer };
    }
  }
  return null;
}

/** Полная раздача: поле, строения, заметки, подсказка. */
export function generateDeal(seed: number, mode: Mode, players: number, opts: GeneratorOptions = {}): Deal {
  if (players < 3 || players > 5) throw new Error("Игроков должно быть от 3 до 5");
  const rng = createRng(seed);
  for (let attempt = 0; attempt < 200; attempt++) {
    const layout = randomLayout(rng);
    const board: Board = { layout, cells: buildCells(layout), structures: randomStructures(rng, mode) };
    const res = pickClues(rng, board, mode, players, opts);
    if (!res) continue;
    return { mode, board, clues: res.clues, answer: res.answer, hint: generateHint(rng, res.clues) };
  }
  throw new Error("Не удалось сгенерировать раздачу");
}
