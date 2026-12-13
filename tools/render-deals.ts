/**
 * Рисует раздачи картинкой (PNG): поле, строения, клетка Криптида, заметки игроков, общая подсказка.
 * Запуск: npm run render -- <папка> <seed>:<режим>:<игроков> ...
 */
import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateDeal, Deal, clueText, hintText, colOf, rowOf, COLS, ROWS, Mode, Terrain, Color } from "../packages/engine/src/index";

const R = 34;
const H = Math.sqrt(3) * R;
const FILL: Record<Terrain, string> = { W: "#4a7fc1", D: "#e8c13a", M: "#9a9a9a", F: "#2e8b4e", S: "#5c3a6e" };
const COLOR: Record<Color, string> = { white: "#ffffff", green: "#3ddc6a", blue: "#3aa0ff", black: "#111111" };
const PLAYER = ["#e6194b", "#f58231", "#911eb4", "#46c0c0", "#b0b000"];

function center(id: number): [number, number] {
  const c = colOf(id), r = rowOf(id);
  return [20 + R + c * 1.5 * R, 20 + H / 2 + r * H + (c % 2 ? H / 2 : 0)];
}
function hexPoints(x: number, y: number, rr: number): string {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    return `${(x + rr * Math.cos(a)).toFixed(1)},${(y + rr * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export function renderDeal(d: Deal, title: string): string {
  const boardW = 40 + 2 * R + (COLS - 1) * 1.5 * R;
  const boardH = 40 + ROWS * H + H / 2;
  const textH = 70 + d.clues.length * 30 + 60;
  const W = Math.max(boardW, 900);
  const parts: string[] = [];
  parts.push(`<rect width="${W}" height="${boardH + textH}" fill="#f4efe4"/>`);
  for (const cell of d.board.cells) {
    const [x, y] = center(cell.id);
    parts.push(`<polygon points="${hexPoints(x, y, R)}" fill="${FILL[cell.terrain]}" stroke="#fff" stroke-width="2"/>`);
    if (cell.animal)
      parts.push(`<polygon points="${hexPoints(x, y, R * 0.78)}" fill="none" stroke="${cell.animal === "B" ? "#000" : "#ff3030"}" stroke-width="3.5" stroke-dasharray="${cell.animal === "B" ? "5,4" : "none"}"/>`);
  }
  // номера элементов
  d.board.layout.forEach((p, slot) => {
    const id = Math.floor(slot / 2) * 3 * COLS + (slot % 2) * 6;
    const [x, y] = center(id);
    parts.push(`<text x="${x - R * 0.7}" y="${y - H * 0.15}" font-family="DejaVu Sans" font-weight="bold" font-size="20" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${p.tile}${p.rotated ? "↻" : ""}</text>`);
  });
  for (const s of d.board.structures) {
    const [x, y] = center(s.cell);
    const st = `fill="${COLOR[s.color]}" stroke="${s.color === "black" ? "#fff" : "#000"}" stroke-width="2.5"`;
    if (s.kind === "monument") parts.push(`<polygon points="${x},${y - 17} ${x + 15},${y + 13} ${x - 15},${y + 13}" ${st}/>`);
    else parts.push(`<polygon points="${x - 13},${y + 12} ${x - 13},${y - 3} ${x},${y - 16} ${x + 13},${y - 3} ${x + 13},${y + 12}" ${st}/>`);
  }
  // клетка Криптида
  const [ax, ay] = center(d.answer);
  parts.push(`<polygon points="${hexPoints(ax, ay, R - 2)}" fill="none" stroke="#ff00ff" stroke-width="6"/>`);
  parts.push(`<text x="${ax}" y="${ay + 9}" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="26" fill="#ff00ff" stroke="#fff" stroke-width="4" paint-order="stroke">★</text>`);

  let ty = boardH + 30;
  const t = (txt: string, size = 18, color = "#222", bold = false) => {
    parts.push(`<text x="20" y="${ty}" font-family="DejaVu Sans" font-size="${size}" fill="${color}" ${bold ? 'font-weight="bold"' : ""}>${esc(txt)}</text>`);
    ty += size + 12;
  };
  t(title, 20, "#000", true);
  d.clues.forEach((c, i) => t(`Игрок ${i + 1}: ${clueText(c)}`, 17, c.negated ? "#b00020" : "#222"));
  t(`Общая подсказка: ${d.hint ? hintText(d.hint) : "нет"}`, 16, "#444");
  t(`★ Клетка Криптида: столбец ${colOf(d.answer) + 1}, ряд ${rowOf(d.answer) + 1}.`, 15, "#a000a0", true);
  t("Обозначения: ▲ монумент, ⌂ хижина; пунктир чёрный — медведи, красный — ягуары; ↻ — элемент повёрнут на 180°", 13, "#444");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${ty}" viewBox="0 0 ${W} ${ty}">${parts.join("")}</svg>`;
}

const [outDir, ...specs] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
for (const spec of specs) {
  const [seed, mode, players] = spec.split(":");
  const d = generateDeal(Number(seed), mode as Mode, Number(players));
  const title = `Раздача ${seed}: ${mode === "standard" ? "стандартный" : "продвинутый"} режим, ${players} игрока`;
  const svg = renderDeal(d, title);
  const png = new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: "DejaVu Sans" } }).render().asPng();
  const file = join(outDir, `раздача_${seed}_${mode}_${players}.png`);
  writeFileSync(file, png);
  console.log(file);
}
