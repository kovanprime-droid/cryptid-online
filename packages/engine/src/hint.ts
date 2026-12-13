import { Terrain, TERRAINS } from "./board";
import { Clue } from "./clues";
import { Rng, pick } from "./rng";

/**
 * Общая подсказка: «в текущей игре НЕТ заметок …». Категории — из списка в правилах.
 * Заметка относится к категории независимо от отрицания (строгое толкование, чтобы
 * подсказка была правдивой при любом прочтении).
 */
export type HintCategory =
  | { kind: "distance"; n: 1 | 2 | 3 }
  | { kind: "twoTerrains" }
  | { kind: "terrains" }
  | { kind: "animals" }
  | { kind: "terrain"; terrain: Terrain };

export function hintCategories(): HintCategory[] {
  return [
    { kind: "distance", n: 1 },
    { kind: "distance", n: 2 },
    { kind: "distance", n: 3 },
    { kind: "twoTerrains" },
    { kind: "terrains" },
    { kind: "animals" },
    ...TERRAINS.map((terrain) => ({ kind: "terrain" as const, terrain })),
  ];
}

export function clueInCategory(c: Clue, h: HintCategory): boolean {
  switch (h.kind) {
    case "distance":
      if (h.n === 1) return c.type === "nearTerrain" || c.type === "nearAnyAnimal";
      if (h.n === 2) return c.type === "nearStructure" || c.type === "nearAnimal";
      return c.type === "nearColor";
    case "twoTerrains":
      return c.type === "twoTerrains";
    case "terrains":
      return c.type === "twoTerrains" || c.type === "nearTerrain";
    case "animals":
      return c.type === "nearAnyAnimal" || c.type === "nearAnimal";
    case "terrain":
      return (
        (c.type === "twoTerrains" && c.terrains.includes(h.terrain)) ||
        (c.type === "nearTerrain" && c.terrain === h.terrain)
      );
  }
}

export function hintIsTrue(clues: Clue[], h: HintCategory): boolean {
  return clues.every((c) => !clueInCategory(c, h));
}

/** Случайная правдивая подсказка для раздачи, или null, если правдивых нет. */
export function generateHint(rng: Rng, clues: Clue[]): HintCategory | null {
  const ok = hintCategories().filter((h) => hintIsTrue(clues, h));
  return ok.length ? pick(rng, ok) : null;
}

const T_GEN: Record<Terrain, string> = { W: "воде", D: "пустыне", M: "горам", F: "лесу", S: "болоту" };

export function hintText(h: HintCategory): string {
  const base = "В текущей игре НЕТ заметок ";
  switch (h.kind) {
    case "distance":
      return base + `со словами «не дальше ${["", "одной клетки", "двух клеток", "трёх клеток"][h.n]}»`;
    case "twoTerrains":
      return base + "указывающих на два вида местности";
    case "terrains":
      return base + "относящихся к видам местности";
    case "animals":
      return base + "относящихся к территориям животных";
    case "terrain":
      return base + `относящихся к ${T_GEN[h.terrain]}`;
  }
}
