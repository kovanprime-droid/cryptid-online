import { useState } from "react";
import type { Room } from "@colyseus/sdk";
import type { Mode } from "@cryptid/engine";
import { Game } from "./Game";
import { createRoom, inviteUrl, loadSeat, newKey, saveSeat, setUrl, useKeepAlive, useRoom } from "./net";

export function App() {
  const params = new URLSearchParams(location.search);
  const [roomId, setRoomId] = useState<string | null>(params.get("room"));
  const [key, setKey] = useState<string | null>(params.get("me"));
  const [name, setName] = useState("");
  const [created, setCreated] = useState<Room | null>(null);

  if (!roomId) {
    return (
      <Home
        onCreate={async (n, mode) => {
          const k = newKey();
          const room = await createRoom(k, n, mode);
          setUrl(room.roomId, k);
          saveSeat(room.roomId, k, n);
          setName(n);
          setCreated(room);
          setKey(k);
          setRoomId(room.roomId);
        }}
      />
    );
  }
  if (!key) {
    return (
      <JoinForm
        saved={loadSeat(roomId)}
        onJoin={(n, savedKey) => {
          const k = savedKey ?? newKey();
          setUrl(roomId, k);
          saveSeat(roomId, k, n);
          setName(n);
          setKey(k);
        }}
      />
    );
  }
  return <RoomScreen roomId={roomId} myKey={key} name={name} initial={created} />;
}

function Home({ onCreate }: { onCreate: (name: string, mode: Mode) => Promise<void> }) {
  const [name, setName] = useState("");
  const [mode, setMode] = useState<Mode>("standard");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="center-card">
      <h1>Криптид онлайн</h1>
      <label>
        Ваше имя
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder="например, Саша" data-testid="name" />
      </label>
      <ModePicker mode={mode} onChange={setMode} />
      <button
        disabled={busy}
        data-testid="create"
        onClick={async () => {
          setBusy(true);
          setErr(null);
          try {
            await onCreate(name, mode);
          } catch (e) {
            setErr("Не удалось создать комнату: " + (e instanceof Error ? e.message : String(e)));
            setBusy(false);
          }
        }}
      >
        Создать комнату
      </button>
      {err && <p className="error">{err}</p>}
    </div>
  );
}

function ModePicker({ mode, onChange, disabled }: { mode: Mode; onChange: (m: Mode) => void; disabled?: boolean }) {
  return (
    <fieldset className="mode" disabled={disabled}>
      <legend>Режим</legend>
      <label>
        <input type="radio" checked={mode === "standard"} onChange={() => onChange("standard")} /> Стандартный
      </label>
      <label>
        <input type="radio" checked={mode === "advanced"} onChange={() => onChange("advanced")} data-testid="mode-advanced" /> Продвинутый
        (отрицательные заметки, чёрные строения)
      </label>
    </fieldset>
  );
}

function JoinForm({ saved, onJoin }: { saved: { key: string; name: string } | null; onJoin: (name: string, savedKey?: string) => void }) {
  const [name, setName] = useState("");
  return (
    <div className="center-card">
      <h1>Криптид онлайн</h1>
      {saved && (
        <>
          <p>На этом устройстве вы уже входили в эту комнату{saved.name ? ` как «${saved.name}»` : ""}.</p>
          <button onClick={() => onJoin(saved.name, saved.key)} data-testid="resume">
            Вернуться в игру
          </button>
          <p className="hint">Или войдите ещё одним игроком (например, чтобы играть за нескольких в разных вкладках):</p>
        </>
      )}
      {!saved && <p>Вас пригласили в комнату.</p>}
      <label>
        Ваше имя
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} data-testid="name" />
      </label>
      <button onClick={() => onJoin(name)} data-testid="join">
        Войти
      </button>
      <p className="hint">Если партия уже идёт и вы из неё выпали, введите тот же ник — вернётесь на своё место.</p>
    </div>
  );
}

function RoomScreen({ roomId, myKey, name, initial }: { roomId: string; myKey: string; name: string; initial: Room | null }) {
  const { view, status, error, clearError, send } = useRoom(roomId, myKey, name, initial);
  useKeepAlive();

  let banner: string | null = null;
  if (status === "reconnecting") banner = "Связь потеряна, переподключаемся…";
  if (status === "replaced") banner = "Эта игра открыта в другой вкладке. Эта вкладка больше не активна.";

  if (status === "failed") {
    return (
      <div className="center-card">
        <h1>Криптид онлайн</h1>
        <p className="error">{error}</p>
        <a href={location.pathname}>На главную</a>
      </div>
    );
  }
  if (!view) return <div className="center-card">Подключаемся…</div>;

  return (
    <div className="room">
      {banner && <div className="banner">{banner}</div>}
      {error && (
        <div className="toast" onClick={clearError}>
          {error} <span className="close">×</span>
        </div>
      )}
      {view.game ? <Game roomId={roomId} view={view} send={(a) => send("action", a)} /> : <Lobby roomId={roomId} view={view} send={send} />}
    </div>
  );
}

function Lobby({ roomId, view, send }: { roomId: string; view: NonNullable<ReturnType<typeof useRoom>["view"]>; send: (t: string, p?: unknown) => void }) {
  const link = inviteUrl(roomId);
  const [copied, setCopied] = useState(false);
  const n = view.members.length;
  return (
    <div className="center-card lobby">
      <h1>Комната</h1>
      <p>Ссылка для приглашения (каждый игрок открывает её у себя или в новой вкладке):</p>
      <div className="invite">
        <input readOnly value={link} data-testid="invite" onFocus={(e) => e.target.select()} />
        <button
          onClick={() => {
            navigator.clipboard?.writeText(link).then(() => setCopied(true));
          }}
        >
          {copied ? "Скопировано" : "Копировать"}
        </button>
        <a href={link} target="_blank" rel="noopener" className="button">
          Открыть в новой вкладке
        </a>
      </div>
      <h3>Игроки ({n} из 3–5)</h3>
      <ul className="members" data-testid="members">
        {view.members.map((m, i) => (
          <li key={i}>
            {m.name}
            {m.isMe ? " (вы)" : ""}
            {m.isHost ? " — создатель" : ""}
          </li>
        ))}
      </ul>
      <ModePicker mode={view.mode} onChange={(m) => send("setMode", m)} disabled={!view.amHost} />
      {view.amHost ? (
        <button disabled={n < 3 || n > 5} onClick={() => send("start")} data-testid="start">
          {n < 3 ? `Ждём игроков (нужно ещё ${3 - n})` : "Начать игру"}
        </button>
      ) : (
        <p>Игру запустит создатель комнаты.</p>
      )}
      <p className="hint">Порядок ходов и раздача выбираются случайно при старте.</p>
    </div>
  );
}
