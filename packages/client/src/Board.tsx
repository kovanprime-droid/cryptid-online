import { COLS, ROWS, Board as BoardData, CellId, Color, Terrain, Token, colOf, rowOf, structureAt } from "@cryptid/engine";
import { PLAYER_COLORS } from "./colors";

const R = 34;
const H = Math.sqrt(3) * R;
const PAD = 6;
export const TERRAIN_FILL: Record<Terrain, string> = { W: "#4a7fc1", D: "#e3bd3a", M: "#9a9a9a", F: "#2e8b4e", S: "#6b4a7e" };
export const TERRAIN_NAME: Record<Terrain, string> = { W: "Вода", D: "Пустыня", M: "Горы", F: "Лес", S: "Болото" };
const STRUCT_FILL: Record<Color, string> = { white: "#ffffff", green: "#3ddc6a", blue: "#3aa0ff", black: "#111111" };
const COLOR_NAME: Record<Color, string> = { white: "белый", green: "зелёный", blue: "синий", black: "чёрный" };

function center(id: CellId): [number, number] {
  const c = colOf(id);
  const r = rowOf(id);
  return [PAD + R + c * 1.5 * R, PAD + H / 2 + r * H + (c % 2 ? H / 2 : 0)];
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
  answer: CellId | null;
  onCellClick: (id: CellId) => void;
}

export function Board({ board, tokens, allowed, selected, lastCell, answer, onCellClick }: BoardProps) {
  const W = 2 * PAD + 2 * R + (COLS - 1) * 1.5 * R;
  const Ht = 2 * PAD + ROWS * H + H / 2;
  return (
    <svg className="board" viewBox={`0 0 ${W} ${Ht}`} data-testid="board">
      {board.cells.map((cell) => {
        const [x, y] = center(cell.id);
        const isAllowed = allowed?.has(cell.id) ?? false;
        const dim = allowed !== null && !isAllowed;
        const st = structureAt(board, cell.id);
        const title =
          `${TERRAIN_NAME[cell.terrain]}` +
          (cell.animal ? `, территория ${cell.animal === "B" ? "медведей" : "ягуаров"}` : "") +
          (st ? `, ${st.kind === "monument" ? "монумент" : "хижина"} (${COLOR_NAME[st.color]})` : "");
        return (
          <g
            key={cell.id}
            data-cell={cell.id}
            data-allowed={isAllowed ? "1" : undefined}
            className={"cell" + (isAllowed ? " allowed" : "") + (dim ? " dim" : "")}
            onClick={() => onCellClick(cell.id)}
          >
            <title>{title}</title>
            <polygon points={hexPoints(x, y, R)} fill={TERRAIN_FILL[cell.terrain]} stroke="#f4efe4" strokeWidth={2} />
            {cell.animal && (
              <polygon
                points={hexPoints(x, y, R * 0.8)}
                fill="none"
                stroke={cell.animal === "B" ? "#000" : "#ff3030"}
                strokeWidth={3}
                strokeDasharray={cell.animal === "B" ? "5,4" : undefined}
              />
            )}
            {st && <StructureIcon x={x} y={y} kind={st.kind} color={st.color} />}
            {tokens[cell.id].map((t, i) => (
              <TokenIcon key={i} t={t} {...tokenPos(x, y, i)} />
            ))}
            {dim && <polygon points={hexPoints(x, y, R)} fill="rgba(20,20,20,0.45)" pointerEvents="none" />}
            {isAllowed && <polygon points={hexPoints(x, y, R - 3)} fill="none" stroke="#ffffff" strokeWidth={3.5} pointerEvents="none" />}
            {lastCell === cell.id && (
              <polygon points={hexPoints(x, y, R - 2)} fill="none" stroke="#fff" strokeWidth={3} strokeDasharray="6,4" pointerEvents="none" />
            )}
            {selected === cell.id && <polygon points={hexPoints(x, y, R - 3)} fill="none" stroke="#ff7a00" strokeWidth={6} pointerEvents="none" />}
            {answer === cell.id && (
              <>
                <polygon points={hexPoints(x, y, R - 3)} fill="none" stroke="#ff00ff" strokeWidth={6} pointerEvents="none" />
                <text x={x} y={y + 10} textAnchor="middle" fontSize={30} fill="#ff00ff" stroke="#fff" strokeWidth={3} paintOrder="stroke" pointerEvents="none">
                  ★
                </text>
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** До 5 фишек по кругу вокруг центра клетки. */
function tokenPos(x: number, y: number, i: number) {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
  return { x: x + 19 * Math.cos(a), y: y + 19 * Math.sin(a) };
}

function TokenIcon({ t, x, y }: { t: Token; x: number; y: number }) {
  const fill = PLAYER_COLORS[t.player];
  return t.kind === "disc" ? (
    <circle cx={x} cy={y} r={7.5} fill={fill} stroke="#fff" strokeWidth={2} className="token disc" />
  ) : (
    <rect x={x - 7.5} y={y - 7.5} width={15} height={15} fill={fill} stroke="#000" strokeWidth={2} className="token cube" />
  );
}

export function StructureIcon({ x, y, kind, color, size = 1 }: { x: number; y: number; kind: "monument" | "hut"; color: Color; size?: number }) {
  const s = size;
  const st = { fill: STRUCT_FILL[color], stroke: color === "black" ? "#fff" : "#000", strokeWidth: 2 };
  return kind === "monument" ? (
    <polygon points={`${x},${y - 11 * s} ${x + 10 * s},${y + 9 * s} ${x - 10 * s},${y + 9 * s}`} {...st} />
  ) : (
    <polygon points={`${x - 9 * s},${y + 8 * s} ${x - 9 * s},${y - 2 * s} ${x},${y - 11 * s} ${x + 9 * s},${y - 2 * s} ${x + 9 * s},${y + 8 * s}`} {...st} />
  );
}
