import { useCallback, useEffect, useRef, useState } from 'react';
import type { WorldClient } from '../net/client.ts';
import { useClientState } from '../net/hooks.ts';
import { WorldView, type ToolId, type ToolState } from '../render/WorldView.ts';
import { TILE_PX } from '../render/tileArt.ts';
import { ConnectionOverlay, DateLabel, EventList, HostBadge, Minimap, SpeedControls, Toasts } from './common.tsx';
import { WorldManager } from './WorldManager.tsx';
import { SettingsModal } from './Settings.tsx';
import { openWidgetWindow, pinWidget, canPin } from './widgetWindow.ts';
import { installTestHook } from './testHook.ts';
import { DemoWorldModal } from '../demo/DemoWorldModal.tsx';
import type { LocalClient } from '../demo/LocalClient.ts';

const TOOLS: { id: ToolId; icon: string; label: string; key: string }[] = [
  { id: 'inspect', icon: '🔍', label: 'Inspect & pan', key: '1' },
  { id: 'raise', icon: '⛰️', label: 'Raise land', key: '2' },
  { id: 'lower', icon: '🕳️', label: 'Lower land', key: '3' },
  { id: 'smooth', icon: '〰️', label: 'Smooth', key: '4' },
  { id: 'flatten', icon: '▭', label: 'Flatten', key: '5' },
  { id: 'paint', icon: '🖌️', label: 'Paint biome', key: '6' },
  { id: 'vegetation', icon: '🌳', label: 'Grow plants', key: '7' },
  { id: 'clear_vegetation', icon: '🪓', label: 'Clear plants', key: '8' },
  { id: 'spawn', icon: '🦌', label: 'Spawn animals', key: '9' },
];

