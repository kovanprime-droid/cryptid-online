import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, Room } from "@colyseus/sdk";
import type { ClientView } from "../src/session";

// Короткое ожидание отключившегося, чтобы тест не ждал 5 минут. Задаём до загрузки комнаты.
process.env.CRYPTID_RECONNECT_SECONDS = "1";
const { startServer } = await import("../src/app");

const PORT = 25672;
let server: Awaited<ReturnType<typeof startServer>>;
const url = `ws://localhost:${PORT}`;

beforeAll(async () => {
  server = await startServer(PORT);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
});

function nextView(room: Room, pred: (v: ClientView) => boolean = () => true, ms = 5000): Promise<ClientView> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("нет view")), ms);
    const off = room.onMessage("view", (v: ClientView) => {
      if (pred(v)) {
        clearTimeout(timer);
        off();
        resolve(v);
      }
    });
  });
}

/** Три игрока в комнате, партия запущена. */
async function startedRoom() {
  const client = new Client(url);
  const a = await client.create("cryptid", { key: "ka", name: "Аня" });
  const b = await client.joinById(a.roomId, { key: "kb", name: "Борис" });
  const c = await client.joinById(a.roomId, { key: "kc", name: "Вера" });
  const views: Record<string, ClientView> = {};
  a.onMessage("view", (v: ClientView) => (views.ka = v));
  b.onMessage("view", (v: ClientView) => (views.kb = v));
  c.onMessage("view", (v: ClientView) => (views.kc = v));
  const started = nextView(c, (v) => v.game !== null);
  a.send("start");
  await started;
  await new Promise((r) => setTimeout(r, 100));
  return { client, a, b, c, views };
}

describe("возврат в партию и брошенная партия", () => {
  it("сервер отвечает на /ping (не даём хостингу уснуть)", async () => {
    const r = await fetch(`http://localhost:${PORT}/ping`);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("ok");
  });

  it("вернуться по тому же нику с другого устройства; чужой ник не пускает", async () => {
    const { client, a, b, c, views } = await startedRoom();
    const mySeat = views.kc.mySeat;
    const myClue = views.kc.game!.myClue;

    const dropped = nextView(a, (v) => v.seats!.some((s) => !s.connected));
    await c.leave(true);
    const vd = await dropped;
    const off = vd.seats![mySeat!];
    expect(off.connected).toBe(false);
    expect(off.secondsLeft).not.toBeNull();

    await expect(client.joinById(a.roomId, { key: "stranger", name: "Гость" })).rejects.toThrow(/тот же ник/);

    const back = nextView(a, (v) => v.seats!.every((s) => s.connected));
    const c2 = await new Client(url).joinById(a.roomId, { key: "kc-phone", name: "вера" });
    const v2 = await nextView(c2);
    expect(v2.mySeat).toBe(mySeat);
    expect(v2.game!.myClue).toEqual(myClue);
    expect(v2.seats![mySeat!].name).toBe("Вера");
    await back;
    await Promise.all([a.leave(), b.leave(), c2.leave()]);
  });

  it("игрок не вернулся вовремя — партия заканчивается, всем видны логово и заметки", async () => {
    const { a, b, c, views } = await startedRoom();
    const ended = nextView(a, (v) => v.game!.phase === "finished", 5000);
    await c.leave(true);
    const v = await ended;
    expect(v.game!.endReason).toBe("abandoned");
    expect(v.game!.answer).not.toBeNull();
    expect(v.game!.clues.every((x) => x !== null)).toBe(true);
    expect(views.kb.game).not.toBeNull();
    await Promise.all([a.leave(), b.leave()]);
  });

  it("вернулся вовремя — партия продолжается", async () => {
    const { client, a, b, c } = await startedRoom();
    await c.leave(true);
    const c2 = await client.joinById(a.roomId, { key: "kc", name: "" });
    const v = await nextView(c2);
    await new Promise((r) => setTimeout(r, 1500));
    expect(v.game!.phase).not.toBe("finished");
    const later = await new Promise<ClientView>((r) => {
      c2.onMessage("view", r);
      c2.send("sync");
    });
    expect(later.game!.phase).not.toBe("finished");
    await Promise.all([a.leave(), b.leave(), c2.leave()]);
  });
});
