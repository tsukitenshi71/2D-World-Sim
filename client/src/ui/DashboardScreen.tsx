import { useEffect, useState } from 'react';
import type { WorldEvent } from '../../../shared/protocol.ts';
import { dateFromTick, formatDate } from '../../../shared/sim/clock.ts';
import type { WorldClient } from '../net/client.ts';
import { useClientState } from '../net/hooks.ts';
import { api, type HostStatus } from './api.ts';
import { ConnectionOverlay, DateLabel, HostBadge, Minimap, SpeedControls, useInterval } from './common.tsx';
import { installTestHook } from './testHook.ts';

type Perf = Awaited<ReturnType<typeof api.perf>>['samples'];
type Biomes = Awaited<ReturnType<typeof api.biomeStats>>;

function LineChart({ data, label, unit, color, digits = 1 }: { data: number[]; label: string; unit: string; color: string; digits?: number }) {
  const w = 320;
  const h = 90;
  const max = Math.max(1e-6, ...data) * 1.15;
  const pts = data.map((v, i) => `${(i / Math.max(1, data.length - 1)) * w},${h - (v / max) * h}`).join(' ');
  const last = data.at(-1) ?? 0;
  return (
    <figure className="chart">
      <figcaption>
        <span>{label}</span>
        <b style={{ color }}>{last.toFixed(digits)} {unit}</b>
      </figcaption>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={`${label} over the last ${data.length} seconds`}>
        <line x1="0" y1={h - 0.5} x2={w} y2={h - 0.5} className="axis" />
        {data.length > 1 && <polyline points={pts} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="chart-foot muted small"><span>{data.length}s ago</span><span>peak {Math.max(0, ...data).toFixed(digits)} {unit}</span><span>now</span></div>
    </figure>
  );
}

function Bars({ rows }: { rows: { label: string; value: number; color: string }[] }) {
  const total = rows.reduce((a, r) => a + r.value, 0) || 1;
  return (
    <ul className="bars">
      {rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value).map((r) => (
        <li key={r.label}>
          <span className="bar-label">{r.label}</span>
          <span className="bar-track"><span className="bar-fill" style={{ width: `${(r.value / total) * 100}%`, background: r.color }} /></span>
          <span className="bar-val">{((r.value / total) * 100).toFixed(1)}%</span>
        </li>
      ))}
    </ul>
  );
}

