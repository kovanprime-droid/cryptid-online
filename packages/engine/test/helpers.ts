import { Board, buildCells, Structure, TilePlacement } from "../src/board";
import { Clue } from "../src/clues";
import { Deal } from "../src/generator";
import { CellId } from "../src/hex";
import { HintCategory } from "../src/hint";

/** Поле как на картинке этапа 0: элементы 1..6 по порядку, без поворотов. */
export const DEFAULT_LAYOUT: TilePlacement[] = [1, 2, 3, 4, 5, 6].map((tile) => ({ tile, rotated: false }));

export function makeBoard(structures: Structure[] = [], layout = DEFAULT_LAYOUT): Board {
  return { layout, cells: buildCells(layout), structures };
}

export function makeDeal(clues: Clue[], opts: { answer?: CellId; hint?: HintCategory | null; board?: Board } = {}): Deal {
  return {
    mode: "advanced",
    board: opts.board ?? makeBoard(),
    clues,
    answer: opts.answer ?? 0,
    hint: opts.hint === undefined ? { kind: "twoTerrains" } : opts.hint,
  };
}
