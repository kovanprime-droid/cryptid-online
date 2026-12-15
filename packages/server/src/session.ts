import { randomInt } from "node:crypto";
import {
  Action,
  GameState,
  Mode,
  applyAction,
  createGame,
  generateDeal,
  viewFor,
} from "@cryptid/engine";
import type { ClientAction, ClientView } from "./protocol";

export type { ClientAction, ClientView } from "./protocol";

/**
 * Партия в комнате без сети: лобби, старт, действия игроков, что кому показывать.
 * Сервер — единственный источник правды: клиент присылает только намерения,
 * а сюда приходит «кто» (key) и «что хочет сделать».
 */
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 5;

export interface Member {
  key: string;
  name: string;
  connected: boolean;
  /** Когда отключился (мс), пока не вернулся. */
  leftAt: number | null;
}

/** Результат входа: replacedKey — прежний ключ игрока, если он вернулся по нику с другого устройства. */
export type JoinResult = { ok: true; replacedKey?: string } | { ok: false; error: string };

export type Result = { ok: true } | { ok: false; error: string };

export interface SessionOptions {
  /** Случайность: по умолчанию криптографический генератор Node. */
  random?: (maxExclusive: number) => number;
  /** Часы (мс): по умолчанию Date.now. */
  now?: () => number;
  /** Сколько секунд ждём отключившегося (для показа «ждём ещё N мин»). */
  reconnectSeconds?: number;
}

export class GameSession {
  mode: Mode = "standard";
  members: Member[] = [];
  hostKey: string | null = null;
  /** order[i] = key игрока, который ходит i-м. */
  order: string[] | null = null;
  state: GameState | null = null;
  private random: (n: number) => number;
  private now: () => number;
  private reconnectSeconds: number;

  constructor(opts: SessionOptions = {}) {
    this.random = opts.random ?? ((n) => randomInt(n));
    this.now = opts.now ?? Date.now;
    this.reconnectSeconds = opts.reconnectSeconds ?? 300;
  }

  get started(): boolean {
    return this.state !== null;
  }
  get finished(): boolean {
    return this.state?.phase === "finished";
  }

  member(key: string): Member | undefined {
    return this.members.find((m) => m.key === key);
  }
  seatOf(key: string): number | null {
    if (!this.order) return null;
    const i = this.order.indexOf(key);
    return i < 0 ? null : i;
  }

  /** Отключившийся игрок партии с таким ником (без учёта регистра и лишних пробелов). */
  private seatByName(name: unknown): Member | undefined {
    const n = normName(name);
    if (!n || !this.started) return undefined;
    return this.members.find((m) => !m.connected && normName(m.name) === n);
  }

  /** Можно ли войти (проверка до подключения, без изменений). */
  admit(key: string, name: unknown): { ok: true } | { ok: false; error: string } {
    if (!key) return { ok: false, error: "Нет ключа игрока" };
    if (this.member(key)) return { ok: true };
    if (this.started) {
      if (this.seatByName(name)) return { ok: true };
      return { ok: false, error: "Партия уже идёт. Чтобы вернуться в неё, введите тот же ник, что был у вас в игре" };
    }
    if (this.members.length >= MAX_PLAYERS) return { ok: false, error: "В комнате уже 5 игроков" };
    return { ok: true };
  }

  /**
   * Вход или возврат игрока. Вернуться можно по своему ключу (та же ссылка)
   * или, если партия идёт, по тому же нику — тогда место переходит на новый ключ.
   */
  join(key: string, name: string): JoinResult {
    const a = this.admit(key, name);
    if (!a.ok) return a;
    const existing = this.member(key);
    if (existing) {
      existing.connected = true;
      existing.leftAt = null;
      if (!this.started && name) existing.name = this.uniqueName(name, existing);
      return { ok: true };
    }
    const byName = this.seatByName(name);
    if (byName) {
      const old = byName.key;
      byName.key = key;
      byName.connected = true;
      byName.leftAt = null;
      this.order = this.order!.map((k) => (k === old ? key : k));
      if (this.hostKey === old) this.hostKey = key;
      return { ok: true, replacedKey: old };
    }
    this.members.push({ key, name: this.uniqueName(name, null), connected: true, leftAt: null });
    if (this.hostKey === null) this.hostKey = key;
    return { ok: true };
  }

  /** Ник без повторов в комнате: второй «Саша» станет «Саша 2». */
  private uniqueName(name: unknown, self: Member | null): string {
    const base = cleanName(name, this.members.length + (self ? 0 : 1));
    const taken = new Set(this.members.filter((m) => m !== self).map((m) => normName(m.name)));
    if (!taken.has(normName(base))) return base;
    for (let i = 2; ; i++) {
      const cand = `${base.slice(0, 17)} ${i}`;
      if (!taken.has(normName(cand))) return cand;
    }
  }

