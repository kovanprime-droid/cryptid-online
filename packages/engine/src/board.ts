import tilesJson from "./data/tiles.json";
import { CellId, CELL_COUNT, cellId } from "./hex";

export type Terrain = "W" | "D" | "M" | "F" | "S"; // вода, пустыня, горы, лес, болото
export type Animal = "B" | "J"; // медведи, ягуары
export type StructureKind = "monument" | "hut";
export type Color = "white" | "green" | "blue" | "black";

export const TERRAINS: Terrain[] = ["W", "D", "M", "F", "S"];
export const COLORS: Color[] = ["white", "green", "blue", "black"];
export const STRUCTURE_KINDS: StructureKind[] = ["monument", "hut"];

export interface Structure {
  kind: StructureKind;
  color: Color;
  cell: CellId;
}

/** Положение элемента: слот 0..5 (слева направо, сверху вниз: 0 1 / 2 3 / 4 5), номер элемента 1..6, поворот на 180°. */
export interface TilePlacement {
  tile: number;
  rotated: boolean;
}

export interface Cell {
  id: CellId;
  terrain: Terrain;
  animal: Animal | null;
}

export interface Board {
  /** layout[slot] — какой элемент лежит в слоте и повёрнут ли он. */
  layout: TilePlacement[];
  cells: Cell[];
  structures: Structure[];
}

interface TileData {
  terrain: string[][];
  animal: (string | null)[][];
}
const TILES = (tilesJson as unknown as { tiles: Record<string, TileData> }).tiles;

export function buildCells(layout: TilePlacement[]): Cell[] {
  if (layout.length !== 6) throw new Error("Нужно ровно 6 элементов");
  const cells: Cell[] = new Array(CELL_COUNT);
  layout.forEach((p, slot) => {
    const data = TILES[String(p.tile)];
    if (!data) throw new Error(`Нет элемента ${p.tile}`);
    const slotRow = Math.floor(slot / 2);
    const slotCol = slot % 2;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 6; c++) {
        // Поворот на 180°: клетка (r, c) переходит в (2 - r, 5 - c).
        const sr = p.rotated ? 2 - r : r;
        const sc = p.rotated ? 5 - c : c;
        const id = cellId(slotCol * 6 + c, slotRow * 3 + r);
        cells[id] = {
          id,
          terrain: data.terrain[sr][sc] as Terrain,
          animal: (data.animal[sr][sc] as Animal | null) ?? null,
        };
      }
    }
  });
  return cells;
}

export function structureAt(board: Board, cell: CellId): Structure | undefined {
  return board.structures.find((s) => s.cell === cell);
}
