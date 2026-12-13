import { describe, expect, it } from "vitest";
import { cellId, distance, neighbors, CELL_COUNT, colOf, rowOf } from "../src/hex";

describe("координаты и расстояние (журнал п. 5)", () => {
  it("поле 12 × 9 = 108 клеток", () => {
    expect(CELL_COUNT).toBe(108);
    expect(colOf(cellId(7, 4))).toBe(7);
    expect(rowOf(cellId(7, 4))).toBe(4);
  });
  it("расстояние до самой себя 0", () => {
    expect(distance(cellId(3, 3), cellId(3, 3))).toBe(0);
  });
  it("чётный столбец выше: у (0,0) соседи (1,0) и (0,1)", () => {
    expect(neighbors(cellId(0, 0)).sort((a, b) => a - b)).toEqual([cellId(1, 0), cellId(0, 1)].sort((a, b) => a - b));
  });
  it("нечётный столбец ниже: у (1,0) соседи (0,0) (0,1) (2,0) (2,1) (1,1)", () => {
    const exp = [cellId(0, 0), cellId(0, 1), cellId(2, 0), cellId(2, 1), cellId(1, 1)].sort((a, b) => a - b);
    expect(neighbors(cellId(1, 0)).sort((a, b) => a - b)).toEqual(exp);
  });
  it("у внутренней клетки 6 соседей", () => {
    expect(neighbors(cellId(5, 4))).toHaveLength(6);
    expect(neighbors(cellId(6, 4))).toHaveLength(6);
  });
  it("расстояние симметрично и выполняется неравенство треугольника (выборочно)", () => {
    for (let a = 0; a < CELL_COUNT; a += 7)
      for (let b = 0; b < CELL_COUNT; b += 5) {
        expect(distance(a, b)).toBe(distance(b, a));
        for (let c = 0; c < CELL_COUNT; c += 11) expect(distance(a, c)).toBeLessThanOrEqual(distance(a, b) + distance(b, c));
      }
  });
  it("по прямой вдоль ряда через 2 столбца — 2 шага", () => {
    expect(distance(cellId(0, 0), cellId(2, 0))).toBe(2);
    expect(distance(cellId(0, 0), cellId(0, 3))).toBe(3);
    expect(distance(cellId(0, 0), cellId(11, 8))).toBe(14);
  });
});
