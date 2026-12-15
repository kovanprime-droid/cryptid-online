/**
 * Сквозная проверка в настоящем браузере: три вкладки играют партию до победы.
 * Запуск: npm run e2e  (нужен собранный клиент: npm run build)
 * Скриншоты — в папку из аргумента (по умолчанию e2e-out).
 */
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { matchMaker } from "@colyseus/core";
import { GameState, searchCells } from "../packages/engine/src/index";
import { startServer } from "../packages/server/src/app";
import type { CryptidRoom } from "../packages/server/src/room";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright") as typeof import("playwright");
type Page = import("playwright").Page;

const PORT = 2601;
const out = process.argv[2] ?? "e2e-out";
mkdirSync(out, { recursive: true });

function check(cond: unknown, msg: string) {
  if (!cond) throw new Error("ПРОВАЛ: " + msg);
  console.log("✓ " + msg);
}

const server = await startServer(PORT);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 820 }, deviceScaleFactor: 2 });
const errors: string[] = [];
const pages: Page[] = [];
const newPage = async () => {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(String(e)));
  pages.push(p);
  return p;
};

try {
  const p1 = await newPage();
  await p1.goto(`http://localhost:${PORT}/`);
  await p1.getByTestId("name").fill("Аня");
  await p1.getByTestId("create").click();
  const invite = await p1.getByTestId("invite").inputValue();
  check(invite.includes("?room="), "создатель получил ссылку-приглашение");
  const roomId = new URL(invite).searchParams.get("room")!;

  for (const name of ["Борис", "Вера"]) {
    const p = await newPage();
    await p.goto(invite);
    await p.getByTestId("name").fill(name);
    await p.getByTestId("join").click();
    await p.getByTestId("members").waitFor();
  }
  await p1.locator("[data-testid=members] li").nth(2).waitFor();
  check((await p1.getByTestId("members").innerText()).includes("Вера"), "все три игрока в лобби");
  check(await pages[1].getByTestId("start").count() === 0, "кнопка старта только у создателя");
  await p1.screenshot({ path: `${out}/1_лобби.png` });
  await p1.getByTestId("start").click();
  for (const p of pages) await p.locator(".game").waitFor();
  check(true, "игра началась во всех вкладках");

  const room = matchMaker.getLocalRoomById(roomId) as unknown as CryptidRoom;
  const state = () => room.session.state as GameState;
  const pageOfSeat = async (seat: number) => {
    for (const p of pages) if ((await p.locator(".game").getAttribute("data-seat")) === String(seat)) return p;
    throw new Error("нет вкладки для игрока " + seat);
  };
  const waitLog = async (n: number) => {
    for (let i = 0; i < 100 && state().log.length <= n; i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 150));
  };
  const clickCell = (p: Page, cell: number) => p.locator(`[data-cell="${cell}"]`).click({ force: true });

  // заметки: в каждой вкладке видна только своя
  for (const p of pages) {
    const seat = Number(await p.locator(".game").getAttribute("data-seat"));
    const txt = await p.getByTestId("my-clue").innerText();
    check(txt.length > 10, `вкладка игрока ${seat + 1} видит свою заметку: «${txt}»`);
  }

  // стартовые кубы
  while (state().phase === "setup") {
    const cur = state().current;
    const p = await pageOfSeat(cur);
    const allowed = p.locator("[data-allowed]");
    await allowed.first().waitFor();
    const cell = Number(await allowed.first().getAttribute("data-cell"));
    const n = state().log.length;
    await clickCell(p, cell);
    await waitLog(n);
  }
  check(state().tokens.flat().filter((t) => t.kind === "cube").length === 6, "расставлено 6 стартовых кубов");
  await (await pageOfSeat(state().current)).screenshot({ path: `${out}/2_после_расстановки.png` });

  const penaltyIfNeeded = async () => {
    if (state().phase !== "penalty") return;
    const p = await pageOfSeat(state().current);
    const n = state().log.length;
    await p.locator("[data-allowed]").first().waitFor();
    await clickCell(p, Number(await p.locator("[data-allowed]").first().getAttribute("data-cell")));
    await waitLog(n);
    check(state().log.at(-1)!.type === "penaltyCube", "штрафной куб поставлен");
  };

  // Вопрос
  {
    const cur = state().current;
    const p = await pageOfSeat(cur);
    const cell = Number(await p.locator("[data-allowed]").first().getAttribute("data-cell"));
    await clickCell(p, cell);
    const n = state().log.length;
    await p.locator("[data-testid^=ask-]").first().click();
    await waitLog(n);
    const e = state().log.at(-1)!;
    check(e.type === "ask" && e.player === cur, `Вопрос задан, ответ системы: ${e.type === "ask" ? e.answer : "?"}`);
    await penaltyIfNeeded();
  }

  // этап 4: личный блокнот — пометка на клетке, видна только себе, переживает перезагрузку
  {
    const p = pages[1];
    await p.getByTestId("tool-no").click();
    await clickCell(p, 0);
    await p.getByTestId("tool-star").click();
    await clickCell(p, 1);
    await p.keyboard.press("Escape");
    check((await p.locator('[data-cell="0"]').getAttribute("data-mark")) === "no", "блокнот: пометка ✗ поставлена");
    check((await p.locator('[data-cell="1"]').getAttribute("data-mark")) === "star", "блокнот: пометка ★ поставлена");
    await p.locator('[data-cell="2"]').click({ button: "right", force: true });
    check((await p.locator('[data-cell="2"]').getAttribute("data-mark")) === "no", "блокнот: правая кнопка ставит пометку");
    await p.locator("textarea").first().fill("не вода?");
    check((await pages[0].locator("[data-mark]").count()) === 0, "чужие пометки другим игрокам не видны");
    await p.locator('[data-cell="1"]').hover({ force: true });
    check((await p.getByTestId("cellinfo").innerText()).includes("пометка"), "строка под полем описывает клетку под курсором");
    await p.screenshot({ path: `${out}/5_блокнот.png` });
  }

  // этап 4: общая подсказка — голосование всех трёх игроков
  {
    for (let i = 0; i < 2; i++) await pages[i].getByTestId("vote-hint").click();
    await pages[2].getByText("Голосов: 2 из 3").waitFor();
    check(true, "все видят, сколько голосов за подсказку");
    await pages[2].getByTestId("vote-hint").click();
    for (const p of pages) await p.locator(".hintbox.open").waitFor();
    const t = await pages[0].getByTestId("hint").innerText();
    check(t.includes("НЕТ заметок"), `подсказка открылась у всех: «${t.split("\n").at(-1)}»`);
  }

  // этап 4: история ходов — наведение подсвечивает клетку
  {
    const p = pages[0];
    await p.locator("[data-testid=history] li.h-ask").first().hover();
    check((await p.locator(".hl-ring").count()) === 1, "наведение на запись истории подсвечивает клетку на поле");
    await p.screenshot({ path: `${out}/6_подсказка_и_история.png` });
  }

  // перезагрузка вкладки посреди партии
  {
    const p = pages[1];
    const before = await p.getByTestId("my-clue").innerText();
    await p.reload();
    await p.locator(".game").waitFor();
    check((await p.getByTestId("my-clue").innerText()) === before, "после перезагрузки вкладка вернулась на своё место");
    check((await p.locator("[data-mark]").count()) === 3, "пометки блокнота сохранились после перезагрузки");
    check((await p.locator("textarea").first().inputValue()) === "не вода?", "записи о соперниках сохранились");
  }

  // вкладку закрыли совсем → открыли ссылку-приглашение заново → «Вернуться в игру»
  {
    const p = pages[2];
    const before = await p.getByTestId("my-clue").innerText();
    await p.close();
    pages.splice(2, 1);
    await p1.getByTestId("wait-left").waitFor();
    check(/ждём ещё [45]:\d\d/.test(await p1.getByTestId("wait-left").innerText()), "остальные видят, что игрок отключился, и сколько его ждут");
    await p1.screenshot({ path: `${out}/2_игрок_отключился.png` });
    const p3 = await newPage();
    await p3.goto(invite);
    await p3.getByTestId("resume").click();
    await p3.locator(".game").waitFor();
    check((await p3.getByTestId("my-clue").innerText()) === before, "по ссылке-приглашению на том же устройстве — вернулся на своё место");
    await p1.getByTestId("wait-left").waitFor({ state: "detached" });

    // то же, но с другого устройства (чистый браузер) — по нику
    await p3.close();
    pages.splice(pages.indexOf(p3), 1);
    await p1.getByTestId("wait-left").waitFor();
    const other = await browser.newContext({ viewport: { width: 1400, height: 820 }, deviceScaleFactor: 2 });
    const p4 = await other.newPage();
    p4.on("pageerror", (e) => errors.push(String(e)));
    pages.push(p4);
    await p4.goto(invite);
    check((await p4.getByTestId("resume").count()) === 0, "на другом устройстве кнопки «Вернуться» нет");
    await p4.getByTestId("name").fill(" вера ");
    await p4.getByTestId("join").click();
    await p4.locator(".game").waitFor();
    check((await p4.getByTestId("my-clue").innerText()) === before, "с другого устройства по тому же нику — вернулся на своё место");
    await p1.getByTestId("wait-left").waitFor({ state: "detached" });
  }

  // неудачный Поиск (если есть подходящая клетка, отличная от логова)
  {
    const cur = state().current;
    const cell = searchCells(state(), cur).find((c) => c !== state().answer);
    if (cell !== undefined) {
      const p = await pageOfSeat(cur);
      await clickCell(p, cell);
      const n = state().log.length;
      await p.getByTestId("search").click();
      if (await p.locator("[data-allowed]").count() && state().log.length === n) {
        await clickCell(p, Number(await p.locator("[data-allowed]").first().getAttribute("data-cell")));
      }
      await waitLog(n);
      const e = state().log.find((x, i) => i >= n && x.type === "search");
      check(e && e.type === "search" && !e.success, "Поиск не на клетке Криптида прерван кубом");
      await p.screenshot({ path: `${out}/3_неудачный_поиск.png` });
      await penaltyIfNeeded();
    }
  }

  // победный Поиск
  {
    const cur = state().current;
    const p = await pageOfSeat(cur);
    const n = state().log.length;
    await clickCell(p, state().answer);
    await p.getByTestId("search").click();
    await new Promise((r) => setTimeout(r, 200));
    if (state().log.length === n) {
      // свой диск уже здесь — выбираем клетку для нового диска
      await clickCell(p, Number(await p.locator("[data-allowed]").first().getAttribute("data-cell")));
    }
    await waitLog(n);
    check(state().phase === "finished" && state().winner === cur, "Поиск на клетке Криптида — победа");
    for (const q of pages) {
      await q.getByTestId("result").waitFor();
      const t = await q.getByTestId("result").innerText();
      check(t.includes("нашёл") && t.split("\n").length >= 5, "вкладка показывает победителя и все заметки");
    }
    await p.screenshot({ path: `${out}/4_победа.png` });
  }

  check(errors.length === 0, "в браузере нет ошибок JavaScript" + (errors.length ? ": " + errors.join("; ") : ""));
  console.log("\nСКВОЗНАЯ ПРОВЕРКА ПРОЙДЕНА");
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  await Promise.race([server.gracefullyShutdown(false), new Promise((r) => setTimeout(r, 2000))]);
  process.exit(process.exitCode ?? 0);
}
