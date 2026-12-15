import { memo } from "react";
import { COLS, ROWS, Board as BoardData, CellId, Color, Terrain, Token, colOf, rowOf, structureAt } from "@cryptid/engine";
import { PLAYER_COLORS } from "./colors";
import { COL_LETTERS } from "./history";
import { MARK_SYM, Mark } from "./notebook";

const R = 34;
const H = Math.sqrt(3) * R;
const PADX = 30;
const PADY = 26;
export const TERRAIN_FILL: Record<Terrain, string> = { W: "#3f7cc0", D: "#e2b84a", M: "#9b958c", F: "#2f7d4a", S: "#6a4d78" };
export const TERRAIN_NAME: Record<Terrain, string> = { W: "Вода", D: "Пустыня", M: "Горы", F: "Лес", S: "Болото" };
const STRUCT_FILL: Record<Color, string> = { white: "#ffffff", green: "#3ddc6a", blue: "#3aa0ff", black: "#111111" };
export const COLOR_NAME: Record<Color, string> = { white: "белый", green: "зелёный", blue: "синий", black: "чёрный" };

function center(id: CellId): [number, number] {
  const c = colOf(id);
  const r = rowOf(id);
  return [PADX + R + c * 1.5 * R, PADY + H / 2 + r * H + (c % 2 ? H / 2 : 0)];
}
function hexPoints(x: number, y: number, rr: number): string {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    return `${(x + rr * Math.cos(a)).toFixed(1)},${(y + rr * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
}

export interface BoardProps {
  board: BoardData;
  tokens: Token[][];
  /** Клетки, на которые сейчас можно нажать (подсвечены). */
  allowed: Set<CellId> | null;
  selected: CellId | null;
  /** Клетка последнего Вопроса/Поиска. */
  lastCell: CellId | null;
  /** Сколько последних фишек на клетке последнего хода появились в нём (для поочерёдной анимации). */
  lastAdded: { cell: CellId; count: number } | null;
  answer: CellId | null;
  /** Клетки, подсвеченные из истории ходов. */
  highlight: CellId[];
  /** Пометки личного блокнота. */
  marks: Record<number, Mark>;
  /** Клетки, подходящие по своей заметке (если игрок включил показ). */
  myCells: Set<CellId> | null;
  onCellClick: (id: CellId) => void;
  onCellMark: (id: CellId) => void;
  onCellHover: (id: CellId | null) => void;
}

export const Board = memo(function Board(props: BoardProps) {
  const { board, tokens, allowed, selected, lastCell, lastAdded, answer, highlight, marks, myCells, onCellClick, onCellMark, onCellHover } = props;
  const W = PADX + 6 + 2 * R + (COLS - 1) * 1.5 * R;
  const Ht = PADY + 6 + ROWS * H + H / 2;
  return (
    <svg className="board" viewBox={`0 0 ${W} ${Ht}`} data-testid="board" onMouseLeave={() => onCellHover(null)}>
      <Defs />
      {/* подписи столбцов и рядов: клетка «В5» = столбец В, ряд 5 */}
      {COL_LETTERS.map((l, c) => (
        <text key={"c" + c} x={PADX + R + c * 1.5 * R} y={PADY - 9} className="axis" textAnchor="middle">
          {l}
        </text>
      ))}
      {Array.from({ length: ROWS }, (_, r) => (
        <text key={"r" + r} x={PADX - 14} y={PADY + H / 2 + r * H + 5} className="axis" textAnchor="middle">
          {r + 1}
        </text>
      ))}
      {board.cells.map((cell) => {
        const [x, y] = center(cell.id);
        const isAllowed = allowed?.has(cell.id) ?? false;
        const dim = allowed !== null && !isAllowed;
        const st = structureAt(board, cell.id);
        const mark = marks[cell.id];
        const list = tokens[cell.id];
        return (
          <g
            key={cell.id}
            data-cell={cell.id}
            data-allowed={isAllowed ? "1" : undefined}
            data-mark={mark}
            className={"cell" + (isAllowed ? " allowed" : "") + (dim ? " dim" : "")}
            onClick={() => onCellClick(cell.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              onCellMark(cell.id);
            }}
            onMouseEnter={() => onCellHover(cell.id)}
          >
            <polygon points={hexPoints(x, y, R)} fill={TERRAIN_FILL[cell.terrain]} className="hex" />
            <polygon points={hexPoints(x, y, R)} fill={`url(#pat-${cell.terrain})`} pointerEvents="none" />
            <polygon points={hexPoints(x, y, R)} fill="none" stroke="#f3ead6" strokeWidth={2} pointerEvents="none" />
            {cell.animal && (
              <polygon
                points={hexPoints(x, y, R * 0.8)}
                fill="none"
                stroke={cell.animal === "B" ? "#111" : "#e02828"}
                strokeWidth={3}
                strokeDasharray={cell.animal === "B" ? "5,4" : undefined}
                pointerEvents="none"
              />
            )}
            {myCells?.has(cell.id) && (
              <polygon points={hexPoints(x, y, R - 5)} fill="rgba(170,255,120,0.18)" stroke="#b6ff7a" strokeWidth={2} strokeDasharray="2,3" pointerEvents="none" />
            )}
            {st && <StructureIcon x={x} y={y} kind={st.kind} color={st.color} />}
            {mark && <MarkIcon mark={mark} x={x} y={st ? y + 21 : y + 1} />}
            {list.map((t, i) => {
              const fresh = lastAdded && lastAdded.cell === cell.id ? i - (list.length - lastAdded.count) : -1;
              return <TokenIcon key={i} t={t} {...tokenPos(x, y, i)} delay={fresh >= 0 ? 0.15 + fresh * 0.45 : 0} />;
            })}
            {dim && <polygon points={hexPoints(x, y, R)} fill="rgba(15,12,8,0.5)" pointerEvents="none" />}
            {isAllowed && <polygon points={hexPoints(x, y, R - 3)} className="allowed-ring" pointerEvents="none" />}
            {lastCell === cell.id && <polygon points={hexPoints(x, y, R - 2)} className="last-ring" pointerEvents="none" />}
            {highlight.includes(cell.id) && <polygon points={hexPoints(x, y, R - 2)} className="hl-ring" pointerEvents="none" />}
            {selected === cell.id && <polygon points={hexPoints(x, y, R - 3)} className="sel-ring" pointerEvents="none" />}
            {answer === cell.id && (
              <g pointerEvents="none">
                <polygon points={hexPoints(x, y, R - 3)} fill="none" stroke="#ff00ff" strokeWidth={6} />
                <text className="lair" x={x} y={y + 11} textAnchor="middle" fontSize={32} fill="#ff2bd6" stroke="#fff" strokeWidth={3} paintOrder="stroke">
                  ★
                </text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
});

/** Узоры местности: лёгкие штрихи поверх цвета, чтобы клетки различались не только цветом. */
function Defs() {
  return (
    <defs>
      <pattern id="pat-W" width="16" height="10" patternUnits="userSpaceOnUse">
        <path d="M0 6 Q4 2 8 6 T16 6" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1.4" />
      </pattern>
      <pattern id="pat-D" width="12" height="12" patternUnits="userSpaceOnUse">
        <circle cx="3" cy="3" r="1" fill="rgba(120,70,0,0.35)" />
        <circle cx="9" cy="9" r="0.8" fill="rgba(120,70,0,0.3)" />
      </pattern>
      <pattern id="pat-M" width="18" height="14" patternUnits="userSpaceOnUse">
        <path d="M2 12 L8 4 L14 12" fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="1.3" />
      </pattern>
      <pattern id="pat-F" width="14" height="14" patternUnits="userSpaceOnUse">
        <path d="M7 2 L11 9 L3 9 Z" fill="rgba(0,40,10,0.35)" />
      </pattern>
      <pattern id="pat-S" width="12" height="12" patternUnits="userSpaceOnUse">
        <path d="M3 10 L3 5 M6 10 L6 3 M9 10 L9 6" stroke="rgba(210,255,200,0.25)" strokeWidth="1.1" />
      </pattern>
      {PLAYER_COLORS.map((c, i) => (
        <radialGradient key={i} id={`disc-${i}`} cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.7" />
          <stop offset="35%" stopColor={c} />
          <stop offset="100%" stopColor={c} />
        </radialGradient>
      ))}
    </defs>
  );
}

/** До 5 фишек по кругу вокруг центра клетки. */
function tokenPos(x: number, y: number, i: number) {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
  return { x: x + 19 * Math.cos(a), y: y + 19 * Math.sin(a) };
}

function TokenIcon({ t, x, y, delay }: { t: Token; x: number; y: number; delay: number }) {
  const fill = PLAYER_COLORS[t.player];
  const style = { transformOrigin: `${x}px ${y}px`, animationDelay: `${delay}s` };
  return t.kind === "disc" ? (
    <g className="token disc" style={style} pointerEvents="none">
      <ellipse cx={x + 1} cy={y + 3} rx={8} ry={6} fill="rgba(0,0,0,0.35)" />
      <circle cx={x} cy={y} r={8} fill={`url(#disc-${t.player})`} stroke="#fff" strokeWidth={1.8} />
    </g>
  ) : (
    <g className="token cube" style={style} pointerEvents="none">
      <rect x={x - 6.5} y={y - 4.5} width={14} height={14} fill="rgba(0,0,0,0.35)" />
      <rect x={x - 8} y={y - 8} width={15} height={15} fill={fill} stroke="#111" strokeWidth={1.8} rx={1.5} />
      <polygon points={`${x - 7},${y - 7} ${x + 6},${y - 7} ${x + 3},${y - 4} ${x - 4},${y - 4}`} fill="rgba(255,255,255,0.45)" />
    </g>
  );
}

function MarkIcon({ mark, x, y }: { mark: Mark; x: number; y: number }) {
  return (
    <g className={"mark mark-" + mark} pointerEvents="none">
      {mark === "no" && <circle cx={x} cy={y - 5} r={10} fill="rgba(0,0,0,0.45)" />}
      <text x={x} y={y + 1} textAnchor="middle" fontSize={mark === "star" ? 19 : 17} fontWeight={700} paintOrder="stroke" strokeWidth={3}>
        {MARK_SYM[mark]}
      </text>
    </g>
  );
}

export function StructureIcon({ x, y, kind, color, size = 1 }: { x: number; y: number; kind: "monument" | "hut"; color: Color; size?: number }) {
  const s = size;
  const st = { fill: STRUCT_FILL[color], stroke: color === "black" ? "#fff" : "#000", strokeWidth: 2, strokeLinejoin: "round" as const };
  return kind === "monument" ? (
    <g pointerEvents="none">
      <polygon points={`${x + 2},${y - 9 * s} ${x + 12 * s},${y + 11 * s} ${x - 8 * s},${y + 11 * s}`} fill="rgba(0,0,0,0.3)" />
      <polygon points={`${x},${y - 11 * s} ${x + 10 * s},${y + 9 * s} ${x - 10 * s},${y + 9 * s}`} {...st} />
    </g>
  ) : (
    <g pointerEvents="none">
      <polygon
        points={`${x - 7 * s},${y + 10 * s} ${x - 7 * s},${y} ${x + 2},${y - 9 * s} ${x + 11 * s},${y} ${x + 11 * s},${y + 10 * s}`}
        fill="rgba(0,0,0,0.3)"
      />
      <polygon points={`${x - 9 * s},${y + 8 * s} ${x - 9 * s},${y - 2 * s} ${x},${y - 11 * s} ${x + 9 * s},${y - 2 * s} ${x + 9 * s},${y + 8 * s}`} {...st} />
    </g>
  );
}
