/**
 * Координаты гексов. Поле 12 столбцов × 9 рядов, гексы с плоским верхом.
 * Чётные столбцы (0, 2, 4 …) выше нечётных на полклетки ("odd-q": нечётные сдвинуты вниз).
 * Клетка задаётся номером id = row * COLS + col.
 */
export const COLS = 12;
export const ROWS = 9;
export const CELL_COUNT = COLS * ROWS;

export type CellId = number;

export function cellId(col: number, row: number): CellId {
  return row * COLS + col;
}
export function colOf(id: CellId): number {
  return id % COLS;
}
export function rowOf(id: CellId): number {
  return Math.floor(id / COLS);
}

/** Перевод в кубические координаты (x + y + z = 0). */
export function toCube(id: CellId): [number, number, number] {
  const col = colOf(id);
  const row = rowOf(id);
  const x = col;
  const z = row - (col - (col & 1)) / 2;
  return [x, -x - z, z];
}

/** Расстояние = минимальное число шагов между соседними клетками. */
export function distance(a: CellId, b: CellId): number {
  const [ax, ay, az] = toCube(a);
  const [bx, by, bz] = toCube(b);
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by), Math.abs(az - bz));
}

export function allCells(): CellId[] {
  return Array.from({ length: CELL_COUNT }, (_, i) => i);
}

export function neighbors(id: CellId): CellId[] {
  return allCells().filter((o) => distance(id, o) === 1);
}
