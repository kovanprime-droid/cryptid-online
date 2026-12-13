import { describe, expect, it } from "vitest";
import { generateDeal, isValidClueSet, Deal } from "../src/generator";
import { cellMatches, clueKey, clueCells, Mode } from "../src/clues";
import { hintIsTrue } from "../src/hint";
import { CELL_COUNT } from "../src/hex";

function checkDeal(d: Deal, mode: Mode, players: number) {
  // поле: 6 разных элементов
  expect(d.board.layout.map((p) => p.tile).sort()).toEqual([1, 2, 3, 4, 5, 6]);
  expect(d.board.cells).toHaveLength(CELL_COUNT);
  // строения: 6 в стандарте (3 цвета), 8 в продвинутом (4 цвета), по монументу и хижине каждого, на разных клетках
  const n = mode === "standard" ? 6 : 8;
  expect(d.board.structures).toHaveLength(n);
  expect(new Set(d.board.structures.map((s) => s.cell)).size).toBe(n);
  expect(new Set(d.board.structures.map((s) => s.kind + s.color)).size).toBe(n);
  if (mode === "standard") expect(d.board.structures.some((s) => s.color === "black")).toBe(false);
  // заметки
  expect(d.clues).toHaveLength(players);
  expect(new Set(d.clues.map(clueKey)).size).toBe(players); // все разные
  if (mode === "standard") {
    expect(d.clues.some((c) => c.negated)).toBe(false);
    expect(d.clues.some((c) => c.type === "nearColor" && c.color === "black")).toBe(false);
  }
  // ровно одна клетка, и это answer
  const fitsAll = d.board.cells.filter((c) => d.clues.every((cl) => cellMatches(d.board, cl, c.id)));
  expect(fitsAll.map((c) => c.id)).toEqual([d.answer]);
  // ни одна заметка не лишняя
  for (let i = 0; i < players; i++) {
    const rest = d.clues.filter((_, j) => j !== i);
    const left = d.board.cells.filter((c) => rest.every((cl) => cellMatches(d.board, cl, c.id)));
    expect(left.length).toBeGreaterThan(1);
  }
  expect(isValidClueSet(d.board, d.clues)).toEqual({ ok: true, answer: d.answer });
  // заметка не бессмысленна на этом поле
  for (const c of d.clues) {
    const size = clueCells(d.board, c).size;
    expect(size).toBeGreaterThan(0);
    expect(size).toBeLessThan(CELL_COUNT);
  }
  // подсказка правдива
  if (d.hint) expect(hintIsTrue(d.clues, d.hint)).toBe(true);
}

const RUNS: [Mode, number, number][] = [
  ["standard", 3, 700],
  ["standard", 4, 700],
  ["standard", 5, 700],
  ["advanced", 3, 300],
  ["advanced", 4, 300],
  ["advanced", 5, 200],
];

describe("генератор раздач на тысячах случайных раздач", () => {
  for (const [mode, players, count] of RUNS) {
    it(`${mode}, ${players} игрока(ов): ${count} раздач`, () => {
      let withHint = 0;
      for (let i = 0; i < count; i++) {
        const d = generateDeal(1000003 * i + players * 17 + (mode === "advanced" ? 5 : 0), mode, players);
        checkDeal(d, mode, players);
        if (d.hint) withHint++;
      }
      expect(withHint / count).toBeGreaterThan(0.95); // подсказка почти всегда находится
    }, 300_000);
  }

  it("одинаковый seed → одинаковая раздача, разный → разная", () => {
    expect(generateDeal(7, "standard", 4)).toEqual(generateDeal(7, "standard", 4));
    expect(generateDeal(7, "standard", 4)).not.toEqual(generateDeal(8, "standard", 4));
  });

  it("раздачи разнообразны: разные элементы, повороты, клетки логова и виды заметок", () => {
    const answers = new Set<number>();
    const kinds = new Set<string>();
    let rotated = 0;
    for (let i = 0; i < 200; i++) {
      const d = generateDeal(i, "advanced", 4);
      answers.add(d.answer);
      d.clues.forEach((c) => kinds.add(clueKey(c)));
      rotated += d.board.layout.filter((p) => p.rotated).length;
    }
    expect(answers.size).toBeGreaterThan(50);
    expect(kinds.size).toBeGreaterThan(30);
    expect(rotated).toBeGreaterThan(400);
  });

  it("продвинутый режим: отрицаний случайно, бывает и ни одного (журнал п. 10)", () => {
    const counts = new Set<number>();
    for (let i = 0; i < 150; i++) counts.add(generateDeal(i, "advanced", 4).clues.filter((c) => c.negated).length);
    expect(counts.has(0)).toBe(true);
    expect([...counts].some((n) => n >= 1)).toBe(true);
  });

  it("параметр: можно задать ровно одно отрицание", () => {
    for (let i = 0; i < 30; i++)
      expect(generateDeal(i, "advanced", 3, { minNegated: 1, maxNegated: 1 }).clues.filter((c) => c.negated)).toHaveLength(1);
  });

  it("неверное число игроков — ошибка", () => {
    expect(() => generateDeal(1, "standard", 2)).toThrow();
    expect(() => generateDeal(1, "standard", 6)).toThrow();
  });
});
