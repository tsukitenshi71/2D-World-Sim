import { useState } from 'react';
import type { ClientState, WorldClient } from '../net/client.ts';
import { api } from './api.ts';
import { Modal } from './common.tsx';
import { NOTIFY_CATEGORIES, loadPrefs, savePrefs, type NotifyPrefs } from './notify.ts';

export function SettingsModal({ client, s, onClose }: { client: WorldClient; s: ClientState; onClose: () => void }) {
  const [prefs, setPrefs] = useState<NotifyPrefs>(loadPrefs);
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem('aiworld.name') ?? '';
    } catch {
      return '';
    }
  });
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  const update = (p: NotifyPrefs) => {
    setPrefs(p);
    savePrefs(p);
  };
  return (
    <Modal title="Settings" onClose={onClose}>
      <section className="form">
        <h3>You</h3>
        <label>Display name
          <div className="row">
            <input value={name} maxLength={32} onChange={(e) => setName(e.target.value)} placeholder="Player" />
            <button className="btn" onClick={() => {
              try {
                localStorage.setItem('aiworld.name', name);
              } catch { /* storage unavailable */ }
              client.send({ type: 'hello', name, view: 'game' });
            }}>Save</button>
          </div>
        </label>
        <h3>Notifications</h3>
        <p className="muted small">Choose which events pop up. Events marked with a phase appear once that part of the simulation is built.</p>
        {NOTIFY_CATEGORIES.map((c) => (
          <label key={c.id} className="check">
            <input type="checkbox" checked={!!prefs.enabled[c.id]} onChange={(e) => update({ ...prefs, enabled: { ...prefs.enabled, [c.id]: e.target.checked } })} />
            {c.label} {c.phase > 1 && <span className="pill dim">phase {c.phase}</span>}
          </label>
        ))}
        <label className="check">
          <input type="checkbox" checked={prefs.browser} disabled={perm === 'unsupported' || perm === 'denied'} onChange={async (e) => {
            let p = perm;
            if (e.target.checked && p === 'default') {
              p = await Notification.requestPermission();
              setPerm(p);
            }
            update({ ...prefs, browser: e.target.checked && p === 'granted' });
          }} />
          Also show system notifications while this tab is in the background
          {perm === 'denied' && <span className="muted small"> (blocked in browser settings)</span>}
        </label>
        <h3>Host</h3>
        {client.offline ? <p className="muted small">Phone demo: this world lives only in this page. Install the full app on a PC for a persistent world that keeps running.</p> : <p className="muted small">
          Host {s.appVersion} · {s.clients.length} connected · latency {s.latencyMs ?? '—'} ms. Closing this browser does not stop the world.
        </p>}
        {s.role === 'admin' && !client.offline && (
          <div className="row">
            <button className="btn" onClick={() => api.save()}>Save now</button>
            <button className="btn danger" onClick={() => {
              if (confirm('Stop the host? The world is saved and time freezes until you run Start AI World again.')) void api.shutdown();
            }}>Stop host</button>
          </div>
        )}
        <h3>Controls</h3>
        <p className="muted small">
          WASD / arrows move · Shift run · left click use tool / place (hold to keep mining) · right click or F use ladders &amp; stations ·
          R eat · E inventory &amp; crafting · 1–0 or mouse wheel pick hotbar slot · Ctrl+wheel or +/− zoom · M world map.
          On phones: joystick to move (push to the edge to run), ⛏ use, ✋ interact, tap the map to aim.
        </p>
      </section>
    </Modal>
  );
}
