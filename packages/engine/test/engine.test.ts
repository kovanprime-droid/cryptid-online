import { describe, expect, it } from "vitest";
import {
  applyAction, createGame, GameState, Action, fits, cubeCells, askTargets, searchCells, searchDiscCells,
  hasCube, viewFor, hintVotesNeeded,
} from "../src/engine";
import { Clue } from "../src/clues";
import { allCells, CellId } from "../src/hex";
import { makeDeal } from "./helpers";
import { generateDeal } from "../src/generator";
import { createRng, pick } from "../src/rng";

const FS: Clue = { type: "twoTerrains", terrains: ["F", "S"], negated: false }; // лес или болото
const FM: Clue = { type: "twoTerrains", terrains: ["F", "M"], negated: false }; // лес или горы
const FD: Clue = { type: "twoTerrains", terrains: ["F", "D"], negated: false }; // лес или пустыня
const FW: Clue = { type: "twoTerrains", terrains: ["F", "W"], negated: false };
/** Подходит всем клеткам: чёрных строений нет, «дальше трёх клеток от чёрных» верно везде. */
const EVERYWHERE: Clue = { type: "nearColor", color: "black", negated: true };

function ok(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function err(s: GameState, a: Action): string {
  const r = applyAction(s, a);
  expect(r.ok).toBe(false);
  return r.ok ? "" : r.error;
}
function cell(s: GameState, pred: (c: CellId) => boolean, skip: CellId[] = []): CellId {
  const c = allCells().find((x) => !skip.includes(x) && pred(x));
  if (c === undefined) throw new Error("нет такой клетки");
  return c;
}
/** Расставить стартовые кубы первыми подходящими клетками. */
function finishSetup(s: GameState): GameState {
  while (s.phase === "setup") s = ok(s, { type: "placeStartCube", player: s.current, cell: cubeCells(s, s.current)[0] });
  return s;
}
const terrain = (s: GameState, c: CellId) => s.board.cells[c].terrain;

describe("начало партии: стартовые кубы", () => {
  it("по кругу по 2 куба, затем ходит первый игрок", () => {
    let s = createGame(makeDeal([FS, FM, FD]));
    expect(s.phase).toBe("setup");
    const order: number[] = [];
    while (s.phase === "setup") {
      order.push(s.current);
      s = ok(s, { type: "placeStartCube", player: s.current, cell: cubeCells(s, s.current)[0] });
    }
    expect(order).toEqual([0, 1, 2, 0, 1, 2]);
    expect(s.phase).toBe("turn");
    expect(s.current).toBe(0);
    expect(s.tokens.flat().filter((t) => t.kind === "cube")).toHaveLength(6);
  });
  it("куб только на неподходящую по своей заметке клетку", () => {
    const s = createGame(makeDeal([FS, FM, FD]));
    const forest = cell(s, (c) => terrain(s, c) === "F");
    expect(err(s, { type: "placeStartCube", player: 0, cell: forest })).toMatch(/нельзя/);
  });
  it("не в свою очередь — нельзя", () => {
    const s = createGame(makeDeal([FS, FM, FD]));
    expect(err(s, { type: "placeStartCube", player: 1, cell: cubeCells(s, 1)[0] })).toMatch(/очередь/);
  });
  it("один куб на клетку", () => {
    let s = createGame(makeDeal([FS, FM, FD]));
    const water = cell(s, (c) => terrain(s, c) === "W");
    s = ok(s, { type: "placeStartCube", player: 0, cell: water });
    expect(err(s, { type: "placeStartCube", player: 1, cell: water })).toMatch(/нельзя/);
  });
  it("нет подходящих клеток — куб не ставится, игра идёт дальше (журнал п. 7)", () => {
    let s = createGame(makeDeal([EVERYWHERE, FM, FD]));
    expect(s.current).toBe(1); // игрок 0 пропущен
    expect(s.log[0]).toEqual({ type: "skipCube", player: 0, reason: "setup" });
    s = finishSetup(s);
    expect(s.phase).toBe("turn");
    expect(s.tokens.flat().filter((t) => t.player === 0)).toHaveLength(0);
    expect(s.tokens.flat().filter((t) => t.kind === "cube")).toHaveLength(4);
  });
});

describe("Вопрос", () => {
  const base = () => finishSetup(createGame(makeDeal([FS, FM, FD])));
  it("соперник подходит — ставится его диск, ход переходит дальше", () => {
    let s = base();
    const c = cell(s, (x) => terrain(s, x) === "M" && !hasCube(s, x));
    s = ok(s, { type: "ask", player: 0, cell: c, target: 1 });
    expect(s.tokens[c]).toContainEqual({ player: 1, kind: "disc" });
    expect(s.current).toBe(1);
    expect(s.phase).toBe("turn");
  });
  it("можно спросить о клетке, не подходящей самому спрашивающему", () => {
    let s = base();
    const c = cell(s, (x) => terrain(s, x) === "M" && !hasCube(s, x));
    expect(fits(s, 0, c)).toBe(false);
    s = ok(s, { type: "ask", player: 0, cell: c, target: 1 });
  });
  it("соперник не подходит — его куб, спрашивающий ставит штрафной куб, затем ход дальше", () => {
    let s = base();
    const c = cell(s, (x) => terrain(s, x) === "W" && !hasCube(s, x));
    s = ok(s, { type: "ask", player: 0, cell: c, target: 2 });
    expect(s.tokens[c]).toContainEqual({ player: 2, kind: "cube" });
    expect(s.phase).toBe("penalty");
    expect(s.penaltyPlayer).toBe(0);
    expect(err(s, { type: "ask", player: 0, cell: 0, target: 1 })).toBeTruthy();
    expect(err(s, { type: "placePenaltyCube", player: 1, cell: cubeCells(s, 1)[0] })).toMatch(/другой/);
    const forest = cell(s, (x) => terrain(s, x) === "F" && !hasCube(s, x));
    expect(err(s, { type: "placePenaltyCube", player: 0, cell: forest })).toMatch(/нельзя/);
    s = ok(s, { type: "placePenaltyCube", player: 0, cell: cubeCells(s, 0)[0] });
    expect(s.phase).toBe("turn");
    expect(s.current).toBe(1);
  });
  it("нельзя спрашивать на клетке с кубом", () => {
    const s = base();
    const c = cell(s, (x) => hasCube(s, x));
    expect(err(s, { type: "ask", player: 0, cell: c, target: 1 })).toMatch(/куб/);
    expect(askTargets(s, 0, c)).toEqual([]);
  });
  it("нельзя спросить соперника, у которого уже есть фишка на клетке (журнал п. 6)", () => {
    let s = base();
    const c = cell(s, (x) => terrain(s, x) === "F" && !hasCube(s, x));
    s = ok(s, { type: "ask", player: 0, cell: c, target: 1 }); // диск игрока 1
    expect(askTargets(s, 1, c)).toEqual([0, 2]);
    expect(askTargets(s, 2, c)).toEqual([0]);
    s = ok(s, { type: "ask", player: 1, cell: c, target: 2 });
    expect(err(s, { type: "ask", player: 2, cell: c, target: 1 })).toMatch(/фишка/);
  });
  it("нельзя спрашивать себя и не в свой ход", () => {
    const s = base();
    expect(err(s, { type: "ask", player: 0, cell: 50, target: 0 })).toMatch(/соперника/);
    expect(err(s, { type: "ask", player: 1, cell: 50, target: 0 })).toMatch(/не ваш/);
  });
  it("штрафной куб некуда ставить — пропускается (журнал п. 7)", () => {
    let s = finishSetup(createGame(makeDeal([EVERYWHERE, FM, FD])));
    const c = cell(s, (x) => terrain(s, x) === "W" && !hasCube(s, x));
    s = ok(s, { type: "ask", player: 0, cell: c, target: 1 });
    expect(s.phase).toBe("turn");
    expect(s.current).toBe(1);
    expect(s.log.at(-1)).toEqual({ type: "skipCube", player: 0, reason: "penalty" });
  });
});

describe("Поиск", () => {
  // 4 игрока: все любят лес, кроме разницы во второй местности
  const base = () => finishSetup(createGame(makeDeal([FS, FM, FD, FW])));
  it("только на подходящей по своей заметке клетке без куба", () => {
    const s = base();
    const mountain = cell(s, (x) => terrain(s, x) === "M" && !hasCube(s, x));
    expect(err(s, { type: "search", player: 0, cell: mountain })).toMatch(/подходящей/);
    expect(searchCells(s, 0).every((c) => fits(s, 0, c) && !hasCube(s, c))).toBe(true);
  });
  it("все подходят — победа, свой диск + диски всех", () => {
    let s = base();
    const forest = cell(s, (x) => terrain(s, x) === "F" && !hasCube(s, x));
    s = ok(s, { type: "search", player: 0, cell: forest });
    expect(s.phase).toBe("finished");
    expect(s.winner).toBe(0);
    expect(s.tokens[forest].map((t) => t.player)).toEqual([0, 1, 2, 3]);
    expect(err(s, { type: "ask", player: 1, cell: 0, target: 0 })).toMatch(/окончена/);
  });
  it("отвечают по часовой стрелке, поиск прерывается на первом кубе, затем штрафной куб", () => {
    let s = base();
    // ход переходит к игроку 2: он ищет на болоте; игрок 3 (W/F) — куб, игроки 0, 1 не отвечают
    s = ok(s, { type: "ask", player: 0, cell: cell(s, (x) => terrain(s, x) === "F" && !hasCube(s, x)), target: 1 });
    s = ok(s, { type: "ask", player: 1, cell: cell(s, (x) => terrain(s, x) === "F" && !hasCube(s, x) && s.tokens[x].length === 0), target: 2 });
    expect(s.current).toBe(2);
    const desert = cell(s, (x) => terrain(s, x) === "D" && !hasCube(s, x) && s.tokens[x].length === 0);
    s = ok(s, { type: "search", player: 2, cell: desert });
    expect(s.tokens[desert]).toEqual([
      { player: 2, kind: "disc" },
      { player: 3, kind: "cube" },
    ]);
    expect(s.phase).toBe("penalty");
    s = ok(s, { type: "placePenaltyCube", player: 2, cell: cubeCells(s, 2)[0] });
    expect(s.current).toBe(3);
  });
  it("игрок с диском на клетке пропускает ответ", () => {
    let s = base();
    const forest = cell(s, (x) => terrain(s, x) === "F" && !hasCube(s, x));
    s = ok(s, { type: "ask", player: 0, cell: forest, target: 2 }); // диск игрока 2
    s = ok(s, { type: "search", player: 1, cell: forest });
    const search = s.log.at(-2)!;
    expect(search.type).toBe("search");
    if (search.type === "search") expect(search.answers.map((a) => a.player)).toEqual([3, 0]);
  });
  it("свой диск уже на клетке — нужно поставить диск на другую подходящую клетку", () => {
    let s = base();
    const forest = cell(s, (x) => terrain(s, x) === "F" && !hasCube(s, x));
    s = ok(s, { type: "ask", player: 0, cell: forest, target: 1 }); // диск игрока 1
    s = ok(s, { type: "ask", player: 1, cell: cell(s, (x) => terrain(s, x) === "F" && !hasCube(s, x), [forest]), target: 0 });
    s = ok(s, { type: "ask", player: 2, cell: cell(s, (x) => terrain(s, x) === "W" && !hasCube(s, x)), target: 3 });
    s = ok(s, { type: "ask", player: 3, cell: cell(s, (x) => terrain(s, x) === "W" && s.tokens[x].length === 0), target: 0 });
    s = ok(s, { type: "placePenaltyCube", player: 3, cell: cubeCells(s, 3)[0] });
    s = ok(s, { type: "ask", player: 0, cell: cell(s, (x) => terrain(s, x) === "M" && !hasCube(s, x)), target: 1 });
    expect(s.current).toBe(1);
    expect(err(s, { type: "search", player: 1, cell: forest })).toMatch(/другую/);
    expect(err(s, { type: "search", player: 1, cell: forest, discCell: forest })).toMatch(/другую/);
    const wrong = cell(s, (x) => terrain(s, x) === "W");
    expect(err(s, { type: "search", player: 1, cell: forest, discCell: wrong })).toMatch(/другую/);
    const alt = searchDiscCells(s, 1, forest)[0];
    s = ok(s, { type: "search", player: 1, cell: forest, discCell: alt });
    expect(s.tokens[alt]).toContainEqual({ player: 1, kind: "disc" });
    expect(s.tokens[forest].filter((t) => t.player === 1)).toHaveLength(1);
    expect(s.winner).toBe(1);
  });
});

describe("общая подсказка: голосование", () => {
  it("3 игрока — нужны все", () => {
    expect(hintVotesNeeded(3)).toBe(3);
    let s = createGame(makeDeal([FS, FM, FD]));
    s = ok(s, { type: "voteHint", player: 0, agree: true });
    s = ok(s, { type: "voteHint", player: 1, agree: true });
    expect(s.hintRevealed).toBe(false);
    expect(viewFor(s, 0).hint).toBeNull();
    s = ok(s, { type: "voteHint", player: 2, agree: true });
    expect(s.hintRevealed).toBe(true);
    expect(viewFor(s, 0).hint).toEqual({ kind: "twoTerrains" });
    expect(err(s, { type: "voteHint", player: 2, agree: true })).toMatch(/открыта/);
  });
  it("4–5 игроков — все, кроме одного; голос можно отозвать", () => {
    expect(hintVotesNeeded(4)).toBe(3);
    expect(hintVotesNeeded(5)).toBe(4);
    let s = createGame(makeDeal([FS, FM, FD, FW]));
    s = ok(s, { type: "voteHint", player: 0, agree: true });
    s = ok(s, { type: "voteHint", player: 1, agree: true });
    s = ok(s, { type: "voteHint", player: 1, agree: false });
    s = ok(s, { type: "voteHint", player: 2, agree: true });
    expect(s.hintRevealed).toBe(false);
    s = ok(s, { type: "voteHint", player: 3, agree: true });
    expect(s.hintRevealed).toBe(true);
  });
  it("подсказки нет — голосовать нельзя", () => {
    const s = createGame(makeDeal([FS, FM, FD], { hint: null }));
    expect(err(s, { type: "voteHint", player: 0, agree: true })).toMatch(/нет/);
  });
});

describe("скрытая информация и прочее", () => {
  it("игрок видит только свою заметку; ответ скрыт до конца партии", () => {
    const deal = generateDeal(123, "advanced", 4);
    let s = createGame(deal);
    const v = viewFor(s, 1);
    expect(v.myClue).toEqual(deal.clues[1]);
    expect(v.clues.filter((c) => c !== null)).toHaveLength(1);
    expect(v.answer).toBeNull();
    expect(v.hint).toBeNull();
    const json = JSON.stringify(v);
    for (const i of [0, 2, 3]) if (JSON.stringify(deal.clues[i]) !== JSON.stringify(deal.clues[1])) expect(json).not.toContain(JSON.stringify(deal.clues[i]));
    expect(json).not.toContain('"answer":' + deal.answer);
    const spectator = viewFor(s, null);
    expect(spectator.clues.every((c) => c === null)).toBe(true);
    s = ok(s, { type: "abandon" });
    const end = viewFor(s, 1);
    expect(end.clues).toEqual(deal.clues);
    expect(end.answer).toBe(deal.answer);
    expect(s.endReason).toBe("abandoned");
  });
  it("исходное состояние не меняется", () => {
    const s = createGame(makeDeal([FS, FM, FD]));
    const copy = structuredClone(s);
    ok(s, { type: "placeStartCube", player: 0, cell: cubeCells(s, 0)[0] });
    expect(s).toEqual(copy);
  });
  it("неверные данные отклоняются", () => {
    const s = finishSetup(createGame(makeDeal([FS, FM, FD])));
    expect(err(s, { type: "ask", player: 9, cell: 0, target: 1 })).toBeTruthy();
    expect(err(s, { type: "ask", player: 0, cell: 500, target: 1 })).toBeTruthy();
    expect(err(s, { type: "search", player: 0, cell: -1 })).toBeTruthy();
  });
});

describe("случайные партии до конца (инварианты правил)", () => {
  it("200 партий случайными допустимыми ходами", () => {
    for (let g = 0; g < 200; g++) {
      const mode = g % 2 ? "advanced" : "standard";
      const deal = generateDeal(g * 31 + 7, mode, 3 + (g % 3));
      const rng = createRng(g);
      let s = createGame(deal);
      for (let step = 0; step < 2000 && s.phase !== "finished"; step++) {
        const p = s.current;
        if (s.phase === "setup") s = ok(s, { type: "placeStartCube", player: p, cell: pick(rng, cubeCells(s, p)) });
        else if (s.phase === "penalty") s = ok(s, { type: "placePenaltyCube", player: p, cell: pick(rng, cubeCells(s, p)) });
        else if (rng() < 0.25 || !allCells().some((c) => askTargets(s, p, c).length > 0)) {
          // Поиск доступен всегда: клетка Криптида подходит всем и на ней не бывает куба
          expect(searchCells(s, p)).toContain(deal.answer);
          const c = pick(rng, searchCells(s, p));
          const alt = searchDiscCells(s, p, c);
          s = ok(s, { type: "search", player: p, cell: c, discCell: alt.length ? pick(rng, alt) : undefined });
        } else {
          const cells = allCells().filter((c) => askTargets(s, p, c).length > 0);
          const c = pick(rng, cells);
          s = ok(s, { type: "ask", player: p, cell: c, target: pick(rng, askTargets(s, p, c)) });
        }
        // инварианты
        for (const c of allCells()) {
          const t = s.tokens[c];
          expect(t.filter((x) => x.kind === "cube").length).toBeLessThanOrEqual(1);
          expect(new Set(t.map((x) => x.player)).size).toBe(t.length);
          for (const x of t) expect(fits(s, x.player, c)).toBe(x.kind === "disc");
        }
        // на клетке Криптида куб не появляется никогда
        expect(hasCube(s, deal.answer)).toBe(false);
      }
      expect(s.phase).toBe("finished");
      const last = s.log.filter((e) => e.type === "search").at(-1)!;
      if (last.type === "search") expect(last.cell).toBe(deal.answer); // победа только на клетке Криптида
    }
  }, 300_000);
});
