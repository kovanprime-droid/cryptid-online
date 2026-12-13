import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, Room } from "@colyseus/sdk";
import { cubeCells } from "@cryptid/engine";
import type { ClientView } from "../src/session";
import { startServer } from "../src/app";

const PORT = 25671;
let server: Awaited<ReturnType<typeof startServer>>;

beforeAll(async () => {
  server = await startServer(PORT);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
});

function nextView(room: Room, pred: (v: ClientView) => boolean = () => true): Promise<ClientView> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("нет view")), 5000);
    const off = room.onMessage("view", (v: ClientView) => {
      if (pred(v)) {
        clearTimeout(timer);
        off();
        resolve(v);
      }
    });
  });
}

describe("комната по сети", () => {
  it("три клиента: лобби, старт, каждый получает только свою заметку, ход проходит", async () => {
    const client = new Client(`ws://localhost:${PORT}`);
    const a = await client.create("cryptid", { key: "ka", name: "Аня" });
    const views: Record<string, ClientView> = {};
    const rooms: Room[] = [a];
    a.onMessage("view", (v: ClientView) => (views.ka = v));
    const b = await client.joinById(a.roomId, { key: "kb", name: "Борис" });
    b.onMessage("view", (v: ClientView) => (views.kb = v));
    const c = await client.joinById(a.roomId, { key: "kc", name: "Вера" });
    c.onMessage("view", (v: ClientView) => (views.kc = v));
    rooms.push(b, c);
    await new Promise((r) => setTimeout(r, 200));
    expect(views.ka.members.map((m) => m.name)).toEqual(["Аня", "Борис", "Вера"]);

    // не-создатель не может запустить
    const err = new Promise<string>((r) => b.onMessage("error", r));
    b.send("start");
    expect(await err).toMatch(/создатель/);

    const started = nextView(c, (v) => v.game !== null);
    a.send("start");
    const vc = await started;
    await new Promise((r) => setTimeout(r, 100));
    for (const k of ["ka", "kb", "kc"]) {
      const v = views[k];
      expect(v.game!.answer).toBeNull();
      expect(v.game!.clues.filter((x) => x !== null)).toHaveLength(1);
      expect(v.game!.myClue).not.toBeNull();
    }
    expect(vc.seats!.length).toBe(3);

    // посторонний не может войти в идущую партию
    await expect(client.joinById(a.roomId, { key: "kd", name: "Гость" })).rejects.toThrow();

    // текущий игрок ставит стартовый куб — все видят его
    const cur = vc.game!.current;
    const byKey = { ka: a, kb: b, kc: c } as Record<string, Room>;
    const curKey = (["ka", "kb", "kc"] as const).find((k) => views[k].mySeat === cur)!;
    const myView = views[curKey].game!;
    // клиентская проверка допустимых клеток работает по своей заметке
    const cell = cubeCells(myView as never, cur)[0];
    const after = nextView(a, (v) => v.game!.setupStep === 1);
    byKey[curKey].send("action", { type: "placeStartCube", cell });
    const va = await after;
    expect(va.game!.tokens[cell]).toEqual([{ player: cur, kind: "cube" }]);

    // возврат по тому же ключу после обрыва
    const dropped = nextView(a, (v) => v.seats!.some((s) => !s.connected));
    await c.leave(true);
    await dropped;
    const c2 = await client.joinById(a.roomId, { key: "kc", name: "" });
    const back = await nextView(c2);
    expect(back.mySeat).toBe(views.kc.mySeat);
    expect(back.game!.myClue).toEqual(views.kc.game!.myClue);
    await Promise.all([a.leave(), b.leave(), c2.leave()]);
  });
});