export function DashboardScreen({ client }: { client: WorldClient }) {
  const s = useClientState(client);
  const [status, setStatus] = useState<HostStatus | null>(null);
  const [perf, setPerf] = useState<Perf>([]);
  const [biomes, setBiomes] = useState<Biomes | null>(null);
  const [fauna, setFauna] = useState<Awaited<ReturnType<typeof api.fauna>> | null>(null);
  useInterval(() => api.fauna().then(setFauna).catch(() => {}), 3000);
  const [q, setQ] = useState('');
  const [sev, setSev] = useState('');
  const [history, setHistory] = useState<WorldEvent[]>([]);

  useEffect(() => installTestHook(client), [client]);
  const poll = () => {
    api.status().then(setStatus).catch(() => setStatus(null));
    api.perf(180).then((r) => setPerf(r.samples)).catch(() => {});
  };
  useEffect(poll, []);
  useInterval(poll, 2000);
  useEffect(() => {
    if (s.meta) api.biomeStats().then(setBiomes).catch(() => {});
  }, [s.meta?.id, s.worldVersion]);
  useInterval(() => s.meta && api.biomeStats().then(setBiomes).catch(() => {}), 15000, [s.meta?.id]);
  useEffect(() => {
    const t = setTimeout(() => api.events({ q, severity: sev, limit: 200 }).then((r) => setHistory(r.events)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q, sev, s.events.length, s.meta?.id]);

  const cal = s.meta?.calendar ?? { daysPerSeason: 10 };
  const land = biomes ? biomes.biomes.filter((b) => b.kind === 'land').reduce((a, b) => a + b.tiles, 0) / biomes.total : 0;

  return (
    <div className="dashboard">
      <header className="dash-head">
        <div>
          <h1>🌍 {s.meta?.name ?? 'AI World'} <span className="muted">dashboard</span></h1>
          <DateLabel s={s} />
        </div>
        <SpeedControls client={client} s={s} />
        <div className="row">
          <HostBadge s={s} />
          <a className="btn primary" href="/" target="aiworld-main">Open game</a>
        </div>
      </header>

      <div className="dash-grid">
        <section className="card">
          <h2>Host</h2>
          {status ? (
            <dl className="kv">
              <dt>Status</dt><dd>{status.busy ?? (status.sim?.paused ? 'Paused' : 'Running')}{status.sim?.lagging ? ' · cannot keep up' : ''}</dd>
              <dt>Uptime</dt><dd>{Math.floor(status.uptimeSec / 3600)}h {Math.floor((status.uptimeSec % 3600) / 60)}m</dd>
              <dt>Ticks / second</dt><dd>{status.sim?.tps ?? 0} (target {(status.sim?.speed ?? 0) * 10})</dd>
              <dt>Memory</dt><dd>{status.memory.rssMb} MB ({status.memory.heapMb} MB heap)</dd>
              <dt>Database</dt><dd>{status.dbMb} MB</dd>
              <dt>Last save</dt><dd>{status.lastSaveAt ? `${new Date(status.lastSaveAt).toLocaleTimeString()} (${status.lastSaveMs} ms)` : 'not yet this session'}</dd>
              <dt>Connected</dt><dd>{status.clients.map((c) => `${c.name} (${c.view})`).join(', ') || '—'}</dd>
              <dt>Runtime</dt><dd>Node {status.node} on {status.platform}</dd>
              {status.dataDir && <><dt>Data folder</dt><dd className="small"><code>{status.dataDir}</code></dd></>}
            </dl>
          ) : <p className="muted">Host unreachable.</p>}
        </section>

        <section className="card">
          <h2>Simulation performance</h2>
          <LineChart data={perf.map((p) => p.tickMs)} label="Time per tick" unit="ms" color="#5aa9e6" digits={3} />
          <LineChart data={perf.map((p) => p.tps)} label="Ticks per second" unit="tps" color="#7bc96f" />
          <LineChart data={perf.map((p) => p.rssMb)} label="Host memory" unit="MB" color="#e6a85a" digits={0} />
        </section>

        <section className="card">
          <h2>World</h2>
          {s.meta && (
            <dl className="kv">
              <dt>Size</dt><dd>{s.meta.width} × {s.meta.height} ({(s.meta.width * s.meta.height).toLocaleString()} tiles)</dd>
              <dt>Seed</dt><dd><code>{s.meta.params.seed}</code> · {s.meta.params.shape}</dd>
              <dt>Land</dt><dd>{(land * 100).toFixed(1)}%</dd>
              <dt>Founded</dt><dd>{new Date(s.meta.createdAt).toLocaleString()}</dd>
              {s.meta.parentWorldId && <><dt>Timeline</dt><dd>{s.meta.origin === 'branch' ? 'alternate timeline' : s.meta.origin} of {s.meta.parentWorldId}</dd></>}
            </dl>
          )}
          <Minimap client={client} s={s} size={300} />
        </section>

        <section className="card">
          <h2>Biomes</h2>
          {biomes && <Bars rows={biomes.biomes.map((b) => ({ label: b.name, value: b.tiles, color: b.color }))} />}
        </section>

        <section className="card">
          <h2>Underground resources</h2>
          {biomes && <Bars rows={biomes.resources.map((r) => ({ label: r.name, value: r.tiles, color: r.color }))} />}
          <p className="muted small">Share of all resource-bearing tiles.</p>
        </section>

        <section className="card">
          <h2>Wildlife</h2>
          {fauna ? (
            <>
              <p><b>{fauna.total}</b> animals in {fauna.species.filter((x) => x.count > 0).length} living species</p>
              <ul className="bars">
                {fauna.species.map((x) => (
                  <li key={x.id}>
                    <span className="bar-label">{x.name}</span>
                    <span className="bar-track"><span className="bar-fill" style={{ width: `${Math.min(100, (x.count / Math.max(1, ...fauna.species.map((y) => y.count))) * 100)}%`, background: x.diet === 'carnivore' ? '#e66a5a' : x.diet === 'omnivore' ? '#e6a85a' : '#7bc96f' }} /></span>
                    <span className="bar-val">{x.count}</span>
                  </li>
                ))}
              </ul>
              <p className="muted small">Green herbivores · orange omnivores · red carnivores.</p>
            </>
          ) : <p className="muted">Loading…</p>}
        </section>

        <section className="card">
          <h2>Civilizations</h2>
          <div className="empty-state">
            <p><b>{s.sim?.civilizations ?? 0}</b> civilizations · <b>{s.sim?.population ?? 0}</b> people</p>
            <p className="muted small">Villagers, settlements, economies and diplomacy arrive in Phase 3. Their statistics, relationships and resource production will appear here.</p>
          </div>
        </section>

        <section className="card">
          <h2>AI decisions</h2>
          <div className="empty-state">
            <p>Mode: <b>Local only</b> · external AI providers disabled</p>
            <p>0 decisions · 0 ms inference · $0.00 external cost</p>
            <p className="muted small">Local model integration (Ollama / llama.cpp), the AI scheduler and per-civilization personalities arrive in Phase 4.</p>
          </div>
        </section>

        <section className="card span2">
          <h2>History</h2>
          <div className="row">
            <input placeholder="Search history…" value={q} onChange={(e) => setQ(e.target.value)} />
            <select value={sev} onChange={(e) => setSev(e.target.value)}>
              <option value="">All events</option>
              <option value="important">Important+</option>
              <option value="critical">Critical</option>
            </select>
          </div>
          <table className="table">
            <thead><tr><th>When</th><th>Event</th><th>Type</th></tr></thead>
            <tbody>
              {history.map((e) => (
                <tr key={e.id} className={`sev-${e.severity}`}>
                  <td className="nowrap">{formatDate(dateFromTick(e.tick, cal))}</td>
                  <td>{e.message}</td>
                  <td><code className="small">{e.type}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      <ConnectionOverlay s={s} />
    </div>
  );
}
