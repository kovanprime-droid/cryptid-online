import { describe, expect, it } from "vitest";
import { cubeCells, generateDeal, searchCells } from "@cryptid/engine";
import { GameSession, toEngineAction } from "../src/session";

function lobby(n: number, random?: (k: number) => number) {
  const s = new GameSession(random ? { random } : {});
  for (let i = 0; i < n; i++) expect(s.join(`k${i}`, `Имя ${i}`).ok).toBe(true);
  return s;
}

/** Ставит стартовые кубы за всех, пока идёт расстановка. */
function finishSetup(s: GameSession) {
  while (s.state!.phase === "setup") {
    const p = s.state!.current;
    const cell = cubeCells(s.state!, p)[0];
    expect(s.act(s.order![p], { type: "placeStartCube", cell }).ok).toBe(true);
  }
}

describe("лобби", () => {
  it("первый вошедший — создатель, имена по умолчанию", () => {
    const s = new GameSession();
    s.join("a", "");
    s.join("b", "  Боб  ");
    expect(s.hostKey).toBe("a");
    expect(s.members.map((m) => m.name)).toEqual(["Игрок 1", "Боб"]);
  });

  it("старт только создателем и только при 3–5 игроках", () => {
    const s = lobby(2);
    expect(s.start("k0").ok).toBe(false);
    s.join("k2", "");
    expect(s.start("k1").ok).toBe(false);
    expect(s.start("k0").ok).toBe(true);
    expect(s.state!.playerCount).toBe(3);
  });

  it("шестой игрок не входит, после старта новые не входят", () => {
    const s = lobby(5);
    expect(s.join("k5", "").ok).toBe(false);
    const t = lobby(3);
    t.start("k0");
    expect(t.join("new", "").ok).toBe(false);
    expect(t.join("k1", "").ok).toBe(true); // возврат своего — можно
  });

  it("режим выбирает только создатель до старта", () => {
    const s = lobby(3);
    expect(s.setMode("k1", "advanced").ok).toBe(false);
    expect(s.setMode("k0", "advanced").ok).toBe(true);
    s.start("k0");
    expect(s.state!.mode).toBe("advanced");
    expect(s.setMode("k0", "standard").ok).toBe(false);
  });

  it("уход из лобби убирает игрока и передаёт роль создателя", () => {
    const s = lobby(3);
    s.leave("k0");
    expect(s.members.length).toBe(2);
    expect(s.hostKey).toBe("k1");
  });

  it("порядок ходов случайный: встречаются разные порядки", () => {
    const orders = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const s = lobby(3);
      s.start("k0");
      orders.add(s.order!.join(","));
    }
    expect(orders.size).toBeGreaterThan(3);
  });
});

describe("скрытая информация", () => {
  it("каждый видит только свою заметку, логово и подсказка скрыты до конца", () => {
    const s = lobby(4);
    s.start("k0");
    for (const m of s.members) {
      const v = s.viewFor(m.key);
      const seat = v.mySeat!;
      expect(v.game!.myClue).toEqual(s.state!.clues[seat]);
      expect(v.game!.answer).toBeNull();
      expect(v.game!.hint).toBeNull();
      v.game!.clues.forEach((c, i) => (i === seat ? expect(c).not.toBeNull() : expect(c).toBeNull()));
      const json = JSON.stringify(v);
      expect(json).not.toContain('"answer":' + s.state!.answer);
      // ключи других игроков не уходят на клиент
      for (const o of s.members) if (o.key !== m.key) expect(json).not.toContain(`"${o.key}"`);
    }
  });

  it("после конца партии все видят логово и все заметки", () => {
    const s = lobby(3);
    s.start("k0");
    finishSetup(s);
    const p = s.state!.current;
    expect(s.act(s.order![p], { type: "search", cell: s.state!.answer }).ok).toBe(true);
    const v = s.viewFor("k1");
    expect(v.game!.phase).toBe("finished");
    expect(v.game!.winner).toBe(p);
    expect(v.game!.answer).toBe(s.state!.answer);
    expect(v.game!.clues.every((c) => c !== null)).toBe(true);
  });
});

