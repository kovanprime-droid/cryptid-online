import { Client, Room } from "@colyseus/core";
import type { Mode } from "@cryptid/engine";
import { ClientAction, GameSession } from "./session";

/** Сколько ждём отключившегося игрока (инструкции проекта: 5 минут). */
export const RECONNECT_SECONDS = Number(process.env.CRYPTID_RECONNECT_SECONDS ?? 300);
/** Пустая комната живёт столько, потом удаляется. */
const EMPTY_ROOM_SECONDS = 600;

interface JoinOptions {
  key?: string;
  name?: string;
  mode?: Mode;
}

/**
 * Комната Colyseus. Общего синхронизируемого состояния нет: каждому клиенту
 * отдельно уходит его ClientView (своя заметка, без чужих и без логова).
 */
export class CryptidRoom extends Room {
  maxClients = 10;
  autoDispose = false;
  session = new GameSession({ reconnectSeconds: RECONNECT_SECONDS });
  /** sessionId соединения → key игрока. */
  private keyBySession = new Map<string, string>();
  private abandonTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private emptyTimer: ReturnType<typeof setTimeout> | null = null;

  onCreate(options: JoinOptions) {
    if (options?.mode === "advanced") this.session.mode = "advanced";

    this.onMessage("setMode", (client, mode: Mode) => this.handle(client, (k) => this.session.setMode(k, mode)));
    // Комнату не запираем (lock): иначе вернуться по ссылке нельзя. Посторонних не пускает onAuth.
    this.onMessage("start", (client) =>
      this.handle(client, (k) => {
        const r = this.session.start(k);
        // Кто отвалился ещё в лобби и не вернулся — его тоже ждём 5 минут.
        if (r.ok) for (const m of this.session.members) if (!m.connected) this.startAbandon(m.key);
        return r;
      }),
    );
    // Клиент готов принимать сообщения — присылаем ему текущий вид (первое сообщение после входа могло потеряться).
    this.onMessage("sync", (client) => {
      const key = this.keyBySession.get(client.sessionId);
      if (key) client.send("view", this.session.viewFor(key));
    });
    this.onMessage("action", (client, a: ClientAction) => this.handle(client, (k) => this.session.act(k, a)));
    this.scheduleEmptyCheck();
  }

  onAuth(_client: Client, options: JoinOptions) {
    const key = typeof options?.key === "string" ? options.key.slice(0, 64) : "";
    if (!key) throw new Error("Нет ключа игрока");
    const r = this.session.admit(key, options?.name);
    if (!r.ok) throw new Error(r.error);
    return true;
  }

  onJoin(client: Client, options: JoinOptions) {
    const key = options.key!.slice(0, 64);
    // Тот же игрок открыл игру заново (перезагрузка, новая вкладка) — старое соединение отключаем.
    for (const [sid, k] of this.keyBySession) {
      if (k === key && sid !== client.sessionId) {
        this.keyBySession.delete(sid);
        this.clients.find((c) => c.sessionId === sid)?.leave(4001, "Вы открыли игру в другой вкладке");
      }
    }
    const r = this.session.join(key, options.name ?? "");
    if (!r.ok) {
      client.leave(4002, r.error);
      return;
    }
    if (r.replacedKey) {
      // Игрок вернулся по нику с другого устройства: старое соединение (если ещё висит) больше не его.
      this.cancelAbandon(r.replacedKey);
      for (const [sid, k] of this.keyBySession) {
        if (k !== r.replacedKey) continue;
        this.keyBySession.delete(sid);
        this.clients.find((c) => c.sessionId === sid)?.leave(4001, "Вы вошли в игру с другого устройства");
      }
    }
    this.keyBySession.set(client.sessionId, key);
    this.cancelAbandon(key);
    this.cancelEmpty();
    this.pushAll();
  }

  async onDrop(client: Client) {
    const key = this.keyBySession.get(client.sessionId);
    if (!key) return;
    this.session.disconnect(key);
    if (this.session.started && !this.session.finished) this.startAbandon(key);
    this.pushAll();
    // Связь оборвалась — даём клиенту вернуться тем же соединением.
    try {
      await this.allowReconnection(client, RECONNECT_SECONDS);
    } catch {
      /* не вернулся тем же соединением — onLeave */
    }
  }

  onReconnect(client: Client) {
    const key = this.keyBySession.get(client.sessionId);
    if (!key || !this.session.member(key)) {
      client.leave(4001, "Вы вошли в игру с другого устройства");
      return;
    }
    this.session.join(key, "");
    this.cancelAbandon(key);
    this.cancelEmpty();
    this.pushAll();
  }

  onLeave(client: Client) {
    const key = this.keyBySession.get(client.sessionId);
    this.keyBySession.delete(client.sessionId);
    if (key && ![...this.keyBySession.values()].includes(key)) {
      this.session.leave(key);
      if (this.session.started && !this.session.finished) this.startAbandon(key);
    }
    this.pushAll();
    this.scheduleEmptyCheck();
  }

  onDispose() {
    for (const t of this.abandonTimers.values()) clearTimeout(t);
    if (this.emptyTimer) clearTimeout(this.emptyTimer);
  }

  private handle(client: Client, fn: (key: string) => { ok: true } | { ok: false; error: string }) {
    const key = this.keyBySession.get(client.sessionId);
    if (!key) return;
    const r = fn(key);
    if (!r.ok) client.send("error", r.error);
    else this.pushAll();
  }

  private startAbandon(key: string) {
    if (this.abandonTimers.has(key)) return;
    this.abandonTimers.set(
      key,
      setTimeout(() => {
        this.abandonTimers.delete(key);
        this.session.abandon();
        this.pushAll();
      }, RECONNECT_SECONDS * 1000),
    );
  }
  private cancelAbandon(key: string) {
    const t = this.abandonTimers.get(key);
    if (t) clearTimeout(t);
    this.abandonTimers.delete(key);
  }

  private scheduleEmptyCheck() {
    if (this.keyBySession.size > 0 || this.emptyTimer) return;
    this.emptyTimer = setTimeout(() => {
      this.emptyTimer = null;
      if (this.keyBySession.size === 0) this.disconnect();
    }, EMPTY_ROOM_SECONDS * 1000);
  }
  private cancelEmpty() {
    if (this.emptyTimer) clearTimeout(this.emptyTimer);
    this.emptyTimer = null;
  }

  /** Каждому — его собственный вид партии. */
  private pushAll() {
    for (const c of this.clients) {
      const key = this.keyBySession.get(c.sessionId);
      if (key) c.send("view", this.session.viewFor(key));
    }
  }
}
