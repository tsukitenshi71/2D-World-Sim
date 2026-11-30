import { useEffect, useRef, useState, type ReactNode } from 'react';
import { hexToRgb, overviewPixel } from '../../../shared/render/palette.ts';
import { SPEEDS, dateFromTick, daylight, seasonalSwing, type WorldDate } from '../../../shared/sim/clock.ts';
import type { WorldEvent } from '../../../shared/protocol.ts';
import type { ClientState, WorldClient } from '../net/client.ts';
import type { WorldView } from '../render/WorldView.ts';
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
  const disabled = s.role !== 'god' || s.conn !== 'online';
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
  const cal = s.meta?.calendar ?? { daysPerSeason: 10 };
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

/** Small live map drawn from the client's tile mirror. Click to jump the main view. */
export function Minimap({ client, s, view, size = 180, onJump, night }: {
  client: WorldClient; s: ClientState; view?: WorldView | null; size?: number; onJump?: (x: number, y: number) => void; night?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const base = useRef<ImageData | null>(null);
  const dirty = useRef(true);

  useEffect(() => client.onChunks(() => (dirty.current = true)), [client]);
  useEffect(() => {
    dirty.current = true;
  }, [s.worldVersion]);

  useEffect(() => {
    let raf = 0;
    let lastPaint = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const cv = ref.current;
      const grid = client.grid;
      const reg = client.registry;
      if (!cv || !grid || !reg) return;
      const aspect = grid.width / grid.height;
      const w = aspect >= 1 ? size : Math.round(size * aspect);
      const h = aspect >= 1 ? Math.round(size / aspect) : size;
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
        dirty.current = true;
      }
      const ctx = cv.getContext('2d')!;
      const st = client.state;
      const d = st.meta ? dateFromTick(st.meta.tick, st.meta.calendar) : null;
      if (dirty.current && now - lastPaint > 500) {
        dirty.current = false;
        lastPaint = now;
        const img = ctx.createImageData(w, h);
        const rgb = reg.biomes.map((b) => hexToRgb(b.color));
        const swing = d ? Math.round(seasonalSwing(d.yearProgress) * 6) / 6 : 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const tx = Math.floor((x / w) * grid.width);
          const ty = Math.floor((y / h) * grid.height);
          overviewPixel(grid, reg, rgb, ty * grid.width + tx, img.data, (y * w + x) * 4, { seasonSwing: swing });
        }
        base.current = img;
      }
      if (!base.current) return;
      ctx.putImageData(base.current, 0, 0);
      if (night && d) {
        const light = daylight(d.timeOfDay);
        if (light < 1) {
          ctx.fillStyle = `rgba(20,30,80,${(1 - light) * 0.5})`;
          ctx.fillRect(0, 0, w, h);
        }
      }
      if (view) {
        const vp = view.viewportTiles();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.strokeRect((vp.x / grid.width) * w + 0.5, (vp.y / grid.height) * h + 0.5, (vp.w / grid.width) * w, (vp.h / grid.height) * h);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [client, view, size, night]);

  const jump = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!onJump || !client.grid || (e.type === 'pointermove' && e.buttons !== 1)) return;
    const r = e.currentTarget.getBoundingClientRect();
    onJump(Math.floor(((e.clientX - r.left) / r.width) * client.grid.width), Math.floor(((e.clientY - r.top) / r.height) * client.grid.height));
  };
  return <canvas ref={ref} className="minimap" onPointerDown={jump} onPointerMove={jump} />;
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
  if (s.conn === 'offline') {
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
