import { useEffect, useState } from 'react';
import type { WorldClient } from '../net/client.ts';
import { useClientState } from '../net/hooks.ts';
import { ConnectionOverlay, DateLabel, EventList, HostBadge, Minimap, SpeedControls, Toasts } from './common.tsx';
import { canPin, pinWidget } from './widgetWindow.ts';
import { installTestHook } from './testHook.ts';

/** Compact always-available view: live preview, clock, key numbers, controls. */
export function WidgetScreen({ client }: { client: WorldClient }) {
  const s = useClientState(client);
  const pinned = new URLSearchParams(location.search).has('pinned');
  const [size, setSize] = useState(() => Math.min(window.innerWidth - 16, 360));
  useEffect(() => {
    const on = () => setSize(Math.max(120, Math.min(window.innerWidth - 16, window.innerHeight * 0.55)));
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  useEffect(() => installTestHook(client), [client]);
  const sim = s.sim;
  return (
    <div className="widget">
      <header>
        <b className="ellipsis">{s.meta?.name ?? 'AI World'}</b>
        <HostBadge s={s} />
      </header>
      <Minimap client={client} s={s} size={size} night onJump={() => window.open('/', 'aiworld-main')} />
      <div className="w-stats">
        <div><DateLabel s={s} compact /></div>
        <div className="w-nums">
          <span title="Population (villagers arrive in Phase 3)">👥 {sim?.population ?? 0}</span>
          <span title="Civilizations (Phase 3)">🏛️ {sim?.civilizations ?? 0}</span>
          <span title="Wild animals">🦌 {sim?.fauna ?? 0}</span>
          <span title="Simulation speed">{sim?.paused ? '⏸ paused' : `⏩ ${sim?.speed ?? 1}×`}</span>
        </div>
      </div>
      <SpeedControls client={client} s={s} compact />
      <EventList events={s.events} s={s} limit={6} />
      <footer>
        <button className="btn primary" onClick={() => window.open('/', 'aiworld-main')}>⤢ Full game</button>
        <a className="btn" href="/dashboard" target="aiworld-dashboard">📊</a>
        {!pinned && canPin() && <button className="btn" title="Keep on top of other windows" onClick={() => void pinWidget(client)}>📌 Pin</button>}
      </footer>
      <Toasts client={client} s={s} />
      <ConnectionOverlay s={s} />
    </div>
  );
}
