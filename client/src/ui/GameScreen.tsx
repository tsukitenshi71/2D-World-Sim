import { useCallback, useEffect, useRef, useState } from 'react';
import type { WorldClient } from '../net/client.ts';
import { storage } from '../net/client.ts';
import { useClientState } from '../net/hooks.ts';
import { GameView } from '../render/GameView.ts';
import { HOTBAR_SIZE, type Appearance } from '../../../shared/game/player.ts';
import { ConnectionOverlay, DateLabel, EventList, HostBadge, Minimap, SpeedControls, Toasts } from './common.tsx';
import { WorldManager } from './WorldManager.tsx';
import { SettingsModal } from './Settings.tsx';
import { CharacterCreator, loadAppearance } from './CharacterCreator.tsx';
import { InventoryPanel } from './InventoryPanel.tsx';
import { TouchControls } from './TouchControls.tsx';
import { openWidgetWindow, pinWidget, canPin } from './widgetWindow.ts';
import { installTestHook } from './testHook.ts';
import { renderMap } from '../../../shared/game/map.ts';
import { KingdomPanel, formatDays } from './KingdomPanel.tsx';
import { SkillsPanel } from './SkillsPanel.tsx';

export function GameScreen({ client, onNewWorld }: { client: WorldClient; onNewWorld?: () => void }) {
  const s = useClientState(client);
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<GameView | null>(null);
  const [panel, setPanel] = useState<'none' | 'worlds' | 'settings' | 'timeline' | 'inventory' | 'kingdom' | 'skills'>('none');
  const [station, setStation] = useState<string | null>(null);
  const [creating, setCreating] = useState(() => !storage()?.getItem('aiworld.appearance'));
  const [showEvents, setShowEvents] = useState(() => !matchMedia('(max-width: 720px)').matches);
  const [, force] = useState(0);
  const touch = matchMedia('(pointer: coarse)').matches;

  useEffect(() => {
    const v = new GameView(host.current!, client);
    if (client.offline) {
      v.mapRenderer = (z) => {
        const w = client.world!;
        const c = document.createElement('canvas');
        c.width = w.width;
        c.height = w.height;
        const ctx = c.getContext('2d')!;
        const img = ctx.createImageData(w.width, w.height);
        img.data.set(renderMap(w, client.registry!, z));
        ctx.putImageData(img, 0, 0);
        return c;
      };
    }
    let alive = true;
    void v.init().then(() => alive && setView(v));
    v.onInteractStation = (st) => {
      setStation(st);
      setPanel('inventory');
    };
    const unhook = installTestHook(client, v);
    const tick = setInterval(() => force((n) => n + 1), 500);
    return () => {
      alive = false;
      clearInterval(tick);
      unhook();
      v.dispose();
    };
  }, [client]);

  // join as a character once the world is known
  const joined = useRef('');
  useEffect(() => {
    if (!s.meta || creating) return;
    if (joined.current === `${s.meta.id}:${s.worldVersion}`) return;
    joined.current = `${s.meta.id}:${s.worldVersion}`;
    const a = loadAppearance();
    client.join(storage()?.getItem('aiworld.name') || 'Wanderer', a ?? undefined);
  }, [s.meta, s.worldVersion, creating, client]);

  const select = useCallback((slot: number) => client.act({ type: 'select', slot }), [client]);

  // keyboard
  useEffect(() => {
    if (!view) return;
    view.onWheelSlot = (dir) => {
      const cur = client.state.me?.selected ?? 0;
      select((cur + dir + HOTBAR_SIZE) % HOTBAR_SIZE);
    };
    const set = (e: KeyboardEvent, down: boolean) => {
      if ((e.target as HTMLElement)?.closest('input, select, textarea')) return;
      const k = e.key.toLowerCase();
      const c = view.controls;
      if (k === 'w' || k === 'arrowup') c.up = down;
      else if (k === 's' || k === 'arrowdown') c.down = down;
      else if (k === 'a' || k === 'arrowleft') c.left = down;
      else if (k === 'd' || k === 'arrowright') c.right = down;
      else if (k === 'shift') c.run = down;
      else if (!down) return;
      else if (k === 'e' || k === 'i' || k === 'tab') {
        e.preventDefault();
        setStation(null);
        setPanel((p) => (p === 'inventory' ? 'none' : 'inventory'));
      } else if (k === 'escape') setPanel('none');
      else if (k === 'f') view.interactAt(null);
      else if (k === 'k') setPanel((p) => (p === 'kingdom' ? 'none' : 'kingdom'));
      else if (k === 'l') setPanel((p) => (p === 'skills' ? 'none' : 'skills'));
      else if (k === 'r') client.act({ type: 'eat' });
      else if (k === 'm') view.cam.zoom = view.cam.zoom > 0.5 ? 0.18 : 2;
      else if (k === '+' || k === '=') view.zoomBy(1.25);
      else if (k === '-') view.zoomBy(0.8);
      else if (/^[0-9]$/.test(k)) select(k === '0' ? 9 : Number(k) - 1);
    };
    const dn = (e: KeyboardEvent) => set(e, true);
    const upk = (e: KeyboardEvent) => set(e, false);
    window.addEventListener('keydown', dn);
    window.addEventListener('keyup', upk);
    return () => {
      window.removeEventListener('keydown', dn);
      window.removeEventListener('keyup', upk);
    };
  }, [view, client, select]);

  const me = s.me;
  const myView = s.myId ? client.players.list.find((p) => p.id === s.myId) : undefined;
  const observer = me?.mode === 'observer';
  const admin = s.role === 'admin';
  const realm = s.realm;
  const dpy = (s.meta?.calendar.daysPerSeason ?? 91) * 4;
  const nearHearth = (() => {
    const w = client.world;
    const p = view?.me;
    const reg = client.registry;
    if (!w || !p || !reg || p.z !== 0) return false;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = Math.floor(p.x) + dx;
      const y = Math.floor(p.y) + dy;
      if (w.inBounds(x, y, 0) && reg.blocks[w.block[w.idx(x, y, 0)]!]?.station === 'hearth') return true;
    }
    return false;
  })();

  const finishCreator = (name: string, a: Appearance) => {
    try {
      storage()?.setItem('aiworld.name', name);
      storage()?.setItem('aiworld.appearance', JSON.stringify(a));
    } catch { /* ignore */ }
    if (client.state.myId) client.send({ type: 'leave' });
    joined.current = '';
    setCreating(false); // the join effect re-joins with the new look
  };

  return (
    <div className="game">
      <div ref={host} className="viewport" />

      <header className="topbar">
        <div className="tb-left">
          <span className="logo" title="AI World Simulator">🌍</span>
          <button className="world-name" onClick={() => (onNewWorld ? onNewWorld() : setPanel('worlds'))} title="Worlds & timelines">{s.meta?.name ?? '…'} ▾</button>
          <DateLabel s={s} />
          <span className="pill dim level-pill">{view?.levelName() ?? ''}</span>
          {realm && (
            <button className={`pill war-pill ${realm.phase}`} onClick={() => setPanel('kingdom')} title="Kingdom & rival tribes (K)">
              {realm.phase === 'growth' ? `⚔ War in ${formatDays(realm.daysToWar, dpy)}` : realm.phase === 'war' ? '⚔ WAR!' : '⏸ Era change'}
            </button>
          )}
        </div>
        {admin && <SpeedControls client={client} s={s} compact />}
        <div className="tb-right">
          {!client.offline && <HostBadge s={s} />}
          <button className={`btn small ${observer ? 'accent' : ''}`} title="Switch between playing your character and freely observing the world" onClick={() => client.act({ type: 'mode', mode: observer ? 'adventure' : 'observer' })}>
            {observer ? '👁 Observer' : '🧭 Adventure'}
          </button>
          {!client.offline && <button className="btn icon ghost" title="Timeline checkpoints" onClick={() => setPanel('timeline')}>⏳</button>}
          {!client.offline && <button className="btn icon ghost hide-sm" title="Open mini widget window" onClick={openWidgetWindow}>🗔</button>}
          {!client.offline && canPin() && <button className="btn icon ghost hide-sm" title="Pin always-on-top mini widget" onClick={() => void pinWidget(client)}>📌</button>}
          {!client.offline && <a className="btn icon ghost hide-sm" title="Dashboard" href="/dashboard" target="aiworld-dashboard">📊</a>}
          <button className="btn icon ghost" title="Kingdom & rivals (K)" onClick={() => setPanel('kingdom')}>👑</button>
          {me && <button className="btn icon ghost badge-host" title="Skills (L)" onClick={() => setPanel('skills')}>✦{me.points > 0 && <span className="badge">{me.points}</span>}</button>}
          <button className="btn icon ghost" title="Character" onClick={() => setCreating(true)}>🧑</button>
          <button className="btn icon ghost" title="Settings" onClick={() => setPanel('settings')}>⚙️</button>
        </div>
      </header>

      {me && !observer && (
        <div className="stats-hud">
          <Bar label="❤" value={me.hp} max={me.maxHp} color="#e2504a" />
          <Bar label="⚡" value={me.stamina} max={me.maxStamina} color="#e6c84a" />
          <Bar label="🍖" value={me.hunger} max={100} color="#d98a3a" />
        </div>
      )}

      {me && !observer && (
        <div className="hotbar">
          {me.inventory.slice(0, HOTBAR_SIZE).map((slot, k) => (
            <button key={k} className={`slot ${me.selected === k ? 'on' : ''}`} onClick={() => select(k)} title={slot ? itemName(client, slot.item) : ''}>
              <span className="key">{k === 9 ? 0 : k + 1}</span>
              {slot && view && <img src={view.iconUrl(slot.item)} alt="" />}
              {slot && slot.count > 1 && <span className="count">{slot.count}</span>}
            </button>
          ))}
          <button className="slot bag" onClick={() => { setStation(null); setPanel(panel === 'inventory' ? 'none' : 'inventory'); }} title="Inventory & crafting (E)">🎒</button>
        </div>
      )}

      {observer && <div className="observer-hint">Observer mode — drag or use WASD to fly, wheel/pinch to zoom, M for the whole map.</div>}

      <section className={`feed ${showEvents ? '' : 'collapsed'}`}>
        <header onClick={() => setShowEvents((v) => !v)}>
          <b>History</b> <span className="muted small">{s.events.length}</span> <span className="chev">{showEvents ? '▾' : '▸'}</span>
        </header>
        {showEvents && <EventList events={s.events} s={s} limit={30} />}
      </section>

      <div className="minimap-wrap">
        <Minimap client={client} s={s} z={view?.viewZ() ?? 0} size={touch ? 110 : 170} follow={view?.me ? { x: view.me.x, y: view.me.y } : null} onJump={(x, y) => {
          if (view && (observer || !view.me)) {
            view.cam.x = x * 32;
            view.cam.y = y * 32;
          }
        }} />
        <div className="mm-bar">
          <button className="btn icon ghost" onClick={() => view?.zoomBy(1.3)} title="Zoom in (+)">＋</button>
          <button className="btn icon ghost" onClick={() => view?.zoomBy(0.75)} title="Zoom out (−)">－</button>
          <button className="btn icon ghost" onClick={() => view && (view.cam.zoom = view.cam.zoom > 0.5 ? 0.18 : 2)} title="World map (M)">🗺</button>
          {observer && view && view.reg_levels() > 1 && (
            <select className="level-select" value={view.observerZ} onChange={(e) => { view.observerZ = Number(e.target.value); force((n) => n + 1); }}>
              {Array.from({ length: view.reg_levels() }, (_, z) => <option key={z} value={z}>{z === 0 ? 'Surface' : `Level ${z}`}</option>)}
            </select>
          )}
          <span className="muted small hover-info">{view?.stats.fps ? `${view.stats.fps} fps` : ''}</span>
        </div>
      </div>

      {touch && view && me && !observer && <TouchControls view={view} client={client} onInventory={() => { setStation(null); setPanel('inventory'); }} />}

      {me?.dead && (
        <div className="overlay death">
          <div className="overlay-card">
            <h2>You died</h2>
            <p>Respawning in {me.respawnIn}s… your belongings are safe.</p>
            <button className="btn primary" onClick={() => client.act({ type: 'respawn' })}>Respawn now</button>
          </div>
        </div>
      )}

      <Toasts client={client} s={s} />
      <ConnectionOverlay s={s} />
      {creating && s.meta && <CharacterCreator onDone={finishCreator} onCancel={storage()?.getItem('aiworld.appearance') ? () => setCreating(false) : undefined} />}
      {panel === 'inventory' && me && view && <InventoryPanel client={client} view={view} me={me} station={station} onClose={() => setPanel('none')} />}
      {(panel === 'worlds' || panel === 'timeline') && <WorldManager s={s} initialTab={panel === 'timeline' ? 'timeline' : 'worlds'} onClose={() => setPanel('none')} />}
      {panel === 'settings' && <SettingsModal client={client} s={s} onClose={() => setPanel('none')} />}
      {panel === 'kingdom' && realm && <KingdomPanel client={client} realm={realm} nearHearth={nearHearth} onClose={() => setPanel('none')} />}
      {panel === 'skills' && me && <SkillsPanel client={client} me={me} onClose={() => setPanel('none')} />}
      {realm?.phase === 'maintenance' && (
        <div className="overlay maintenance">
          <div className="overlay-card">
            <h2>{realm.outcome === 'advance' ? 'Victory — a new era dawns' : 'The world has fallen'}</h2>
            <p>{realm.outcome === 'advance' ? `Every rival tribe was wiped out. The world is rising into the ${realm.nextEraName}.` : 'The rival tribes destroyed the alliance. The world will be reborn in the Age of Dinosaurs.'}</p>
            <p className="muted">Era-change maintenance until {realm.maintenanceUntil ? new Date(realm.maintenanceUntil).toLocaleString() : 'soon'}.</p>
            <button className="btn" onClick={() => setPanel('kingdom')}>Read the chronicle</button>
          </div>
        </div>
      )}
      {myView && null}
    </div>
  );
}

function itemName(client: WorldClient, id: string): string {
  const reg = client.registry;
  const it = reg ? reg.items[reg.itemIdx(id) ?? -1] : undefined;
  return it?.name ?? id;
}

function Bar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  return (
    <div className="bar" title={`${Math.round(value)} / ${max}`}>
      <span className="bar-icon">{label}</span>
      <span className="bar-track"><i style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%`, background: color }} /></span>
    </div>
  );
}
