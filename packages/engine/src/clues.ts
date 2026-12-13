import { Animal, Board, Color, StructureKind, Terrain, TERRAINS, COLORS } from "./board";
import { CellId, allCells, distance } from "./hex";

/**
 * Заметка описана как данные: тип + параметр + отрицание.
 * 24 вида (журнал решений, п. 4):
 *  - twoTerrains: «на одном из двух видов местности» (10 шт.)
 *  - nearTerrain: «не дальше 1 клетки от местности» (5 шт.)
 *  - nearAnyAnimal: «не дальше 1 клетки от территорий любых животных» (1 шт.)
 *  - nearStructure: «не дальше 2 клеток от монумента / хижины» (2 шт.)
 *  - nearAnimal: «не дальше 2 клеток от территории медведей / ягуаров» (2 шт., п. 1 журнала)
 *  - nearColor: «не дальше 3 клеток от строения цвета» (4 шт., чёрный — только продвинутый)
 * negated = true — отрицательная заметка (только продвинутый режим, п. 2 журнала).
 */
export type ClueSpec =
  | { type: "twoTerrains"; terrains: [Terrain, Terrain] }
  | { type: "nearTerrain"; terrain: Terrain }
  | { type: "nearAnyAnimal" }
  | { type: "nearStructure"; kind: StructureKind }
  | { type: "nearAnimal"; animal: Animal }
  | { type: "nearColor"; color: Color };

export type Clue = ClueSpec & { negated: boolean };

export type Mode = "standard" | "advanced";

export function clueDistance(c: ClueSpec): number {
  switch (c.type) {
    case "twoTerrains":
      return 0;
    case "nearTerrain":
    case "nearAnyAnimal":
      return 1;
    case "nearStructure":
    case "nearAnimal":
      return 2;
    case "nearColor":
      return 3;
  }
}

/** Все положительные виды заметок для режима. */
export function positiveClues(mode: Mode): Clue[] {
  const list: Clue[] = [];
  for (let i = 0; i < TERRAINS.length; i++)
    for (let j = i + 1; j < TERRAINS.length; j++)
      list.push({ type: "twoTerrains", terrains: [TERRAINS[i], TERRAINS[j]], negated: false });
  for (const t of TERRAINS) list.push({ type: "nearTerrain", terrain: t, negated: false });
  list.push({ type: "nearAnyAnimal", negated: false });
  list.push({ type: "nearStructure", kind: "monument", negated: false });
  list.push({ type: "nearStructure", kind: "hut", negated: false });
  list.push({ type: "nearAnimal", animal: "B", negated: false });
  list.push({ type: "nearAnimal", animal: "J", negated: false });
  for (const c of COLORS) {
    if (c === "black" && mode === "standard") continue;
    list.push({ type: "nearColor", color: c, negated: false });
  }
  return list;
}

/** Все заметки режима: в продвинутом — ещё и отрицания каждой. */
export function allClues(mode: Mode): Clue[] {
  const pos = positiveClues(mode);
  if (mode === "standard") return pos;
  return [...pos, ...pos.map((c) => ({ ...c, negated: true }))];
}

export function clueKey(c: Clue): string {
  const { negated, ...spec } = c;
  return (negated ? "!" : "") + JSON.stringify(spec);
}

/** Подходит ли клетка без учёта отрицания. */
function matchesPositive(board: Board, c: ClueSpec, cell: CellId): boolean {
  const here = board.cells[cell];
  switch (c.type) {
    case "twoTerrains":
      return c.terrains.includes(here.terrain);
    case "nearTerrain":
      return board.cells.some((o) => o.terrain === c.terrain && distance(cell, o.id) <= 1);
    case "nearAnyAnimal":
      return board.cells.some((o) => o.animal !== null && distance(cell, o.id) <= 1);
    case "nearAnimal":
      return board.cells.some((o) => o.animal === c.animal && distance(cell, o.id) <= 2);
    case "nearStructure":
      return board.structures.some((s) => s.kind === c.kind && distance(cell, s.cell) <= 2);
    case "nearColor":
      return board.structures.some((s) => s.color === c.color && distance(cell, s.cell) <= 3);
  }
}

/** Единая функция «подходит ли клетка по заметке». */
export function cellMatches(board: Board, clue: Clue, cell: CellId): boolean {
  return matchesPositive(board, clue, cell) !== clue.negated;
}

/** Множество подходящих клеток (для генератора). */
export function clueCells(board: Board, clue: Clue): Set<CellId> {
  return new Set(allCells().filter((id) => cellMatches(board, clue, id)));
}

const T_PREP: Record<Terrain, string> = { W: "на воде", D: "в пустыне", M: "в горах", F: "в лесу", S: "на болоте" };
const T_GEN: Record<Terrain, string> = { W: "воды", D: "пустыни", M: "гор", F: "леса", S: "болота" };
const COLOR_GEN: Record<Color, string> = { white: "белых", green: "зелёных", blue: "синих", black: "чёрных" };

/** Текст заметки по-русски. */
export function clueText(c: Clue): string {
  const far = c.negated ? "дальше" : "не дальше";
  switch (c.type) {
    case "twoTerrains": {
      const [a, b] = c.terrains;
      return c.negated
        ? `Место обитания не ${T_PREP[a]} и не ${T_PREP[b]}`
        : `Место обитания ${T_PREP[a]} или ${T_PREP[b]}`;
    }
    case "nearTerrain":
      return `Место обитания ${far} одной клетки от ${T_GEN[c.terrain]}`;
    case "nearAnyAnimal":
      return `Место обитания ${far} одной клетки от территорий любых животных`;
    case "nearStructure":
      return `Место обитания ${far} двух клеток от ${c.kind === "monument" ? "древнего монумента" : "заброшенной хижины"}`;
    case "nearAnimal":
      return `Место обитания ${far} двух клеток от территории ${c.animal === "B" ? "медведей" : "ягуаров"}`;
    case "nearColor":
      return `Место обитания ${far} трёх клеток от ${COLOR_GEN[c.color]} строений`;
  }
}
