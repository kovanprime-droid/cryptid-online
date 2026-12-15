import { CellId } from "@cryptid/engine";

/**
 * Личный блокнот игрока: пометки на клетках и записи о заметках соперников.
 * Хранится только в браузере игрока (localStorage) и никуда не отправляется.
 */
export type Mark = "no" | "maybe" | "yes" | "star";

export const MARKS: { mark: Mark; sym: string; title: string }[] = [
  { mark: "no", sym: "✗", title: "Здесь точно нет" },
  { mark: "maybe", sym: "?", title: "Под вопросом" },
  { mark: "yes", sym: "✓", title: "Похоже на правду" },
  { mark: "star", sym: "★", title: "Моя догадка о логове" },
];
export const MARK_SYM: Record<Mark, string> = Object.fromEntries(MARKS.map((m) => [m.mark, m.sym])) as Record<Mark, string>;

export interface Notebook {
  marks: Record<number, Mark>;
  /** Записи о соперниках: номер игрока → текст. */
  about: Record<number, string>;
}

export const emptyNotebook = (): Notebook => ({ marks: {}, about: {} });

/** Поставить пометку; та же пометка повторно — снять. */
export function toggleMark(nb: Notebook, cell: CellId, mark: Mark): Notebook {
  const marks = { ...nb.marks };
  if (marks[cell] === mark) delete marks[cell];
  else marks[cell] = mark;
  return { ...nb, marks };
}

/** Перебор по кругу правой кнопкой: нет → ✗ → ? → ✓ → ★ → нет. */
export function cycleMark(nb: Notebook, cell: CellId): Notebook {
  const order: (Mark | undefined)[] = [undefined, "no", "maybe", "yes", "star"];
  const nextMark = order[(order.indexOf(nb.marks[cell]) + 1) % order.length];
  const marks = { ...nb.marks };
  if (nextMark) marks[cell] = nextMark;
  else delete marks[cell];
  return { ...nb, marks };
}

export function clearMarks(nb: Notebook): Notebook {
  return { ...nb, marks: {} };
}

export function setAbout(nb: Notebook, player: number, text: string): Notebook {
  return { ...nb, about: { ...nb.about, [player]: text.slice(0, 500) } };
}

export function notebookKey(roomId: string, seat: number): string {
  return `cryptid-notes:${roomId}:${seat}`;
}

interface Storage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const VALID = new Set<string>(MARKS.map((m) => m.mark));

/** Чтение с проверкой: испорченные данные не ломают игру. */
export function loadNotebook(storage: Storage | undefined, key: string): Notebook {
  try {
    const raw = JSON.parse(storage?.getItem(key) ?? "null");
    const nb = emptyNotebook();
    if (raw && typeof raw === "object") {
      for (const [k, v] of Object.entries(raw.marks ?? {})) {
        const c = Number(k);
        if (Number.isInteger(c) && c >= 0 && typeof v === "string" && VALID.has(v)) nb.marks[c] = v as Mark;
      }
      for (const [k, v] of Object.entries(raw.about ?? {})) {
        const p = Number(k);
        if (Number.isInteger(p) && p >= 0 && typeof v === "string") nb.about[p] = v.slice(0, 500);
      }
    }
    return nb;
  } catch {
    return emptyNotebook();
  }
}

export function saveNotebook(storage: Storage | undefined, key: string, nb: Notebook) {
  try {
    storage?.setItem(key, JSON.stringify(nb));
  } catch {
    /* приватный режим браузера — просто не сохраняем */
  }
}
