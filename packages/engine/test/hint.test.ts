import { describe, expect, it } from "vitest";
import { clueInCategory, hintIsTrue, hintText, generateHint, hintCategories } from "../src/hint";
import { Clue } from "../src/clues";
import { createRng } from "../src/rng";

const forestOrSwamp: Clue = { type: "twoTerrains", terrains: ["F", "S"], negated: false };
const notNearWater: Clue = { type: "nearTerrain", terrain: "W", negated: true };
const bears: Clue = { type: "nearAnimal", animal: "B", negated: false };

describe("общая подсказка", () => {
  it("категории", () => {
    expect(clueInCategory(forestOrSwamp, { kind: "terrain", terrain: "F" })).toBe(true);
    expect(clueInCategory(forestOrSwamp, { kind: "terrain", terrain: "W" })).toBe(false);
    expect(clueInCategory(notNearWater, { kind: "terrain", terrain: "W" })).toBe(true); // отрицание тоже «относится к воде»
    expect(clueInCategory(notNearWater, { kind: "distance", n: 1 })).toBe(true);
    expect(clueInCategory(bears, { kind: "animals" })).toBe(true);
    expect(clueInCategory(bears, { kind: "distance", n: 2 })).toBe(true);
    expect(clueInCategory(forestOrSwamp, { kind: "terrains" })).toBe(true);
  });
  it("правдивость и генерация", () => {
    const clues = [forestOrSwamp, notNearWater, bears];
    expect(hintIsTrue(clues, { kind: "distance", n: 3 })).toBe(true);
    expect(hintIsTrue(clues, { kind: "animals" })).toBe(false);
    const rng = createRng(1);
    for (let i = 0; i < 100; i++) expect(hintIsTrue(clues, generateHint(rng, clues)!)).toBe(true);
  });
  it("тексты", () => {
    expect(hintText({ kind: "terrain", terrain: "D" })).toBe("В текущей игре НЕТ заметок относящихся к пустыне");
    expect(hintText({ kind: "distance", n: 2 })).toBe("В текущей игре НЕТ заметок со словами «не дальше двух клеток»");
    expect(hintCategories()).toHaveLength(11);
  });
});
