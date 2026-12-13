import { describe, expect, it } from "vitest";
import { buildCells } from "../src/board";
import { cellId } from "../src/hex";
import { DEFAULT_LAYOUT } from "./helpers";

describe("сборка поля из элементов", () => {
  const cells = buildCells(DEFAULT_LAYOUT);
  it("совпадает с картинкой этапа 0 в контрольных клетках", () => {
    expect(cells[cellId(0, 0)].terrain).toBe("W"); // эл. 1, левый верх
    expect(cells[cellId(3, 2)]).toMatchObject({ terrain: "D", animal: "B" }); // эл. 1, медведи
    expect(cells[cellId(6, 0)]).toMatchObject({ terrain: "S", animal: "J" }); // эл. 2
    expect(cells[cellId(0, 5)]).toMatchObject({ terrain: "M", animal: "J" }); // эл. 3
    expect(cells[cellId(11, 4)]).toMatchObject({ terrain: "W", animal: "J" }); // эл. 4
    expect(cells[cellId(5, 8)]).toMatchObject({ terrain: "W", animal: "B" }); // эл. 5
    expect(cells[cellId(6, 6)]).toMatchObject({ terrain: "D", animal: "B" }); // эл. 6
    expect(cells[cellId(11, 8)].terrain).toBe("F");
  });
  it("поворот на 180°: (r, c) → (2 − r, 5 − c)", () => {
    const rot = buildCells([{ tile: 1, rotated: true }, ...DEFAULT_LAYOUT.slice(1)]);
    expect(rot[cellId(0, 0)].terrain).toBe("F"); // был правый нижний
    expect(rot[cellId(5, 2)].terrain).toBe("W"); // был левый верхний
    expect(rot[cellId(2, 0)]).toMatchObject({ terrain: "D", animal: "B" });
  });
  it("в поле 108 клеток, местность всех пяти видов, территории обоих животных", () => {
    expect(cells).toHaveLength(108);
    expect(new Set(cells.map((c) => c.terrain)).size).toBe(5);
    expect(cells.filter((c) => c.animal === "B").length).toBeGreaterThan(0);
    expect(cells.filter((c) => c.animal === "J").length).toBeGreaterThan(0);
  });
});
