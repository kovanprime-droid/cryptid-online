import { describe, expect, it } from "vitest";
import { allClues, cellMatches, clueText, positiveClues, Clue, clueCells } from "../src/clues";
import { cellId, distance } from "../src/hex";
import { makeBoard } from "./helpers";

const board = makeBoard([
  { kind: "monument", color: "blue", cell: cellId(5, 4) },
  { kind: "hut", color: "white", cell: cellId(0, 8) },
]);

describe("список заметок (журнал п. 4)", () => {
  it("24 вида в продвинутом, 23 в стандартном (без чёрных строений)", () => {
    expect(positiveClues("advanced")).toHaveLength(24);
    expect(positiveClues("standard")).toHaveLength(23);
    expect(positiveClues("standard").some((c) => c.type === "nearColor" && c.color === "black")).toBe(false);
  });
  it("в стандарте нет отрицаний, в продвинутом — отрицание любой (журнал п. 2)", () => {
    expect(allClues("standard").every((c) => !c.negated)).toBe(true);
    expect(allClues("advanced")).toHaveLength(48);
  });
  it("10 пар местности, 5 «не дальше 1 от местности»", () => {
    const p = positiveClues("advanced");
    expect(p.filter((c) => c.type === "twoTerrains")).toHaveLength(10);
    expect(p.filter((c) => c.type === "nearTerrain")).toHaveLength(5);
  });
});

describe("подходит ли клетка", () => {
  it("два вида местности", () => {
    const c: Clue = { type: "twoTerrains", terrains: ["F", "S"], negated: false };
    expect(cellMatches(board, c, cellId(4, 0))).toBe(true); // лес
    expect(cellMatches(board, c, cellId(1, 1))).toBe(true); // болото
    expect(cellMatches(board, c, cellId(0, 0))).toBe(false); // вода
  });
  it("«не дальше N» включает саму клетку", () => {
    const c: Clue = { type: "nearTerrain", terrain: "D", negated: false };
    expect(cellMatches(board, c, cellId(3, 1))).toBe(true); // сама пустыня
    const m: Clue = { type: "nearStructure", kind: "monument", negated: false };
    expect(cellMatches(board, m, cellId(5, 4))).toBe(true);
  });
  it("не дальше 1 клетки от местности: соседи да, дальше нет", () => {
    const c: Clue = { type: "nearTerrain", terrain: "M", negated: false };
    for (const cell of board.cells) {
      const exp = board.cells.some((o) => o.terrain === "M" && distance(o.id, cell.id) <= 1);
      expect(cellMatches(board, c, cell.id)).toBe(exp);
    }
  });
  it("тип 5: «не дальше двух клеток от территории медведей», территория входит (журнал п. 1)", () => {
    const c: Clue = { type: "nearAnimal", animal: "B", negated: false };
    expect(cellMatches(board, c, cellId(3, 2))).toBe(true); // сама территория
    expect(cellMatches(board, c, cellId(3, 0))).toBe(true); // 2 клетки
    expect(cellMatches(board, c, cellId(11, 0))).toBe(false);
    for (const cell of board.cells) {
      const exp = board.cells.some((o) => o.animal === "B" && distance(o.id, cell.id) <= 2);
      expect(cellMatches(board, c, cell.id)).toBe(exp);
    }
  });
  it("не дальше 1 от территорий любых животных", () => {
    const c: Clue = { type: "nearAnyAnimal", negated: false };
    for (const cell of board.cells) {
      const exp = board.cells.some((o) => o.animal !== null && distance(o.id, cell.id) <= 1);
      expect(cellMatches(board, c, cell.id)).toBe(exp);
    }
  });
  it("строения: вид важен, цвет нет (тип 4) / цвет важен, вид нет (тип 6)", () => {
    const hut: Clue = { type: "nearStructure", kind: "hut", negated: false };
    expect(cellMatches(board, hut, cellId(5, 4))).toBe(false); // там монумент
    expect(cellMatches(board, hut, cellId(0, 6))).toBe(true); // 2 клетки от хижины
    expect(cellMatches(board, hut, cellId(0, 5))).toBe(false); // 3 клетки
    const blue: Clue = { type: "nearColor", color: "blue", negated: false };
    for (const cell of board.cells) expect(cellMatches(board, blue, cell.id)).toBe(distance(cell.id, cellId(5, 4)) <= 3);
    const black: Clue = { type: "nearColor", color: "black", negated: false };
    expect(clueCells(board, black).size).toBe(0);
  });
  it("отрицание — ровно дополнение", () => {
    for (const c of positiveClues("advanced")) {
      const n = { ...c, negated: true } as Clue;
      for (const cell of board.cells) expect(cellMatches(board, n, cell.id)).toBe(!cellMatches(board, c, cell.id));
    }
  });
  it("тексты", () => {
    expect(clueText({ type: "twoTerrains", terrains: ["F", "S"], negated: false })).toBe("Место обитания в лесу или на болоте");
    expect(clueText({ type: "twoTerrains", terrains: ["F", "S"], negated: true })).toBe("Место обитания не в лесу и не на болоте");
    expect(clueText({ type: "nearTerrain", terrain: "W", negated: true })).toBe("Место обитания дальше одной клетки от воды");
    expect(clueText({ type: "nearAnimal", animal: "B", negated: false })).toBe("Место обитания не дальше двух клеток от территории медведей");
  });
});
