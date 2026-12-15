import { describe, expect, it } from "vitest";
import { cycleMark, clearMarks, emptyNotebook, loadNotebook, notebookKey, saveNotebook, setAbout, toggleMark } from "../src/notebook";

function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe("личный блокнот", () => {
  it("пометка ставится, повторно та же — снимается, другая — заменяет", () => {
    let nb = toggleMark(emptyNotebook(), 10, "no");
    expect(nb.marks[10]).toBe("no");
    nb = toggleMark(nb, 10, "yes");
    expect(nb.marks[10]).toBe("yes");
    nb = toggleMark(nb, 10, "yes");
    expect(nb.marks[10]).toBeUndefined();
  });

  it("правая кнопка перебирает пометки по кругу", () => {
    let nb = emptyNotebook();
    const seen: (string | undefined)[] = [];
    for (let i = 0; i < 5; i++) {
      nb = cycleMark(nb, 3);
      seen.push(nb.marks[3]);
    }
    expect(seen).toEqual(["no", "maybe", "yes", "star", undefined]);
  });

  it("стирание пометок не трогает записи о соперниках", () => {
    let nb = setAbout(toggleMark(emptyNotebook(), 1, "star"), 2, "не вода");
    nb = clearMarks(nb);
    expect(nb.marks).toEqual({});
    expect(nb.about[2]).toBe("не вода");
  });

  it("исходный блокнот не меняется (неизменяемые данные)", () => {
    const a = emptyNotebook();
    toggleMark(a, 1, "no");
    setAbout(a, 1, "x");
    expect(a).toEqual(emptyNotebook());
  });

  it("сохраняется и читается отдельно для каждой комнаты и игрока", () => {
    const st = memStorage();
    const nb = setAbout(toggleMark(emptyNotebook(), 7, "maybe"), 1, "у медведей");
    saveNotebook(st, notebookKey("room1", 0), nb);
    expect(loadNotebook(st, notebookKey("room1", 0))).toEqual(nb);
    expect(loadNotebook(st, notebookKey("room1", 1))).toEqual(emptyNotebook());
    expect(loadNotebook(st, notebookKey("room2", 0))).toEqual(emptyNotebook());
  });

  it("испорченные данные в браузере не ломают игру", () => {
    const st = memStorage();
    st.setItem("k1", "{не json");
    expect(loadNotebook(st, "k1")).toEqual(emptyNotebook());
    st.setItem("k2", JSON.stringify({ marks: { 5: "no", 6: "взлом", "-1": "no", x: "yes" }, about: { 1: "ok", 2: 42 } }));
    expect(loadNotebook(st, "k2")).toEqual({ marks: { 5: "no" }, about: { 1: "ok" } });
    expect(loadNotebook(undefined, "k")).toEqual(emptyNotebook());
    const broken = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
    expect(() => saveNotebook(broken, "k", emptyNotebook())).not.toThrow();
  });

  it("длинный текст обрезается", () => {
    expect(setAbout(emptyNotebook(), 0, "a".repeat(900)).about[0]).toHaveLength(500);
  });
});
