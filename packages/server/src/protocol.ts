import type { Mode, PlayerView } from "@cryptid/engine";

/** Что ходит по сети между клиентом и сервером. Файл без зависимостей от Node: его импортирует и клиент. */

/** Действие от клиента: без поля player — его подставляет сервер. */
export type ClientAction =
  | { type: "placeStartCube"; cell: number }
  | { type: "ask"; cell: number; target: number }
  | { type: "search"; cell: number; discCell?: number }
  | { type: "placePenaltyCube"; cell: number }
  | { type: "voteHint"; agree: boolean };

export interface SeatInfo {
  name: string;
  connected: boolean;
  /** Отключился: сколько секунд партия ещё его ждёт. */
  secondsLeft: number | null;
}

/** Всё, что получает конкретный клиент. Чужие заметки и логово сюда не попадают (viewFor). */
export interface ClientView {
  amHost: boolean;
  mode: Mode;
  /** Лобби: участники в порядке входа. */
  members: { name: string; connected: boolean; isMe: boolean; isHost: boolean }[];
  /** Партия: игроки в порядке хода (индекс = номер игрока в движке). */
  seats: SeatInfo[] | null;
  mySeat: number | null;
  game: PlayerView | null;
}

