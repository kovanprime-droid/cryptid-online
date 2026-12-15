import { CellId, LogEntry, colOf, rowOf } from "@cryptid/engine";

/** Буквы столбцов, как в «Морском бое» (без Й). */
export const COL_LETTERS = ["А", "Б", "В", "Г", "Д", "Е", "Ж", "З", "И", "К", "Л", "М"];

/** Читаемое имя клетки, совпадает с подписями столбцов и рядов на поле: «В5». */
export function cellName(id: CellId): string {
  return `${COL_LETTERS[colOf(id)]}${rowOf(id) + 1}`;
}

/** Кусочек строки истории: текст, имя игрока (раскрашивается) или фишка. */
export type Part =
  | { t: "text"; v: string }
  | { t: "player"; p: number }
  | { t: "token"; p: number; kind: "disc" | "cube" }
  | { t: "cell"; c: CellId };

export interface HistoryItem {
  icon: string;
  kind: "setup" | "ask" | "search" | "penalty" | "hint" | "end" | "skip";
  parts: Part[];
  /** Клетки, которые подсвечиваются на поле при наведении на запись. */
  cells: CellId[];
  /** Номер записи в журнале партии. */
  index: number;
  success?: boolean;
}

const txt = (v: string): Part => ({ t: "text", v });
const pl = (p: number): Part => ({ t: "player", p });
const cl = (c: CellId): Part => ({ t: "cell", c });

/** Журнал партии → строки истории ходов. Голоса за подсказку сворачиваются в одну строку на голос. */
export function historyItems(log: LogEntry[]): HistoryItem[] {
  const out: HistoryItem[] = [];
  log.forEach((e, index) => {
    switch (e.type) {
      case "startCube":
        out.push({ index, icon: "■", kind: "setup", cells: [e.cell], parts: [pl(e.player), txt(" ставит стартовый куб на "), cl(e.cell)] });
        break;
      case "skipCube":
        out.push({
          index,
          icon: "–",
          kind: "skip",
          cells: [],
          parts: [pl(e.player), txt(`: некуда поставить ${e.reason === "setup" ? "стартовый" : "штрафной"} куб, пропуск`)],
        });
        break;
      case "ask":
        out.push({
          index,
          icon: "?",
          kind: "ask",
          cells: [e.cell],
          parts: [pl(e.player), txt(" спрашивает "), pl(e.target), txt(" про "), cl(e.cell), txt(" → "), { t: "token", p: e.target, kind: e.answer }],
        });
        break;
      case "search": {
        const parts: Part[] = [pl(e.player), txt(" ищет на "), cl(e.cell)];
        if (e.discCell !== null && e.discCell !== e.cell) parts.push(txt(" (свой диск — на "), cl(e.discCell), txt(")"));
        parts.push(txt(" → "));
        if (e.answers.length === 0) parts.push(txt("ответов нет"));
        e.answers.forEach((a, i) => {
          if (i) parts.push(txt(" "));
          parts.push({ t: "token", p: a.player, kind: a.kind });
        });
        parts.push(txt(e.success ? " — НАШЁЛ!" : " — неудача"));
        const cells = [e.cell];
        if (e.discCell !== null && e.discCell !== e.cell) cells.push(e.discCell);
        out.push({ index, icon: "⌕", kind: "search", cells, parts, success: e.success });
        break;
      }
      case "penaltyCube":
        out.push({ index, icon: "■", kind: "penalty", cells: [e.cell], parts: [pl(e.player), txt(" ставит штрафной куб на "), cl(e.cell)] });
        break;
      case "hintVote":
        out.push({
          index,
          icon: "✋",
          kind: "hint",
          cells: [],
          parts: [pl(e.player), txt(e.agree ? " голосует за общую подсказку" : " отзывает голос за подсказку")],
        });
        break;
      case "hintRevealed":
        out.push({ index, icon: "💡", kind: "hint", cells: [], parts: [txt("Общая подсказка открыта")] });
        break;
      case "end":
        out.push({
          index,
          icon: "★",
          kind: "end",
          cells: [],
          parts: e.reason === "found" && e.winner !== null ? [txt("Победа: "), pl(e.winner)] : [txt("Партия прервана")],
        });
        break;
    }
  });
  return out;
}

/** Плоский текст строки (для тестов и всплывающих подсказок). */
export function plainText(item: HistoryItem, names: string[]): string {
  return item.parts
    .map((p) => {
      switch (p.t) {
        case "text":
          return p.v;
        case "player":
          return names[p.p];
        case "cell":
          return cellName(p.c);
        case "token":
          return p.kind === "disc" ? "диск" : "куб";
      }
    })
    .join("");
}

/** Клетка последнего Вопроса или Поиска. */
export function lastActionCell(log: LogEntry[]): CellId | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (e.type === "ask" || e.type === "search") return e.cell;
  }
  return null;
}

/** Номер хода (по Вопросам и Поискам) — для шапки. */
export function turnNumber(log: LogEntry[]): number {
  return log.filter((e) => e.type === "ask" || e.type === "search").length + 1;
}