describe("действия", () => {
  it("игрока подставляет сервер: нельзя ходить за другого", () => {
    const s = lobby(3);
    s.start("k0");
    const cur = s.state!.current;
    const other = s.order![(cur + 1) % 3];
    const cell = cubeCells(s.state!, cur)[0];
    // даже если клиент пришлёт player — он игнорируется
    expect(s.act(other, { type: "placeStartCube", cell, player: cur } as never).ok).toBe(false);
  });

  it("мусор от клиента отклоняется", () => {
    expect(toEngineAction(null, 0)).toBeNull();
    expect(toEngineAction({ type: "ask", cell: "5", target: 1 }, 0)).toBeNull();
    expect(toEngineAction({ type: "search", cell: 1.5 }, 0)).toBeNull();
    expect(toEngineAction({ type: "abandon" }, 0)).toBeNull();
    expect(toEngineAction({ type: "search", cell: 3, discCell: 7 }, 2)).toEqual({ type: "search", player: 2, cell: 3, discCell: 7 });
  });

  it("чужой участник не может действовать", () => {
    const s = lobby(3);
    s.start("k0");
    expect(s.act("stranger", { type: "placeStartCube", cell: 0 }).ok).toBe(false);
  });

  it("неудачный Поиск → штрафной куб → ход следующего", () => {
    // ищем раздачу, где у текущего игрока есть подходящая клетка, на которой кто-то поставит куб
    for (let attempt = 0; attempt < 50; attempt++) {
      const s = lobby(3);
      s.start("k0");
      finishSetup(s);
      const st = s.state!;
      const p = st.current;
      const cell = searchCells(st, p).find((c) => c !== st.answer);
      if (cell === undefined) continue;
      expect(s.act(s.order![p], { type: "search", cell }).ok).toBe(true);
      expect(s.state!.phase).toBe("penalty");
      const pc = cubeCells(s.state!, p)[0];
      expect(s.act(s.order![p], { type: "placePenaltyCube", cell: pc }).ok).toBe(true);
      expect(s.state!.phase).toBe("turn");
      expect(s.state!.current).toBe((p + 1) % 3);
      return;
    }
    throw new Error("не нашли подходящую раздачу");
  });

  it("брошенная партия заканчивается без победителя", () => {
    const s = lobby(3);
    s.start("k0");
    s.disconnect("k2");
    expect(s.member("k2")!.connected).toBe(false);
    s.abandon();
    expect(s.state!.phase).toBe("finished");
    expect(s.state!.endReason).toBe("abandoned");
    expect(s.viewFor("k0").game!.answer).toBe(s.state!.answer);
  });

  it("раздача соответствует генератору движка", () => {
    let calls = 0;
    const seq = [0, 0, 12345]; // перестановка 3 игроков (2 вызова) + seed
    const s = lobby(3, () => seq[calls++]);
    s.start("k0");
    expect(s.state!.answer).toBe(generateDeal(12345, "standard", 3).answer);
  });

  it("обрыв в лобби не выкидывает сразу: вернулся по ключу — тот же ник", () => {
    const s = lobby(3);
    s.disconnect("k1");
    expect(s.members.length).toBe(3);
    expect(s.member("k1")!.connected).toBe(false);
    expect(s.join("k1", "").ok).toBe(true);
    expect(s.member("k1")!.name).toBe("Имя 1");
    expect(s.member("k1")!.connected).toBe(true);
  });

  it("одинаковые ники в лобби различаются номером", () => {
    const s = new GameSession();
    s.join("a", "Саша");
    s.join("b", " саша ");
    s.join("c", "Саша");
    expect(s.members.map((m) => m.name)).toEqual(["Саша", "саша 2", "Саша 3"]);
    // повторный вход со своим ником не переименовывает
    s.join("a", "Саша");
    expect(s.member("a")!.name).toBe("Саша");
  });

  it("возврат в партию по тому же нику с другого устройства: место, заметка, роль создателя", () => {
    const s = lobby(3);
    s.start("k0");
    const seat = s.seatOf("k0");
    const clue = s.viewFor("k0").game!.myClue;
    // пока игрок на связи, занять его место по нику нельзя
    expect(s.admit("x", "Имя 0").ok).toBe(false);
    s.disconnect("k0");
    // чужой ник не пускает
    const bad = s.join("x", "Кто-то");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toMatch(/тот же ник/);
    const r = s.join("new", "  имя   0 ");
    expect(r).toEqual({ ok: true, replacedKey: "k0" });
    expect(s.seatOf("new")).toBe(seat);
    expect(s.member("k0")).toBeUndefined();
    expect(s.hostKey).toBe("new");
    expect(s.viewFor("new").game!.myClue).toEqual(clue);
    expect(s.viewFor("new").seats![seat!].connected).toBe(true);
    // старый ключ больше не действует
    expect(s.act("k0", { type: "voteHint", agree: true }).ok).toBe(false);
  });

  it("отключившемуся показывается, сколько его ещё ждут", () => {
    let t = 1_000_000;
    const s = new GameSession({ now: () => t, reconnectSeconds: 300 });
    for (let i = 0; i < 3; i++) s.join(`k${i}`, `Имя ${i}`);
    s.start("k0");
    expect(s.viewFor("k0").seats!.every((x) => x.secondsLeft === null)).toBe(true);
    s.disconnect("k1");
    t += 61_000;
    const seat = s.seatOf("k1")!;
    expect(s.viewFor("k0").seats![seat].secondsLeft).toBe(239);
    t += 1_000_000;
    expect(s.viewFor("k0").seats![seat].secondsLeft).toBe(0);
    s.join("k1", "");
    expect(s.viewFor("k0").seats![seat].secondsLeft).toBeNull();
  });
});


describe("общая подсказка через комнату (этап 4)", () => {
  it("голоса видны всем, текст подсказки — только после открытия; при 4 игроках хватает трёх голосов", () => {
    const s = lobby(4, (k) => k - 1);
    expect(s.start("k0").ok).toBe(true);
    // голосовать можно в любой момент, даже во время расстановки кубов
    const voters = s.order!.slice(0, 2);
    for (const k of voters) expect(s.act(k, { type: "voteHint", agree: true }).ok).toBe(true);
    const v = s.viewFor(s.order![3]);
    expect(v.game!.hintVotes.filter(Boolean)).toHaveLength(2);
    expect(v.game!.hintRevealed).toBe(false);
    expect(v.game!.hint).toBeNull();
    // отзыв голоса
    expect(s.act(voters[1], { type: "voteHint", agree: false }).ok).toBe(true);
    expect(s.viewFor(s.order![3]).game!.hintVotes.filter(Boolean)).toHaveLength(1);
    // третий и четвёртый голос: открывается на третьем
    expect(s.act(voters[1], { type: "voteHint", agree: true }).ok).toBe(true);
    expect(s.act(s.order![2], { type: "voteHint", agree: true }).ok).toBe(true);
    for (const k of s.order!) {
      const g = s.viewFor(k).game!;
      expect(g.hintRevealed).toBe(true);
      expect(g.hint).not.toBeNull();
    }
    expect(s.act(s.order![3], { type: "voteHint", agree: true }).ok).toBe(false);
  });

  it("неправильный голос отклоняется", () => {
    expect(toEngineAction({ type: "voteHint", agree: "да" }, 0)).toBeNull();
  });
});
