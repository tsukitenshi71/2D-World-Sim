import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_DAYS_PER_SEASON, SPEEDS, dateFromTick, daylight, type WorldDate } from '../../../shared/sim/clock.ts';
import type { WorldEvent } from '../../../shared/protocol.ts';
import type { ClientState, WorldClient } from '../net/client.ts';
import { mapPalette, mapPixel } from '../../../shared/game/map.ts';
import { browserNotify, categoryOf, loadPrefs, shouldNotify } from './notify.ts';

export function useInterval(fn: () => void, ms: number, deps: unknown[] = []): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const id = setInterval(() => ref.current(), ms);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, ...deps]);
}

export function worldDate(s: ClientState): WorldDate | null {
  if (!s.meta) return null;
  return dateFromTick(s.meta.tick, s.meta.calendar);
}

const SEASON_ICON = ['🌱', '☀️', '🍂', '❄️'];
export function DateLabel({ s, compact }: { s: ClientState; compact?: boolean }) {
  const d = worldDate(s);
  if (!d) return <span className="muted">—</span>;
  const hour = Math.floor(d.timeOfDay * 24);
  return (
    <span className="date-label" title={`Tick ${d.tick}`}>
      <b>Year {d.year}</b> {SEASON_ICON[d.seasonIndex]} {compact ? d.season : `${d.season}, day ${d.dayOfSeason}`}
      {!compact && <span className="muted"> · {String(hour).padStart(2, '0')}:00 {daylight(d.timeOfDay) < 0.2 ? '🌙' : ''}</span>}
    </span>
  );
}

export function SpeedControls({ client, s, compact }: { client: WorldClient; s: ClientState; compact?: boolean }) {
  const sim = s.sim;
  const disabled = s.role !== 'admin' || (s.conn !== 'online' && !client.offline);
  const speeds = compact ? [1, 5, 25, 100] : SPEEDS;
  return (
    <div className="speed">
      <button
        className={`btn icon ${sim?.paused ? 'accent' : ''}`}
        disabled={disabled}
        title={sim?.paused ? 'Resume (Space)' : 'Pause (Space)'}
        onClick={() => client.send({ type: 'setPaused', paused: !sim?.paused })}
      >
        {sim?.paused ? '▶' : '⏸'}
      </button>
      {speeds.map((sp) => (
        <button
          key={sp}
          className={`btn chip ${sim?.speed === sp ? 'on' : ''}`}
          disabled={disabled}
          onClick={() => {
            client.send({ type: 'setSpeed', speed: sp });
            if (sim?.paused) client.send({ type: 'setPaused', paused: false });
          }}
        >
          {sp}×
        </button>
      ))}
      {sim?.lagging && <span className="warn-dot" title="The host cannot keep up with this speed; time runs as fast as it can.">⚠</span>}
    </div>
  );
}

export function HostBadge({ s }: { s: ClientState }) {
  const label = s.conn === 'online' ? 'Host online' : s.conn === 'connecting' ? 'Connecting…' : 'Host offline';
  return (
    <span className={`badge conn-${s.conn}`} title={s.latencyMs != null ? `Latency ${s.latencyMs} ms · ${s.clients.length} connected` : label}>
      <i /> {label}
      {s.conn === 'online' && s.clients.length > 1 && <span className="muted"> · {s.clients.length} viewers</span>}
    </span>
  );
}

