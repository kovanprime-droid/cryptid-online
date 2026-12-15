import { Client, Room } from "@colyseus/sdk";
import { useEffect, useRef, useState } from "react";
import type { Mode } from "@cryptid/engine";
import type { ClientView, ClientAction } from "../../server/src/protocol";

export type { ClientView, ClientAction };

function serverUrl(): string {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}`;
}
export const client = new Client(serverUrl());

export function newKey(): string {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Адрес вкладки игрока: комната + его личный ключ (нужен, чтобы вернуться после перезагрузки). */
export function setUrl(roomId: string, key: string | null) {
  const u = new URL(location.href);
  u.search = "";
  u.searchParams.set("room", roomId);
  if (key) u.searchParams.set("me", key);
  history.replaceState(null, "", u);
}
export function inviteUrl(roomId: string): string {
  const u = new URL(location.href);
  u.search = "";
  u.hash = "";
  u.searchParams.set("room", roomId);
  return u.toString();
}

/** Мои места в комнатах на этом устройстве: чтобы вернуться, даже открыв ссылку-приглашение заново. */
interface Seat {
  key: string;
  name: string;
}
const SEATS = "cryptid-seats";
function readSeats(): Record<string, Seat & { at: number }> {
  try {
    return JSON.parse(localStorage.getItem(SEATS) ?? "{}");
  } catch {
    return {};
  }
}
export function loadSeat(roomId: string): Seat | null {
  const s = readSeats()[roomId];
  return s && typeof s.key === "string" ? { key: s.key, name: s.name ?? "" } : null;
}
export function saveSeat(roomId: string, key: string, name: string) {
  try {
    const all = readSeats();
    all[roomId] = { key, name, at: Date.now() };
    // Храним только последние 20 комнат.
    const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 20);
    localStorage.setItem(SEATS, JSON.stringify(Object.fromEntries(keep)));
  } catch {
    /* приватный режим браузера — просто не запоминаем */
  }
}

/** Не даём бесплатному хостингу уснуть, пока открыта игра. */
export function useKeepAlive() {
  useEffect(() => {
    const t = setInterval(() => {
      fetch("/ping", { cache: "no-store" }).catch(() => {});
    }, 4 * 60 * 1000);
    return () => clearInterval(t);
  }, []);
}

export async function createRoom(key: string, name: string, mode: Mode): Promise<Room> {
  return client.create("cryptid", { key, name, mode });
}

export type ConnStatus = "connecting" | "online" | "reconnecting" | "replaced" | "failed";

/** Подключение к комнате с автоматическим возвратом по ключу. */
export function useRoom(roomId: string, key: string, name: string, initial: Room | null) {
  const [view, setView] = useState<ClientView | null>(null);
  const [status, setStatus] = useState<ConnStatus>("connecting");
  const [error, setError] = useState<string | null>(null);
  const roomRef = useRef<Room | null>(null);

  useEffect(() => {
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const attach = (room: Room) => {
      roomRef.current = room;
      setStatus("online");
      room.onMessage("view", (v: ClientView) => setView(v));
      room.onMessage("error", (e: string) => setError(e));
      room.onDrop(() => setStatus("reconnecting"));
      room.onReconnect(() => setStatus("online"));
      room.send("sync");
      room.onLeave((code: number, reason?: string) => {
        roomRef.current = null;
        if (stopped) return;
        if (code === 4001) {
          setStatus("replaced");
          return;
        }
        if (code === 4002 && reason) {
          setStatus("failed");
          setError(reason);
          return;
        }
        setStatus("reconnecting");
        retry = setTimeout(connect, 2000);
      });
    };

    const connect = async () => {
      if (stopped) return;
      try {
        const room = await client.joinById(roomId, { key, name });
        if (stopped) {
          room.leave();
          return;
        }
        attach(room);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/not found|не найден/i.test(msg)) {
          setStatus("failed");
          setError("Комната не найдена: возможно, она уже закрыта");
        } else if (/Партия уже идёт|5 игроков|Нет ключа/.test(msg)) {
          setStatus("failed");
          setError(msg);
        } else {
          setStatus("reconnecting");
          retry = setTimeout(connect, 2000);
        }
      }
    };

    if (initial) attach(initial);
    else connect();
    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      roomRef.current?.leave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, key]);

  const send = (type: string, payload?: unknown) => roomRef.current?.send(type, payload);
  return { view, status, error, clearError: () => setError(null), send };
}