export function GameScreen({ client }: { client: WorldClient }) {
  const s = useClientState(client);
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<WorldView | null>(null);
  const [tool, setToolState] = useState<ToolState>({ tool: 'inspect', radius: 3, strength: 0.5, biome: 'forest', species: 'deer', count: 3 });
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [panel, setPanel] = useState<'none' | 'worlds' | 'settings' | 'timeline'>('none');
  const [showEvents, setShowEvents] = useState(() => !matchMedia('(max-width: 720px)').matches);
  const [showInspector, setShowInspector] = useState(true);
  const [fps, setFps] = useState(0);

  useEffect(() => {
    const v = new WorldView(host.current!, client);
    let alive = true;
    void v.init().then(() => alive && setView(v));
    v.onHover = setHover;
    v.onInspect = (t, f) => {
      client.send({ type: 'inspect', x: t.x, y: t.y, fx: f.x, fy: f.y });
      setShowInspector(true);
    };
    const fpsTimer = setInterval(() => setFps(v.stats.fps), 1000);
    const unhook = installTestHook(client, v);
    return () => {
      alive = false;
      clearInterval(fpsTimer);
      unhook();
      v.dispose();
    };
  }, [client]);

  const setTool = useCallback((patch: Partial<ToolState>) => {
    setToolState((t) => {
      const next = { ...t, ...patch };
      if (view) view.tool = next;
      return next;
    });
  }, [view]);
  useEffect(() => {
    if (view) view.tool = tool;
  }, [view, tool]);
  useEffect(() => {
    if (view) view.creatures.selectedId = s.tileInfo?.animal?.id ?? null;
  }, [view, s.tileInfo]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, select, textarea')) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        client.send({ type: e.shiftKey ? 'redo' : 'undo' });
      } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault();
        client.send({ type: 'redo' });
      } else if (k === ' ') {
        e.preventDefault();
        client.send({ type: 'setPaused', paused: !client.state.sim?.paused });
      } else if (TOOLS.some((t) => t.key === k)) setTool({ tool: TOOLS.find((t) => t.key === k)!.id });
      else if (k === '[') setTool({ radius: Math.max(0, tool.radius - 1) });
      else if (k === ']') setTool({ radius: Math.min(40, tool.radius + 1) });
      else if (k === '+' || k === '=') view?.zoomAt(1.25);
      else if (k === '-') view?.zoomAt(0.8);
      else if (k === 'f') view?.fitWorld();
      else if (k === 'arrowleft' || k === 'a') view?.panBy(-80, 0);
      else if (k === 'arrowright' || k === 'd') view?.panBy(80, 0);
      else if (k === 'arrowup' || k === 'w') view?.panBy(0, -80);
      else if (k === 'arrowdown' || k === 's') view?.panBy(0, 80);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [client, view, tool.radius, setTool]);

  const biomes = s.content?.biomes ?? [];
  const hoverBiome = hover && client.grid && client.registry ? client.registry.biomes[client.grid.layers.biome[client.grid.idx(hover.x, hover.y)]!] : null;
  const god = s.role === 'god';
  const ti = s.tileInfo;

  return (
    <div className="game">
      <div ref={host} className="viewport" />

      <header className="topbar">
        <div className="tb-left">
          <span className="logo" title="AI World Simulator">🌍</span>
          <button className="world-name" onClick={() => setPanel('worlds')} title="Worlds & timelines">{s.meta?.name ?? '…'} ▾</button>
          <DateLabel s={s} />
        </div>
        <SpeedControls client={client} s={s} />
        <div className="tb-right">
          {client.offline ? <span className="badge">Demo</span> : <>
            <HostBadge s={s} />
            <button className="btn icon ghost" title="Timeline checkpoints" onClick={() => setPanel('timeline')}>⏳</button>
            <button className="btn icon ghost" title="Open mini widget window" onClick={openWidgetWindow}>🗔</button>
            {canPin() && <button className="btn icon ghost" title="Pin always-on-top mini widget" onClick={() => void pinWidget(client)}>📌</button>}
            <a className="btn icon ghost" title="Dashboard" href="/dashboard" target="aiworld-dashboard">📊</a>
          </>}
          <button className="btn icon ghost" title="Settings" onClick={() => setPanel('settings')}>⚙️</button>
        </div>
      </header>

      {god && (
        <aside className="toolbar">
          <div className="tools">
            {TOOLS.map((t) => (
              <button key={t.id} className={`tool ${tool.tool === t.id ? 'on' : ''}`} title={`${t.label} (${t.key})`} onClick={() => setTool({ tool: t.id })}>
                <span>{t.icon}</span>
                <small>{t.label.split(' ')[0]}</small>
              </button>
            ))}
          </div>
          {tool.tool === 'spawn' && (
            <div className="palette species">
              {(s.content?.species ?? []).map((sp) => (
                <button key={sp.id} className={`chip-sp ${tool.species === sp.id ? 'on' : ''}`} title={sp.description} onClick={() => setTool({ species: sp.id })}>
                  {sp.name}
                </button>
              ))}
              <label className="small">Group size {tool.count}<input type="range" min={1} max={12} value={tool.count} onChange={(e) => setTool({ count: Number(e.target.value) })} /></label>
              <div className="small">Tap the map to release them.</div>
            </div>
          )}
          {tool.tool !== 'inspect' && tool.tool !== 'spawn' && (
            <div className="brush">
              <label>Brush {tool.radius}<input type="range" min={0} max={20} value={tool.radius} onChange={(e) => setTool({ radius: Number(e.target.value) })} /></label>
              <label>Strength {Math.round(tool.strength * 100)}%<input type="range" min={0.05} max={1} step={0.05} value={tool.strength} onChange={(e) => setTool({ strength: Number(e.target.value) })} /></label>
            </div>
          )}
          {tool.tool === 'paint' && (
            <div className="palette">
              {biomes.map((b) => (
                <button key={b.id} className={`swatch ${tool.biome === b.id ? 'on' : ''}`} title={b.name} style={{ background: b.color }} onClick={() => setTool({ biome: b.id })} />
              ))}
              <div className="small">{biomes.find((b) => b.id === tool.biome)?.name}</div>
            </div>
          )}
          <div className="undo">
            <button className="btn" disabled={!s.canUndo} onClick={() => client.send({ type: 'undo' })} title="Undo (Ctrl+Z)">↶ Undo</button>
            <button className="btn" disabled={!s.canRedo} onClick={() => client.send({ type: 'redo' })} title="Redo (Ctrl+Y)">↷ Redo</button>
          </div>
        </aside>
      )}

      {showInspector && ti && (
        <aside className="inspector">
          <header>
            <b>{s.content?.biomes.find((b) => b.id === ti.biome)?.name ?? ti.biome}</b>
            <button className="btn icon ghost" onClick={() => {
              setShowInspector(false);
              if (view) view.followId = null;
            }}>✕</button>
          </header>
          {ti.animal && (
            <div className="animal-card">
              <div className="ac-title">{ti.animal.name} <span className="pill dim">{ti.animal.adult ? 'adult' : 'young'}</span></div>
              <dl>
                <dt>Doing</dt><dd>{ti.animal.state}</dd>
                <dt>Age</dt><dd>{ti.animal.ageDays} days</dd>
                <dt>Hunger</dt><dd><span className="meter"><i style={{ width: `${ti.animal.hunger}%` }} /></span> {ti.animal.hunger}%</dd>
              </dl>
              <button className="btn small" onClick={() => {
                if (view) {
                  view.followId = ti.animal!.id;
                  view.centerOnTile(Math.floor(ti.animal!.x), Math.floor(ti.animal!.y), Math.max(view.cam.zoom * 8, 28));
                }
              }}>Follow</button>
            </div>
          )}
          <dl>
            <dt>Location</dt><dd>{ti.x}, {ti.y}</dd>
            <dt>Elevation</dt><dd>{ti.elevationMeters} m</dd>
            <dt>Temperature</dt><dd>{ti.temperatureC} °C</dd>
            <dt>Rainfall</dt><dd>{ti.rainfall}%</dd>
            <dt>Fertility</dt><dd>{ti.fertility}%</dd>
            <dt>Vegetation</dt><dd>{ti.vegetation}%</dd>
            <dt>Underground</dt><dd>{ti.resource ? (s.content?.resources.find((r) => r.id === ti.resource)?.name ?? ti.resource) : 'nothing notable'}</dd>
            {ti.coast && <><dt>Coast</dt><dd>yes</dd></>}
            {ti.edited && <><dt>Shaped by</dt><dd>divine hands</dd></>}
          </dl>
          <button className="btn small" onClick={() => view?.centerOnTile(ti.x, ti.y, 24)}>Zoom here</button>
        </aside>
      )}

      <section className={`feed ${showEvents ? '' : 'collapsed'}`}>
        <header onClick={() => setShowEvents((v) => !v)}>
          <b>History</b> <span className="muted small">{s.events.length} events</span> <span className="chev">{showEvents ? '▾' : '▸'}</span>
        </header>
        {showEvents && <EventList events={s.events} s={s} limit={40} />}
      </section>

      <div className="minimap-wrap">
        <Minimap client={client} s={s} view={view} size={170} onJump={(x, y) => view?.centerOnTile(x, y)} />
        <div className="mm-bar">
          <button className="btn icon ghost" onClick={() => view?.zoomAt(1.4)} title="Zoom in (+)">＋</button>
          <button className="btn icon ghost" onClick={() => view?.zoomAt(0.7)} title="Zoom out (−)">－</button>
          <button className="btn icon ghost" onClick={() => view?.fitWorld()} title="Show whole world (F)">⤢</button>
          <span className="muted small hover-info">
            {hover && hoverBiome ? `${hoverBiome.name} (${hover.x},${hover.y})` : ''} {fps ? `· ${fps} fps` : ''}
          </span>
        </div>
      </div>

      <Toasts client={client} s={s} />
      <ConnectionOverlay s={s} />
      {client.offline && panel === 'worlds' && <DemoWorldModal client={client as LocalClient} onClose={() => setPanel('none')} />}
      {!client.offline && (panel === 'worlds' || panel === 'timeline') && <WorldManager s={s} initialTab={panel === 'timeline' ? 'timeline' : 'worlds'} onClose={() => setPanel('none')} />}
      {panel === 'settings' && <SettingsModal client={client} s={s} view={view} onClose={() => setPanel('none')} />}
    </div>
  );
}

export { TILE_PX };
