import { describe, expect, it } from "vitest";
import { LogEntry, applyAction, cellId, createGame, generateDeal, cubeCells, GameState } from "@cryptid/engine";
import { cellName, historyItems, lastActionCell, plainText, turnNumber } from "../src/history";

const names = ["Аня", "Борис", "Вера"];

describe("история ходов", () => {
  it("клетки называются как в «Морском бое»: буква столбца и номер ряда", () => {
    expect(cellName(cellId(0, 0))).toBe("А1");
    expect(cellName(cellId(2, 4))).toBe("В5");
    expect(cellName(cellId(9, 8))).toBe("К9"); // без «Й»
    expect(cellName(cellId(11, 8))).toBe("М9");
  });

  it("каждый вид записи превращается в понятную строку с клетками для подсветки", () => {
    const log: LogEntry[] = [
      { type: "startCube", player: 0, cell: 5 },
      { type: "skipCube", player: 1, reason: "setup" },
      { type: "ask", player: 0, target: 2, cell: 14, answer: "disc" },
      { type: "search", player: 1, cell: 20, discCell: 30, answers: [{ player: 2, kind: "disc" }, { player: 0, kind: "cube" }], success: false },
      { type: "penaltyCube", player: 1, cell: 40 },
      { type: "hintVote", player: 2, agree: true },
      { type: "hintVote", player: 2, agree: false },
      { type: "hintRevealed" },
      { type: "search", player: 2, cell: 50, discCell: 50, answers: [], success: true },
      { type: "end", winner: 2, reason: "found" },
    ];
    const items = historyItems(log);
    expect(items).toHaveLength(log.length);
    const t = items.map((i) => plainText(i, names));
    expect(t[0]).toBe(`Аня ставит стартовый куб на ${cellName(5)}`);
    expect(t[1]).toContain("Борис: некуда поставить стартовый куб");
    expect(t[2]).toBe(`Аня спрашивает Вера про ${cellName(14)} → диск`);
    expect(t[3]).toBe(`Борис ищет на ${cellName(20)} (свой диск — на ${cellName(30)}) → диск куб — неудача`);
    expect(items[3].cells).toEqual([20, 30]);
    expect(t[4]).toBe(`Борис ставит штрафной куб на ${cellName(40)}`);
    expect(t[5]).toContain("голосует за");
    expect(t[6]).toContain("отзывает голос");
    expect(t[7]).toBe("Общая подсказка открыта");
    expect(t[8]).toContain("НАШЁЛ");
    expect(items[8].success).toBe(true);
    expect(items[8].cells).toEqual([50]);
    expect(t[9]).toBe("Победа: Вера");
    expect(plainText(historyItems([{ type: "end", winner: null, reason: "abandoned" }])[0], names)).toBe("Партия прервана");
    expect(lastActionCell(log)).toBe(50);
    expect(lastActionCell([])).toBeNull();
    expect(turnNumber(log)).toBe(4);
  });

  it("история настоящей партии строится без пропусков", () => {
    let s: GameState = createGame(generateDeal(7, "standard", 3));
    while (s.phase === "setup") {
      const r = applyAction(s, { type: "placeStartCube", player: s.current, cell: cubeCells(s, s.current)[0] });
      if (!r.ok) throw new Error(r.error);
      s = r.state;
    }
    const items = historyItems(s.log);
    expect(items.length).toBe(s.log.length);
    for (const i of items) expect(plainText(i, names)).not.toContain("undefined");
  });
});
