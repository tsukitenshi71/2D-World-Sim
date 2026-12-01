import { PROJECTS, PROJECT_KINDS, projectCost, type ProjectKind, type RealmView } from '../../../shared/sim/realm.ts';
import type { WorldClient } from '../net/client.ts';

type F = RealmView['factions'][number];

const PERSONALITY: Record<string, string> = {
  militaristic: 'Warlike: trains warriors early and often',
  expansionist: 'Expanding: grows its population fast',
  industrious: 'Builders: research and strong camps',
  cunning: 'Cunning: walls, towers and ambushes',
};

/** Days → "3 years 41 days" */
export function formatDays(d: number, daysPerYear: number): string {
  const y = Math.floor(d / daysPerYear);
  const r = d % daysPerYear;
  return y ? `${y} year${y === 1 ? '' : 's'}${r ? ` ${r} day${r === 1 ? '' : 's'}` : ''}` : `${r} day${r === 1 ? '' : 's'}`;
}

function asFaction(f: F) {
  return { ...f, res: f.res ?? { food: 0, wood: 0, stone: 0, materials: 0 }, morale: 1, growth: 0, personality: f.personality, kind: f.kind } as never;
}

/** The alliance (players' kingdom), the four rivals, the war countdown and the realm's history. */
export function KingdomPanel({ client, realm, nearHearth, onClose }: { client: WorldClient; realm: RealmView; nearHearth: boolean; onClose: () => void }) {
  const dpy = (client.state.meta?.calendar.daysPerSeason ?? 91) * 4;
  const a = realm.factions[0]!;
  const rivals = realm.factions.slice(1);
  const enemy = rivals.filter((f) => f.alive).reduce((s, f) => s + f.strength, 0);
  const ours = a.defense;
  const maxStr = Math.max(1, ours, ...rivals.map((f) => f.defense));
  const res = a.res!;
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide kingdom" role="dialog" aria-label="Kingdom">
        <header>
          <h2>{realm.eraName} <span className="pill dim">cycle {realm.cycle}</span></h2>
          <button className="btn icon ghost" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="modal-body">
          <div className={`war-banner ${realm.phase}`}>
            {realm.phase === 'growth' && <>
              <b>War in {formatDays(realm.daysToWar, dpy)}</b>
              <span>Every 7 years the four rival tribes attack together. Wipe them all out and the world rises into the next era; fall, and it is destroyed and starts over.</span>
            </>}
            {realm.phase === 'war' && <>
              <b>The war is on: day {realm.day - (realm.warStartDay ?? realm.day) + 1}</b>
              <span>Rival war beasts are marching on the Alliance Hearth. Kill them to weaken their tribes, and keep training warriors.</span>
            </>}
            {realm.phase === 'maintenance' && <>
              <b>{realm.outcome === 'advance' ? 'Victory!' : 'The alliance has fallen.'}</b>
              <span>Era-change maintenance: the next world ({realm.nextEraName}) opens {realm.maintenanceUntil ? new Date(realm.maintenanceUntil).toLocaleString() : 'soon'}.</span>
            </>}
          </div>

          <div className="kingdom-grid">
            <section>
              <h3><i className="swatch" style={{ background: a.color }} /> {a.name}</h3>
              <div className="kstats">
                <span><b>{a.pop}</b>/{a.cap} people</span>
                <span><b>{a.soldiers}</b> warriors</span>
                <span>tech <b>{a.tech}</b></span>
                <span>defense <b>{a.defense}</b></span>
              </div>
              <div className="kres">
                <span>🍖 {res.food}</span><span>🪵 {res.wood}</span><span>🪨 {res.stone}</span><span>🦴 {res.materials}</span>
              </div>
              <p className="muted small">{nearHearth ? 'Give orders and resources here at the Alliance Hearth.' : 'Go to the Alliance Hearth (near the world spawn) to give resources and orders.'}</p>
              <ul className="projects">
                {PROJECT_KINDS.map((k: ProjectKind) => {
                  const cost = projectCost(asFaction(a), k);
                  const count = k === 'train' ? a.soldiers : k === 'research' ? a.tech : a.buildings[k as keyof F['buildings']];
                  const afford = Object.entries(cost).every(([key, v]) => (res[key as keyof typeof res] ?? 0) >= (v ?? 0));
                  return (
                    <li key={k}>
                      <div>
                        <b>{PROJECTS[k].label}</b> <span className="muted small">({count})</span>
                        <div className="muted small">{PROJECTS[k].description} · {Object.entries(cost).map(([key, v]) => `${v} ${key}`).join(', ')}</div>
                      </div>
                      <button className="btn small primary" disabled={!nearHearth || !afford || realm.phase === 'maintenance'} onClick={() => client.act({ type: 'project', kind: k })}>Order</button>
                    </li>
                  );
                })}
              </ul>
            </section>
            <section>
              <h3>Rival tribes</h3>
              <div className="balance">
                <span>Alliance defense <b>{ours}</b></span>
                <span>Rivals' attack <b>{enemy}</b></span>
              </div>
              <ul className="rivals">
                {rivals.map((f) => (
                  <li key={f.id} className={f.alive ? '' : 'dead'}>
                    <div className="rv-head"><i className="swatch" style={{ background: f.color }} /> <b>{f.name}</b> {!f.alive && <span className="pill">wiped out</span>}</div>
                    <div className="muted small">{PERSONALITY[f.personality ?? ''] ?? ''} · now {f.lastAction}</div>
                    <div className="kstats small"><span>{f.pop} people</span><span>{f.soldiers} warriors</span><span>tech {f.tech}</span></div>
                    <div className="sbar"><i style={{ width: `${(f.defense / maxStr) * 100}%`, background: f.color }} /></div>
                  </li>
                ))}
              </ul>
              <h3>Chronicle</h3>
              <ul className="chronicle">
                {realm.history.slice(0, 12).map((h, k) => <li key={k} className={h.level}><span className="muted small">day {h.day}</span> {h.text}</li>)}
                {!realm.history.length && <li className="muted small">Nothing has happened yet.</li>}
              </ul>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
