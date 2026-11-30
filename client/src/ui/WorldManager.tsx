import { useEffect, useState } from 'react';
import { dateFromTick, formatDate } from '../../../shared/sim/clock.ts';
import type { ClientState } from '../net/client.ts';
import { api, type SnapshotInfo, type WorldListItem } from './api.ts';
import { Modal } from './common.tsx';

type Tab = 'worlds' | 'new' | 'timeline' | 'import';

export function WorldManager({ s, onClose, initialTab = 'worlds' }: { s: ClientState; onClose: () => void; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isAdmin = s.role === 'god';

  const run = async (label: string, fn: () => Promise<unknown>, close = false) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
      if (close) onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal title="Worlds & timelines" onClose={onClose} wide>
      <nav className="tabs">
        {(['worlds', 'new', 'timeline', 'import'] as Tab[]).map((t) => (
          <button key={t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
            {{ worlds: 'My worlds', new: 'New world', timeline: 'Timeline', import: 'Import' }[t]}
          </button>
        ))}
      </nav>
      {error && <div className="error-box">{error}</div>}
      {busy && <div className="busy-box"><span className="spinner small" /> {busy}…</div>}
      {!isAdmin && <div className="muted small pad">World management is available on the host computer.</div>}
      {tab === 'worlds' && <WorldsTab s={s} run={run} disabled={!!busy || !isAdmin} />}
      {tab === 'new' && <NewWorldTab run={run} disabled={!!busy || !isAdmin} />}
      {tab === 'timeline' && <TimelineTab s={s} run={run} disabled={!!busy || !isAdmin} />}
      {tab === 'import' && <ImportTab run={run} disabled={!!busy || !isAdmin} />}
    </Modal>
  );
}

type Run = (label: string, fn: () => Promise<unknown>, close?: boolean) => Promise<void>;

function WorldsTab({ s, run, disabled }: { s: ClientState; run: Run; disabled: boolean }) {
  const [list, setList] = useState<WorldListItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const refresh = () => api.worlds().then((r) => {
    setList(r.worlds);
    setActiveId(r.activeId);
    setStamp(Date.now());
  });
  useEffect(() => {
    void refresh();
  }, [s.meta?.id, s.meta?.name]);
  return (
    <div className="world-grid">
      {list.map((w) => {
        const active = w.id === activeId;
        return (
          <div key={w.id} className={`world-card ${active ? 'active' : ''}`}>
            <img src={`/api/worlds/${w.id}/thumbnail?v=${stamp}`} alt="" loading="lazy" />
            <div className="wc-body">
              <div className="wc-title">
                {w.name} {active && <span className="pill">Running</span>}
              </div>
              <div className="muted small">
                {formatDate(dateFromTick(w.tick, w.calendar))} · {w.width}×{w.height} · {w.params.shape}
              </div>
              <div className="muted small">
                Seed <code>{w.params.seed}</code> · {w.snapshotCount} checkpoints
                {w.origin === 'branch' && ' · alternate timeline'}
                {w.origin === 'duplicate' && ' · copy'}
              </div>
              <div className="wc-actions">
                {!active && <button className="btn primary" disabled={disabled} onClick={() => run(`Loading ${w.name}`, () => api.loadWorld(w.id), true)}>Play</button>}
                <button className="btn" disabled={disabled} onClick={() => {
                  const name = prompt('Name for the copy', `${w.name} (copy)`);
                  if (name) void run('Duplicating', () => api.duplicate(w.id, name).then(refresh));
                }}>Duplicate</button>
                <button className="btn" disabled={disabled} onClick={() => {
                  const name = prompt('Rename world', w.name);
                  if (name) void run('Renaming', () => api.rename(w.id, name).then(refresh));
                }}>Rename</button>
                <a className="btn" href={`/api/worlds/${w.id}/export`} download>Export</a>
                {!active && <button className="btn danger" disabled={disabled} onClick={() => {
                  if (confirm(`Delete "${w.name}" and all its checkpoints? This cannot be undone. Export it first if unsure.`)) void run('Deleting', () => api.deleteWorld(w.id).then(refresh));
                }}>Delete</button>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

const SIZES = [
  ['tiny', '128 × 128 — quick tests'],
  ['small', '256 × 256'],
  ['medium', '512 × 512 — recommended'],
  ['large', '1024 × 1024'],
  ['huge', '2048 × 2048 — needs a strong PC'],
];

function WorldParamsFields({ v, set }: { v: Record<string, any>; set: (k: string, val: unknown) => void }) {
  return (
    <>
      <label>Name<input value={v.name} maxLength={60} onChange={(e) => set('name', e.target.value)} /></label>
      <label>Seed <span className="muted small">(same seed = same world)</span>
        <div className="row"><input value={v.seed} maxLength={64} placeholder="random" onChange={(e) => set('seed', e.target.value)} />
          <button type="button" className="btn" onClick={() => set('seed', Math.random().toString(36).slice(2, 10))}>🎲</button></div>
      </label>
      <label>Shape
        <select value={v.shape} onChange={(e) => set('shape', e.target.value)}>
          <option value="continents">Continents</option>
          <option value="pangaea">Pangaea (one landmass)</option>
          <option value="archipelago">Archipelago</option>
          <option value="islands">Many islands</option>
        </select>
      </label>
      <label>Water coverage: {Math.round(v.waterRatio * 100)}%<input type="range" min={0.2} max={0.85} step={0.01} value={v.waterRatio} onChange={(e) => set('waterRatio', Number(e.target.value))} /></label>
      <label>Climate: {v.temperatureOffset > 0 ? 'warmer' : v.temperatureOffset < 0 ? 'colder' : 'temperate'}<input type="range" min={-0.3} max={0.3} step={0.02} value={v.temperatureOffset} onChange={(e) => set('temperatureOffset', Number(e.target.value))} /></label>
      <label>Rainfall: {v.rainfallOffset > 0 ? 'wetter' : v.rainfallOffset < 0 ? 'drier' : 'normal'}<input type="range" min={-0.3} max={0.3} step={0.02} value={v.rainfallOffset} onChange={(e) => set('rainfallOffset', Number(e.target.value))} /></label>
      <label>Rivers: {v.riverDensity}×<input type="range" min={0} max={4} step={0.25} value={v.riverDensity} onChange={(e) => set('riverDensity', Number(e.target.value))} /></label>
      <label>Days per season<input type="number" min={1} max={90} value={v.daysPerSeason} onChange={(e) => set('daysPerSeason', Number(e.target.value))} /></label>
    </>
  );
}

const defaults = () => ({ name: 'New World', seed: '', size: 'medium', shape: 'continents', waterRatio: 0.55, temperatureOffset: 0, rainfallOffset: 0, riverDensity: 1, daysPerSeason: 10 });

function NewWorldTab({ run, disabled }: { run: Run; disabled: boolean }) {
  const [v, setV] = useState<Record<string, any>>(defaults);
  const set = (k: string, val: unknown) => setV((o) => ({ ...o, [k]: val }));
  return (
    <form className="form" onSubmit={(e) => {
      e.preventDefault();
      void run(`Generating ${v.name}`, () => api.createWorld(v), true);
    }}>
      <label>Size
        <select value={v.size} onChange={(e) => set('size', e.target.value)}>
          {SIZES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <WorldParamsFields v={v} set={set} />
      <p className="muted small">The current world is saved and keeps its history; you can switch back at any time.</p>
      <button className="btn primary" disabled={disabled}>Create world</button>
    </form>
  );
}

function TimelineTab({ s, run, disabled }: { s: ClientState; run: Run; disabled: boolean }) {
  const [snaps, setSnaps] = useState<SnapshotInfo[]>([]);
  const [label, setLabel] = useState('');
  const worldId = s.meta?.id;
  const refresh = async () => {
    if (worldId) setSnaps((await api.snapshots(worldId)).snapshots);
  };
  useEffect(() => {
    void refresh();
  }, [worldId]);
  if (!s.meta) return null;
  const cal = s.meta.calendar;
  return (
    <div>
      <p className="muted small">
        Checkpoints capture the whole world. <b>Rewind</b> returns this world to that moment (later history is discarded).
        <b> Branch</b> creates an alternate timeline as a new world, leaving this one untouched. Automatic checkpoints are taken every world year.
      </p>
      <form className="row" onSubmit={(e) => {
        e.preventDefault();
        void run('Saving checkpoint', () => api.checkpoint(label || formatDate(dateFromTick(s.meta!.tick, cal))).then(() => {
          setLabel('');
          return refresh();
        }));
      }}>
        <input placeholder="Checkpoint name (optional)" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} />
        <button className="btn primary" disabled={disabled}>Save checkpoint now</button>
      </form>
      <ul className="snap-list">
        {snaps.map((sn) => (
          <li key={sn.id}>
            <div>
              <b>{sn.label}</b> {sn.auto && <span className="pill dim">auto</span>}
              <div className="muted small">{formatDate(dateFromTick(sn.tick, cal))} · saved {new Date(sn.createdAt).toLocaleString()}</div>
            </div>
            <div className="row">
              <button className="btn" disabled={disabled} onClick={() => {
                if (confirm(`Rewind "${s.meta!.name}" to "${sn.label}"? Everything after it in this world is discarded (branch first to keep it).`))
                  void run('Rewinding time', () => api.restore(sn.id), true);
              }}>Rewind</button>
              <button className="btn primary" disabled={disabled} onClick={() => {
                const name = prompt('Name for the alternate timeline', `${s.meta!.name} — alt ${dateFromTick(sn.tick, cal).year}`);
                if (name) void run('Branching timeline', () => api.branch(sn.id, name), true);
              }}>Branch</button>
              <button className="btn ghost" disabled={disabled} title="Delete checkpoint" onClick={() => run('Deleting', () => api.deleteSnapshot(sn.id).then(refresh))}>🗑</button>
            </div>
          </li>
        ))}
        {!snaps.length && <li className="muted small">No checkpoints yet.</li>}
      </ul>
    </div>
  );
}

function ImportTab({ run, disabled }: { run: Run; disabled: boolean }) {
  const [hm, setHm] = useState<{ preview: string; data: Uint8Array; size: number } | null>(null);
  const [v, setV] = useState<Record<string, any>>(() => ({ ...defaults(), name: 'Imported Map', size: 512, waterRatio: 0.5 }));
  const set = (k: string, val: unknown) => setV((o) => ({ ...o, [k]: val }));

  const loadImage = async (file: File, size: number) => {
    const bmp = await createImageBitmap(file);
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0, size, size);
    const px = ctx.getImageData(0, 0, size, size).data;
    const data = new Uint8Array(size * size);
    for (let i = 0; i < data.length; i++) data[i] = Math.round(px[i * 4]! * 0.3 + px[i * 4 + 1]! * 0.59 + px[i * 4 + 2]! * 0.11);
    setHm({ preview: cv.toDataURL(), data, size });
  };
  const [file, setFile] = useState<File | null>(null);

  return (
    <div className="import-grid">
      <section>
        <h3>Import a saved world</h3>
        <p className="muted small">Load a <code>.aiworld</code> file exported from this or another computer. It is added as a new world.</p>
        <input type="file" accept=".aiworld,.json,.gz" disabled={disabled} onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void run(`Importing ${f.name}`, () => api.importSave(f), true);
        }} />
      </section>
      <section>
        <h3>Create a world from a heightmap image</h3>
        <p className="muted small">Any PNG/JPG: bright = high ground, dark = sea. Climate, rivers and biomes are generated on top.</p>
        <input type="file" accept="image/*" disabled={disabled} onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            setFile(f);
            void loadImage(f, v.size);
          }
        }} />
        {hm && (
          <form className="form" onSubmit={(e) => {
            e.preventDefault();
            let bin = '';
            for (let i = 0; i < hm.data.length; i++) bin += String.fromCharCode(hm.data[i]!);
            const { size, ...rest } = v;
            void run('Generating from heightmap', () => api.importHeightmap({ ...rest, width: hm.size, height: hm.size, data: btoa(bin) }), true);
          }}>
            <img className="hm-preview" src={hm.preview} alt="heightmap preview" />
            <label>Resolution
              <select value={v.size} onChange={(e) => {
                const n = Number(e.target.value);
                set('size', n);
                if (file) void loadImage(file, n);
              }}>
                {[256, 512, 1024].map((n) => <option key={n} value={n}>{n} × {n}</option>)}
              </select>
            </label>
            <WorldParamsFields v={v} set={set} />
            <button className="btn primary" disabled={disabled}>Create world from image</button>
          </form>
        )}
      </section>
    </div>
  );
}
