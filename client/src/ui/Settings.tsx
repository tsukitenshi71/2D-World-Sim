import { useState } from 'react';
import type { ClientState, WorldClient } from '../net/client.ts';
import type { WorldView } from '../render/WorldView.ts';
import { api } from './api.ts';
import { Modal } from './common.tsx';
import { NOTIFY_CATEGORIES, loadPrefs, savePrefs, type NotifyPrefs } from './notify.ts';

export function SettingsModal({ client, s, view, onClose }: { client: WorldClient; s: ClientState; view: WorldView | null; onClose: () => void }) {
  const [prefs, setPrefs] = useState<NotifyPrefs>(loadPrefs);
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem('aiworld.name') ?? '';
    } catch {
      return '';
    }
  });
  const [weather, setWeather] = useState(view?.showWeather ?? true);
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
        <h3>Display</h3>
        <label>Art style
          <select id="art-style" defaultValue={view?.artStyle ?? 'realistic'} onChange={(e) => view?.setArtStyle(e.target.value as 'realistic' | 'pixel')}>
            <option value="realistic">Realistic (GPU, default)</option>
            <option value="pixel">Pixel art (retro)</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={weather} onChange={(e) => {
          setWeather(e.target.checked);
          if (view) view.showWeather = e.target.checked;
        }} /> Weather effects</label>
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
        {s.role === 'god' && !client.offline && (
          <div className="row">
            <button className="btn" onClick={() => api.save()}>Save now</button>
            <button className="btn danger" onClick={() => {
              if (confirm('Stop the host? The world is saved and time freezes until you run Start AI World again.')) void api.shutdown();
            }}>Stop host</button>
          </div>
        )}
        <h3>Keyboard</h3>
        <p className="muted small">
          1–8 tools · [ ] brush size · Space pause · Ctrl+Z / Ctrl+Y undo/redo · WASD/arrows pan · +/− zoom · F whole world ·
          right/middle-drag pans while painting · two fingers pan & pinch-zoom on touch screens.
        </p>
      </section>
    </Modal>
  );
}