const SEV_ICON: Record<string, string> = { info: '•', important: '★', critical: '⚠' };
export function EventList({ events, limit = 50, s }: { events: WorldEvent[]; limit?: number; s: ClientState }) {
  const cal = s.meta?.calendar ?? { daysPerSeason: DEFAULT_DAYS_PER_SEASON };
  if (!events.length) return <div className="muted small pad">No history yet.</div>;
  return (
    <ul className="events">
      {events.slice(0, limit).map((e) => {
        const d = dateFromTick(e.tick, cal);
        return (
          <li key={e.id} className={`sev-${e.severity}`}>
            <span className="ev-icon">{SEV_ICON[e.severity]}</span>
            <span className="ev-date">Y{d.year} {d.season.slice(0, 3)}</span>
            <span className="ev-msg">{e.message}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Live map of one level with player markers. Uses the host's map image, or the local world when offline. */
export function Minimap({ client, s, z = 0, size = 180, onJump, follow }: {
  client: WorldClient; s: ClientState; z?: number; size?: number; onJump?: (x: number, y: number) => void; follow?: { x: number; y: number } | null;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const img = useRef<HTMLImageElement | HTMLCanvasElement | null>(null);
  const loadedFor = useRef('');
  useEffect(() => {
    let raf = 0;
    let lastLoad = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const cv = ref.current;
      const meta = client.state.meta;
      if (!cv || !meta) return;
      const key = `${meta.id}:${z}`;
      if (key !== loadedFor.current || now - lastLoad > 10000) {
        loadedFor.current = key;
        lastLoad = now;
        if (client.offline && client.world && client.registry) {
          const w = client.world;
          const c = document.createElement('canvas');
          c.width = w.width;
          c.height = w.height;
          const ctx = c.getContext('2d')!;
          const data = ctx.createImageData(w.width, w.height);
          const pal = mapPalette(client.registry);
          const off = z * w.levelSize;
          for (let i = 0; i < w.levelSize; i++) mapPixel(w, pal, off + i, data.data, i * 4);
          ctx.putImageData(data, 0, 0);
          img.current = c;
        } else {
          const im = new Image();
          im.onload = () => (img.current = im);
          im.src = `/api/map?z=${z}&t=${Math.floor(Date.now() / 10000)}`;
        }
      }
      const w = size;
      const h = Math.round(size * (meta.height / meta.width));
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
      }
      const ctx = cv.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = '#0b0f14';
      ctx.fillRect(0, 0, w, h);
      if (img.current) ctx.drawImage(img.current, 0, 0, w, h);
      for (const p of client.players.list) {
        if (p.z !== z || p.mode === 'observer') continue;
        const me = p.id === client.state.myId;
        ctx.fillStyle = me ? '#ffe066' : '#ffffff';
        ctx.strokeStyle = '#000';
        ctx.beginPath();
        ctx.arc((p.x / meta.width) * w, (p.y / meta.height) * h, me ? 3.5 : 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      if (follow) {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.strokeRect((follow.x / meta.width) * w - 6, (follow.y / meta.height) * h - 4, 12, 8);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [client, z, size, follow]);
  void s;
  const jump = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const meta = client.state.meta;
    if (!onJump || !meta) return;
    const r = e.currentTarget.getBoundingClientRect();
    onJump(((e.clientX - r.left) / r.width) * meta.width, ((e.clientY - r.top) / r.height) * meta.height);
  };
  return <canvas ref={ref} className="minimap" onPointerDown={jump} />;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="btn icon ghost" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

interface Toast {
  id: number;
  text: string;
  level: string;
}
/** In-app notifications for events the player opted into, plus host notices. */
export function Toasts({ client, s }: { client: WorldClient; s: ClientState }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const push = (text: string, level: string) => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-3), { id, text, level }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), level === 'error' ? 7000 : 5000);
  };
  useEffect(
    () =>
      client.onEvent((e) => {
        const prefs = loadPrefs();
        if (!shouldNotify(e, prefs)) return;
        push(e.message, e.severity);
        browserNotify(categoryOf(e.type)?.label ?? 'AI World', e.message, prefs);
      }),
    [client],
  );
  const lastNotice = useRef(0);
  useEffect(() => {
    if (s.lastNotice && s.lastNotice.at !== lastNotice.current) {
      lastNotice.current = s.lastNotice.at;
      push(s.lastNotice.message, s.lastNotice.level);
    }
  }, [s.lastNotice]);
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(s.clients.map((c) => c.id));
    if (known.current) {
      const prefs = loadPrefs();
      for (const c of s.clients) {
        if (!known.current.has(c.id) && c.id !== s.clientId && c.view === 'game' && prefs.enabled.player_joined) {
          push(`${c.name} joined the world.`, 'info');
          browserNotify('New player joined', `${c.name} joined the world.`, prefs);
        }
      }
    }
    known.current = ids;
  }, [s.clients, s.clientId]);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast lvl-${t.level}`}>{t.text}</div>
      ))}
    </div>
  );
}

export function ConnectionOverlay({ s }: { s: ClientState }) {
  if (s.conn === 'offline' && !s.meta) {
    return (
      <div className="overlay">
        <div className="overlay-card">
          <h2>Host offline</h2>
          <p>The simulation host is not reachable. Start it with <b>Start AI World</b> on the host computer.</p>
          <p className="muted small">Retrying automatically… your world is safe: it was autosaved and resumes where it stopped.</p>
        </div>
      </div>
    );
  }
  if (s.loading || !s.meta || s.worldVersion === 0) {
    return (
      <div className="overlay">
        <div className="overlay-card">
          <div className="spinner" />
          <p>{s.loading ?? 'Connecting to the world host…'}</p>
        </div>
      </div>
    );
  }
  return null;
}