  /** Связь с игроком пропала (может вернуться). */
  disconnect(key: string) {
    const m = this.member(key);
    if (!m || !m.connected) return;
    m.connected = false;
    m.leftAt = this.now();
  }

  /** Игрок окончательно ушёл. В лобби — убираем его; в партии — ждём (таймер в комнате). */
  leave(key: string) {
    const m = this.member(key);
    if (!m) return;
    if (!this.started) {
      this.members = this.members.filter((x) => x.key !== key);
      if (this.hostKey === key) this.hostKey = this.members[0]?.key ?? null;
    } else {
      this.disconnect(key);
    }
  }

  setMode(key: string, mode: Mode): Result {
    if (key !== this.hostKey) return { ok: false, error: "Режим выбирает создатель комнаты" };
    if (this.started) return { ok: false, error: "Партия уже идёт" };
    if (mode !== "standard" && mode !== "advanced") return { ok: false, error: "Нет такого режима" };
    this.mode = mode;
    return { ok: true };
  }

  start(key: string): Result {
    if (key !== this.hostKey) return { ok: false, error: "Запустить игру может только создатель комнаты" };
    if (this.started) return { ok: false, error: "Партия уже идёт" };
    const n = this.members.length;
    if (n < MIN_PLAYERS || n > MAX_PLAYERS) return { ok: false, error: "Нужно от 3 до 5 игроков" };
    // Порядок ходов случайный (Фишер — Йетс), раздача случайная — всё на сервере.
    const order = this.members.map((m) => m.key);
    for (let i = order.length - 1; i > 0; i--) {
      const j = this.random(i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    const seed = this.random(2 ** 31);
    this.order = order;
    this.state = createGame(generateDeal(seed, this.mode, n));
    return { ok: true };
  }

  act(key: string, a: ClientAction): Result {
    if (!this.state) return { ok: false, error: "Партия ещё не началась" };
    const seat = this.seatOf(key);
    if (seat === null) return { ok: false, error: "Вы не участвуете в партии" };
    const action = toEngineAction(a, seat);
    if (!action) return { ok: false, error: "Непонятное действие" };
    const r = applyAction(this.state, action);
    if (!r.ok) return r;
    this.state = r.state;
    return { ok: true };
  }

  /** Игрок не вернулся вовремя: партия заканчивается, всем показывается результат. */
  abandon() {
    if (!this.state || this.finished) return;
    const r = applyAction(this.state, { type: "abandon" });
    if (r.ok) this.state = r.state;
  }

  /** Сколько ещё ждём отключившегося игрока партии. */
  private secondsLeft(m: Member): number | null {
    if (m.connected || m.leftAt === null || !this.started || this.finished) return null;
    return Math.max(0, Math.ceil(this.reconnectSeconds - (this.now() - m.leftAt) / 1000));
  }

  viewFor(key: string): ClientView {
    const seat = this.seatOf(key);
    return {
      amHost: key === this.hostKey,
      mode: this.mode,
      members: this.members.map((m) => ({
        name: m.name,
        connected: m.connected,
        isMe: m.key === key,
        isHost: m.key === this.hostKey,
      })),
      seats: this.order
        ? this.order.map((k) => {
            const m = this.member(k)!;
            return { name: m.name, connected: m.connected, secondsLeft: this.secondsLeft(m) };
          })
        : null,
      mySeat: seat,
      game: this.state ? viewFor(this.state, seat) : null,
    };
  }
}

function normName(name: unknown): string {
  return typeof name === "string" ? name.trim().replace(/\s+/g, " ").toLowerCase().slice(0, 20) : "";
}

function cleanName(name: unknown, n: number): string {
  const s = typeof name === "string" ? name.trim().replace(/\s+/g, " ").slice(0, 20) : "";
  return s || `Игрок ${n}`;
}

const isInt = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x);

/** Разбор намерения клиента. Игрока всегда подставляет сервер — подделать чужой ход нельзя. */
export function toEngineAction(a: unknown, player: number): Action | null {
  if (!a || typeof a !== "object") return null;
  const x = a as Record<string, unknown>;
  switch (x.type) {
    case "placeStartCube":
    case "placePenaltyCube":
      return isInt(x.cell) ? { type: x.type, player, cell: x.cell } : null;
    case "ask":
      return isInt(x.cell) && isInt(x.target) ? { type: "ask", player, cell: x.cell, target: x.target } : null;
    case "search":
      if (!isInt(x.cell)) return null;
      if (x.discCell !== undefined && !isInt(x.discCell)) return null;
      return { type: "search", player, cell: x.cell, ...(x.discCell !== undefined ? { discCell: x.discCell as number } : {}) };
    case "voteHint":
      return typeof x.agree === "boolean" ? { type: "voteHint", player, agree: x.agree } : null;
    default:
      return null;
  }
}
