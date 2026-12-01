// Compact live widget: shows the actual running world from the host (as a read-only viewer):
// a small isometric view that follows a chosen character / creature / settlement, plus population,
// war countdown, recent events and simulation controls (admin, this computer only).
import { loadAll } from './render/assets.ts';
import { Renderer } from './render/renderer.ts';
import { playerDrawable, creatureDrawable, npcDrawable } from './render/entities.ts';
import { RemoteSession } from './session.ts';
import { spriteFor } from './ui/hud.ts';
import './ui/style.css';

document.title = 'Seventh Sun — Live';
document.body.innerHTML = `<canvas id="game" style="position:fixed;left:0;top:0;width:100%;height:58%"></canvas>
<div id="w" style="position:fixed;left:0;right:0;bottom:0;height:42%;overflow:auto;padding:6px" class="panel"></div>`;
const canvas = document.getElementById('game') as HTMLCanvasElement;
const W = document.getElementById('w')!;
const host = new URLSearchParams(location.search).get('server') ?? `ws://${location.host || 'localhost:8787'}`;
const atlas = await loadAll();
const r = new Renderer(canvas, atlas);
const s = new RemoteSession(host, 'viewer', '', '', true);
let follow = 'camp';
function size() { r.resize(canvas.clientWidth, canvas.clientHeight, 1); }
addEventListener('resize', size); size();
(window as unknown as { __ready: boolean }).__ready = true;
const cam = { x: 0, y: 0, z: 0, zoom: 1 };
let ui = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  if (!s.ready) { W.textContent = s.status(); return; }
  const g = s.game, t = now / 1000;
  s.update(1 / 60);
  let target: { x: number; y: number; z: number } = { x: g.world.meta.spawn[0], y: g.world.meta.spawn[1], z: g.world.meta.spawn[2] };
  if (follow.startsWith('p:')) { const p = g.players.get(follow.slice(2)); if (p) target = p; }
  else if (follow.startsWith('c:')) { const c = g.creatures.find((k) => k.id === Number(follow.slice(2))); if (c) target = c; }
  else if (follow.startsWith('civ:')) { const c = g.realm?.civs[Number(follow.slice(4))]; if (c) target = { x: c.home[0], y: c.home[1], z: c.home[2] }; }
  cam.x += (target.x - cam.x) * 0.1 || target.x; cam.y += (target.y - cam.y) * 0.1 || target.y; cam.z = target.z;
  const ds = [
    ...[...g.players.values()].filter((p) => p.online).map((p) => playerDrawable(atlas, p, false, g.t, spriteFor(p))),
    ...g.creatures.map((c) => creatureDrawable(atlas, c, g.t, '', false)),
    ...(g.realm?.npcs ?? []).filter((n) => n.body).map((n) => npcDrawable(atlas, n, g.realm!.civs[n.civ].sprite, g.t, g.realm!.civs[n.civ].color, n.body!.hostile)),
  ];
  r.render(g.world, cam, ds, { time: t, dayLight: g.daylight(), sunset: g.sunset(), cutZ: null });
  if (++ui % 30 !== 1) return;
  const re = g.realm!, c = g.calendar();
  const opts = [['camp', 'Riverstone Camp'], ...re.civs.map((k) => [`civ:${k.id}`, k.name]), ...[...g.players.values()].filter((p) => p.online).map((p) => [`p:${p.id}`, p.name]),
    ...g.creatures.filter((k) => k.hp > 0 && (k.sp.boss || k.tamedBy)).map((k) => [`c:${k.id}`, `${k.name ?? k.sp.name} (${k.sp.name})`])];
  W.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><b style="color:#f0c860">${c.seasonName} ${c.dayOfYear + 1}, Y${re.yearOfCycle(g) + 1} · ${String(Math.floor(c.hour)).padStart(2, '0')}:00</b>
    <span class="war-days">${re.war?.active ? 'GREAT WAR!' : `War in ${Math.floor(re.warCountdownDays(g))}d`}</span></div>
    <div class="small">Era ${re.era} · cycle ${re.cycle} · ${g.creatures.filter((k) => k.hp > 0).length} creatures</div>
    <select id="fol">${opts.map(([v, l]) => `<option value="${v}" ${v === follow ? 'selected' : ''}>👁 ${l}</option>`).join('')}</select>
    <table>${re.civs.map((k) => `<tr><td style="color:${k.color}">${k.alive ? '' : '☠'}${k.adj}</td><td>${re.pop(k)} ppl</td><td>${k.techs.length} tech</td><td>${Math.round(k.morale)}%</td></tr>`).join('')}</table>
    ${g.events.slice(-6).reverse().map((e) => `<div class="small">• ${e.text}</div>`).join('')}
    <div class="tabs" style="margin-top:4px"><button onclick="fetch('/api/admin/save',{method:'POST'})">Save</button><button onclick="fetch('/api/admin/absence?v=live',{method:'POST'})">Run full speed</button><button onclick="fetch('/api/admin/absence?v=slow',{method:'POST'})">Slow when away</button><button onclick="fetch('/api/admin/absence?v=pause',{method:'POST'})">Pause when away</button><button onclick="open('/','_blank')">Play</button></div>`;
  (document.getElementById('fol') as HTMLSelectElement).onchange = (e) => { follow = (e.target as HTMLSelectElement).value; };
}
requestAnimationFrame(frame);
