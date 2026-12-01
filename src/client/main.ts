import { loadAll, type Atlas } from './render/assets.ts';
import { Renderer, iso, type Drawable } from './render/renderer.ts';
import { playerDrawable, creatureDrawable, npcDrawable, dropDrawable, projectileDrawable } from './render/entities.ts';
import { Fx } from './render/fx.ts';
import { Audio } from './audio.ts';
import { Hud, h, spriteFor } from './ui/hud.ts';
import { LocalSession, RemoteSession, listSaves, type Session } from './session.ts';
import { applyPacks } from './packs.ts';
import { BLOCKS, DECOR, ITEMS, item, bid, did } from '../sim/content.ts';
import { speciesById, SPECIES } from '../sim/species.ts';
import { nodeById } from '../sim/progression.ts';
import { spawnCreature } from '../sim/creatures.ts';
import type { Creature } from '../sim/creatures.ts';
import type { Npc } from '../sim/realm.ts';

const q = new URLSearchParams(location.search);
const canvas = document.getElementById('game') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui') as HTMLElement;
const audio = new Audio();
let atlas: Atlas;
let session: Session | null = null;
let renderer: Renderer;
let hud: Hud;
const fx = new Fx();
let zoom = Number(q.get('zoom') ?? 0) || autoZoom();
let mode: 'adventure' | 'civ' | 'spectator' | 'god' = (q.get('mode') as 'adventure') ?? 'adventure';
let lowFx = false;
const cam = { x: 0, y: 0, z: 0, zoom };
const keys = new Set<string>();
const mouse = { x: 0, y: 0, l: false, r: false, bx: 0, by: 0 };
let hover: { x: number; y: number; z: number; face: 'top' | 'left' | 'right'; decor?: boolean } | null = null;
let hoverEnt: { kind: 'creature'; c: Creature } | { kind: 'npc'; n: Npc } | null = null;
let fxSeen = 0, lastT = performance.now(), frames = 0, fps = 0, fpsT = 0;
let follow: { kind: 'creature' | 'npc'; id: number } | null = null;

function autoZoom() { return Math.max(1, Math.min(4, Math.round(Math.min(innerWidth / 820, innerHeight / 460)))); }

async function boot() {
  atlas = await loadAll();
  await applyPacks(atlas);
  renderer = new Renderer(canvas, atlas);
  resize();
  addEventListener('resize', resize);
  setupInput();
  if (q.get('quick') !== null) { startLocal(quickOpts()); return; }
  if (q.get('server')) { startRemote(q.get('server')!, q.get('name') ?? 'Survivor', q.get('invite') ?? ''); return; }
  titleScreen();
}

function quickOpts() {
  return { name: 'Quick World', seed: Number(q.get('seed') ?? 1), size: Number(q.get('size') ?? 160), playerName: q.get('name') ?? 'Kael', look: { skin: 0, hair: 0, outfit: 0, body: 0 },
    cfg: { dayLengthSec: Number(q.get('day') ?? 600), creativeAllowed: q.get('god') !== null } };
}

function resize() {
  zoom = cam.zoom = Math.max(1, Math.min(4, cam.zoom || zoom));
  renderer.resize(innerWidth, innerHeight, cam.zoom);
}

// ------------------------------------------------------------------ title screen
async function titleScreen() {
  const saves = await listSaves();
  // a live world rotates behind the title
  const demo = LocalSession.create({ name: 'demo', seed: 7 + Math.floor(Math.random() * 1000), size: 96, playerName: 'demo', look: { skin: 0, hair: 0, outfit: 0, body: 0 }, cfg: {} });
  session = demo; mode = 'spectator';
  const scr = h('div', { id: 'title-screen' });
  const seed = h('input', { value: String(Math.floor(Math.random() * 99999)), size: 8 }) as HTMLInputElement;
  const size = h('select', {}, h('option', { value: '128' }, 'Small (128²)'), h('option', { value: '192', selected: true }, 'Medium (192²)'), h('option', { value: '256' }, 'Large (256²)'), h('option', { value: '384' }, 'Huge (384²)')) as HTMLSelectElement;
  const pace = h('select', {}, h('option', { value: '300' }, 'Brisk — 5 min days'), h('option', { value: '600', selected: true }, 'Standard — 10 min days'), h('option', { value: '1200' }, 'Relaxed — 20 min days')) as HTMLSelectElement;
  const war = h('select', {}, h('option', { value: '7', selected: true }, 'Great War every 7 years'), h('option', { value: '3' }, 'every 3 years (short cycles)'), h('option', { value: '1' }, 'every year (test)')) as HTMLSelectElement;
  const season = h('select', {}, h('option', { value: '3' }, '3 days per season'), h('option', { value: '7', selected: true }, '7 days per season'), h('option', { value: '14' }, '14 days per season')) as HTMLSelectElement;
  const name = h('input', { value: localStorage.getItem('ss-name') ?? 'Kael', size: 12 }) as HTMLInputElement;
  const look = h('select', {}, h('option', { value: '0' }, 'Ochre band'), h('option', { value: '1' }, 'Teal band, red hair'), h('option', { value: '2' }, 'Violet band')) as HTMLSelectElement;
  const sandbox = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const server = h('input', { value: localStorage.getItem('ss-server') ?? `ws://${location.hostname || 'localhost'}:8787`, size: 26 }) as HTMLInputElement;
  const invite = h('input', { placeholder: 'invite code', size: 10 }) as HTMLInputElement;
  scr.append(h('div', { class: 'box' },
    h('div', { class: 'logo' }, 'SEVENTH SUN'), h('div', { class: 'tag' }, 'Survive the age of dinosaurs. Outgrow four rival clans. Every seventh year, war decides the age.'),
    h('div', { class: 'panel' },
      saves.length ? h('div', {}, h('h3', {}, 'Continue'), ...saves.slice(0, 4).map((s) => h('div', { class: 'row' }, h('button', { class: 'primary', onclick: async () => { const ls = await LocalSession.load(s.slot); if (ls) begin(ls); } }, '▶ ' + s.name), h('span', { class: 'small' }, `Era ${s.era} · day ${s.day} · ${new Date(s.when).toLocaleString()}`)))) : null,
      h('h3', {}, 'New world'),
      h('div', { class: 'row' }, h('label', {}, 'Your name'), name, look),
      h('div', { class: 'row' }, h('label', {}, 'Seed'), seed, size),
      h('div', { class: 'row' }, h('label', {}, 'Pace'), pace, season),
      h('div', { class: 'row' }, h('label', {}, 'Cycle'), war),
      h('div', { class: 'row' }, h('label', {}, 'Sandbox'), sandbox, h('span', { class: 'small' }, 'allows God mode (no legitimate progression)')),
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => {
        localStorage.setItem('ss-name', name.value);
        startLocal({ name: `${name.value}'s world #${seed.value}`, seed: Number(seed.value) || 1, size: Number(size.value), playerName: name.value, look: { skin: 0, hair: 0, outfit: Number(look.value), body: 0 },
          cfg: { dayLengthSec: Number(pace.value), daysPerSeason: Number(season.value), warEveryYears: Number(war.value), creativeAllowed: sandbox.checked } });
      } }, '✦ Create world'), h('button', { onclick: () => { scr.remove(); mode = 'spectator'; } }, '👁 Watch the world')),
      h('h3', {}, 'Multiplayer'),
      h('div', { class: 'row' }, h('label', {}, 'Host'), server, invite, h('button', { onclick: () => { localStorage.setItem('ss-server', server.value); localStorage.setItem('ss-name', name.value); startRemote(server.value, name.value, invite.value); } }, 'Join')),
      h('div', { class: 'small' }, 'To host: run the Seventh Sun launcher (Start Seventh Sun) and share the invite code it shows.'))));
  document.body.append(scr);
  hud = new Hud(uiRoot, session, atlas, audio); uiRoot.classList.add('hidden');
  (window as unknown as { __ready: boolean }).__ready = true;
  requestAnimationFrame(loop);
}

function startLocal(o: Parameters<typeof LocalSession.create>[0]) {
  document.getElementById('title-screen')?.remove();
  const s = LocalSession.create(o);
  if (q.get('hour')) s.game.t = s.game.cfg.dayLengthSec * Number(q.get('hour')) / 24;
  begin(s);
}
function startRemote(url: string, name: string, invite: string) {
  document.getElementById('title-screen')?.remove();
  begin(new RemoteSession(url, name, invite, localStorage.getItem('ss-token') ?? ''));
}
function begin(s: Session) {
  document.getElementById('title-screen')?.remove();
  session = s; mode = 'adventure';
  uiRoot.classList.remove('hidden');
  hud = new Hud(uiRoot, s, atlas, audio);
  hud.mode = () => mode;
  fxSeen = s.ready ? s.game.fx.length : 0;
  if (!(window as unknown as { __loop: boolean }).__loop) requestAnimationFrame(loop);
  (window as unknown as { __ready: boolean; __session: Session; __renderer: Renderer }).__ready = true;
  (window as unknown as { __renderer: Renderer }).__renderer = renderer;
  (window as unknown as { __session: Session }).__session = s;
  addEventListener('beforeunload', () => s.close());
  setTimeout(() => hud.banner('Riverstone Camp', 'Spring, Year 1 of the Dinosaur Era'), 400);
}

// ------------------------------------------------------------------ input
function screenToWorldDir(sx: number, sy: number): [number, number] {
  // screen right = world (+1,-1)/√2, screen down = world (+1,+1)/√2 (2:1 iso)
  const x = sx + sy, y = sy - sx;
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}
function bufMouse() { return { x: mouse.x / cam.zoom, y: mouse.y / cam.zoom }; }

function setupInput() {
  addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    audio.start();
    const k = e.key.toLowerCase();
    keys.add(k);
    if (!session?.ready) return;
    const s = session, p = s.game.players.get(s.me);
    const slots = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];
    if (slots.includes(e.key)) s.send({ t: 'select', slot: slots.indexOf(e.key) });
    else if (k === 'e' || k === 'i') hud.toggle('inv');
    else if (k === 'k') hud.toggle('skills');
    else if (k === 'c') hud.toggle('civ');
    else if (k === 'b') hud.toggle('beasts');
    else if (k === 'j') hud.toggle('chron');
    else if (k === 'm') hud.toggle('map');
    else if (k === 'h' || k === 'f1') hud.open('help');
    else if (k === 'escape') { if (hud.dialogNpc) hud.closeDialog(); else if (hud.win) hud.close(); else hud.toggle('set'); }
    else if (k === 'g') { lowFx = !lowFx; hud.toast(lowFx ? 'Low-effects mode' : 'Full effects'); }
    else if (k === '+' || k === '=') zoomBy(1); else if (k === '_') zoomBy(-1);
    else if (k === 'tab') { e.preventDefault(); cycleMode(); }
    else if (p && k === 'q') s.send({ t: 'dodge', face: aimFace(p) });
    else if (p && k === 'f') interactNearest();
    else if (p && (k === 'v' || k === 'x')) { const act = p.prog.learned.filter((id) => nodeById.get(id)?.active); const id = act[k === 'v' ? 0 : 1]; if (id) s.send({ t: 'ability', id, face: aimFace(p) }); else hud.toast('Learn an active ability in the skill tree (K) — nodes marked (active).'); }
    else if (p && k === 't' && hoverEnt?.kind === 'creature') s.send({ t: 'tame', target: hoverEnt.c.id });
    else if (p && k === 'r') { if (p.mount !== null) s.send({ t: 'mount', target: null }); else { const c = nearestCreature(p, (c) => c.tamedBy === p.id, 3); if (c) s.send({ t: 'mount', target: c.id }); } }
    if (['tab', ' '].includes(k)) e.preventDefault();
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());
  canvas.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
  canvas.addEventListener('mousedown', (e) => { audio.start(); if (e.button === 0) mouse.l = true; if (e.button === 2) { mouse.r = true; rightClick(); } });
  addEventListener('mouseup', (e) => { if (e.button === 0) mouse.l = false; if (e.button === 2) { mouse.r = false; session?.send({ t: 'block', on: false }); } });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (e.ctrlKey || e.shiftKey) { const p = session?.game.players.get(session.me); if (p) session!.send({ t: 'select', slot: (p.sel + (e.deltaY > 0 ? 1 : 11)) % 12 }); } else zoomBy(e.deltaY > 0 ? -1 : 1); }, { passive: false });
  setupTouch();
}
function zoomBy(d: number) { cam.zoom = Math.max(1, Math.min(4, cam.zoom + d)); renderer.resize(innerWidth, innerHeight, cam.zoom); }
function cycleMode() {
  const g = session!.game;
  const order: typeof mode[] = g.cfg.creativeAllowed ? ['adventure', 'civ', 'spectator', 'god'] : ['adventure', 'civ', 'spectator'];
  mode = order[(order.indexOf(mode) + 1) % order.length];
  hud.toast({ adventure: 'Adventure mode', civ: 'Civilization mode — WASD pans, the council window is open', spectator: 'Spectator — the world lives on its own (click creatures to follow)', god: 'God mode — LMB raise, RMB lower, 1-6 tools (sandbox world)' }[mode]);
  if (mode === 'civ') hud.open('civ', 'council');
  follow = null;
}

function aimFace(p: { x: number; y: number; z: number }) {
  const m = bufMouse();
  const s = renderer.toScreen(p.x, p.y, p.z + 0.8);
  const [dx, dy] = screenToWorldDir(m.x - s.sx, (m.y - s.sy) * 2);
  return Math.atan2(dy, dx);
}

function nearestCreature(p: { x: number; y: number }, f: (c: Creature) => boolean, r: number) {
  let best: Creature | null = null, bd = r;
  for (const c of session!.game.creatures) if (c.hp > 0 && f(c)) { const d = Math.hypot(c.x - p.x, c.y - p.y); if (d < bd) { bd = d; best = c; } }
  return best;
}

function interactNearest() {
  const s = session!, g = s.game, p = g.players.get(s.me)!;
  // villager to talk to?
  const npc = g.realm?.npcs.find((n) => n.body && !n.body.hostile && Math.hypot(n.body.x - p.x, n.body.y - p.y) < 2.5);
  if (npc) { hud.openDialog(npc.id); return; }
  const c = nearestCreature(p, () => true, 2.5);
  if (c) { s.send({ t: 'tame', target: c.id }); return; }
  // look around for something interactive: water, bed, gate, altar, crop
  for (let r = 0; r <= 2; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = Math.floor(p.x) + dx, y = Math.floor(p.y) + dy;
    for (let dz = -1; dz <= 1; dz++) {
      const z = Math.floor(p.z) + dz;
      const d = g.world.decorAt(x, y, z);
      if (d && (DECOR[d].bed || DECOR[d].tags || DECOR[d].crop)) { s.send({ t: 'interact', x, y, z }); return; }
      if (BLOCKS[g.world.get(x, y, z)].liquid === 'water') { s.send({ t: 'interact', x, y, z }); audio.sfx('splash'); return; }
    }
  }
  hud.toast('Nothing to interact with here.');
}

function rightClick() {
  const s = session; if (!s?.ready || mode === 'spectator') return;
  const g = s.game, p = g.players.get(s.me); if (!p) return;
  if (mode === 'god') { godTool(false); return; }
  if (hoverEnt?.kind === 'npc' && !hoverEnt.n.body?.hostile) { if (Math.hypot(hoverEnt.n.body!.x - p.x, hoverEnt.n.body!.y - p.y) > 2.5) { setGoal('talk', 0, 0, 0, hoverEnt.n.id, undefined, true); return; } hud.openDialog(hoverEnt.n.id); return; }
  if (hoverEnt?.kind === 'creature' && Math.hypot(hoverEnt.c.x - p.x, hoverEnt.c.y - p.y) > 2.8 && !(hoverEnt.c.tamedBy === p.id)) { setGoal('tame', 0, 0, 0, hoverEnt.c.id); return; }
  if (hoverEnt?.kind === 'creature') { if (hoverEnt.c.tamedBy === p.id && !p.inv[p.sel]?.id.match(/meat|berr|fern|kibble|grain|reed|tuber/)) hud.open('beasts'); else s.send({ t: 'tame', target: hoverEnt.c.id }); return; }
  const st = p.inv[p.sel];
  const d = st ? ITEMS.get(st.id) : undefined;
  if (p.equip.shield && (!d || d.kind === 'weapon')) { s.send({ t: 'block', on: true }); return; }
  if (d?.food || d?.armor || d?.kind === 'egg' || d?.id === 'treasure_map') { s.send({ t: 'use', slot: p.sel }); if (d.food) audio.sfx('eat'); return; }
  if (hover) {
    const box = [[hover.x, hover.y, hover.z], [hover.x, hover.y, hover.z + 1]].find(([x, y, z]) => g.container(x, y, z));
    if (box && !d?.places) { hud.chest = box as [number, number, number]; hud.open('chest'); return; }
    if (d?.places) {
      const [x, y, z] = hover.face === 'top' ? [hover.x, hover.y, hover.z + 1] : hover.face === 'left' ? [hover.x, hover.y + 1, hover.z] : [hover.x + 1, hover.y, hover.z];
      if (!g.inReach(p, x, y, z)) { setGoal('place', x, y, z, undefined, p.sel); return; }
      s.send({ t: 'place', x, y, z, slot: p.sel }); audio.sfx('place'); return;
    }
    if (!g.inReach(p, hover.x, hover.y, hover.z, 0.5)) { setGoal('interact', hover.x, hover.y, hover.z); return; }
    s.send({ t: 'interact', x: hover.x, y: hover.y, z: hover.z });
  } else interactNearest();
}

/** Reached a click-to-go goal: act on it. Chopping/mining continues while the target exists. */
function arrive(s: Session, p: NonNullable<ReturnType<Session['game']['players']['get']>>) {
  const g = s.game, G = goTo!;
  switch (G.act) {
    case 'hit': {
      const alive = g.world.get(G.x, G.y, G.z) !== 0 || g.world.decorAt(G.x, G.y, G.z + 1) || g.world.decorAt(G.x, G.y, G.z);
      if (!alive || performance.now() - G.since > 15000) { goTo = null; return; }
      if (performance.now() - lastGoalHit > 230) { lastGoalHit = performance.now(); s.send({ t: 'hit', x: G.x, y: G.y, z: G.z }); }
      return;
    }
    case 'attack': { const gp = goalPos(g)!; s.send({ t: 'attack', face: Math.atan2(gp.y - p.y, gp.x - p.x) }); if (!mouse.l) goTo = null; return; }
    case 'place': s.send({ t: 'place', x: G.x, y: G.y, z: G.z, slot: G.slot ?? p.sel }); audio.sfx('place'); break;
    case 'interact': s.send({ t: 'interact', x: G.x, y: G.y, z: G.z }); break;
    case 'talk': hud.openDialog(G.ent!); break;
    case 'tame': s.send({ t: 'tame', target: G.ent! }); break;
  }
  goTo = null;
}
let lastGoalHit = 0;

function godTool(raise: boolean) {
  const g = session!.game; if (!g.cfg.creativeAllowed || !hover) return;
  const w = g.world; const { x, y } = hover;
  const tool = godSel;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const xx = x + dx, yy = y + dy; if (!w.inside(xx, yy)) continue;
    const top = w.groundAt(xx, yy);
    if (tool === 0) { if (raise) w.set(xx, yy, top + 1, w.get(xx, yy, top) || bid('dirt')); else if (top > 1) w.set(xx, yy, top, 0); }
    if (tool === 1 && dx === 0 && dy === 0) w.set(xx, yy, top, bid(['grass', 'jungle_grass', 'sand', 'snow', 'stone', 'basalt'][Math.floor(Math.random() * 6)]));
  }
  if (tool === 2 && raise) { const sp = SPECIES[Math.floor(Math.random() * (SPECIES.length - 1))]; spawnCreature(g, speciesById.get(sp.id)!, x + 0.5, y + 0.5, w.groundAt(x, y) + 1, true); }
  if (tool === 3 && raise) w.setDecor(x, y, w.groundAt(x, y) + 1, did('jungle_tree'));
  if (tool === 4 && raise) w.set(x, y, w.groundAt(x, y) + 1, bid('water'));
}
let godSel = 0;

// ------------------------------------------------------------------ click-to-go
type GoAct = 'hit' | 'attack' | 'place' | 'interact' | 'talk' | 'tame';
let goTo: { x: number; y: number; z: number; act: GoAct; ent?: number; npc?: boolean; slot?: number; since: number; lastD: number; stuck: number } | null = null;
function setGoal(act: GoAct, x: number, y: number, z: number, ent?: number, slot?: number, npc = false) { goTo = { act, x, y, z, ent, slot, npc, since: performance.now(), lastD: 1e9, stuck: 0 }; }
function goalPos(g: Session['game']) {
  if (!goTo) return null;
  if (goTo.act === 'attack' || goTo.act === 'tame') { if (!goTo.npc) { const c = g.creatures.find((k) => k.id === goTo!.ent && k.hp > 0); return c ? { x: c.x, y: c.y, z: c.z, r: c.sp.size + 1.2 } : null; } const n = g.realm?.npcs.find((k) => k.id === goTo!.ent && k.body && k.alive); return n?.body ? { x: n.body.x, y: n.body.y, z: n.body.z, r: 1.3 } : null; }
  if (goTo.act === 'talk') { const n = g.realm?.npcs.find((k) => k.id === goTo!.ent && k.body); return n?.body ? { x: n.body.x, y: n.body.y, z: n.body.z, r: 2 } : null; }
  return { x: goTo.x + 0.5, y: goTo.y + 0.5, z: goTo.z, r: 0 };
}

// ------------------------------------------------------------------ touch controls (mobile browsers)
const touchMove = { x: 0, y: 0 };
function setupTouch() {
  if (!('ontouchstart' in window)) return;
  const t = h('div', { id: 'touch' }, h('div', { id: 'stick' }, h('i')), h('div', { id: 'tbtns' },
    h('button', { ontouchstart: () => { mouse.l = true; }, ontouchend: () => { mouse.l = false; } }, '⛏'),
    h('button', { ontouchstart: () => rightClick() }, '✋'),
    h('button', { ontouchstart: () => keys.add(' '), ontouchend: () => keys.delete(' ') }, '⤒'),
    h('button', { ontouchstart: () => interactNearest() }, 'F')));
  document.body.append(t);
  const stick = t.querySelector('#stick') as HTMLElement, knob = stick.firstElementChild as HTMLElement;
  const upd = (e: TouchEvent) => { const r = stick.getBoundingClientRect(); const tt = e.targetTouches[0]; const dx = (tt.clientX - r.left - 65) / 50, dy = (tt.clientY - r.top - 65) / 50; const l = Math.min(1, Math.hypot(dx, dy)); const a = Math.atan2(dy, dx); touchMove.x = Math.cos(a) * l; touchMove.y = Math.sin(a) * l; knob.style.transform = `translate(${touchMove.x * 40}px,${touchMove.y * 40}px)`; e.preventDefault(); };
  stick.addEventListener('touchstart', upd); stick.addEventListener('touchmove', upd);
  stick.addEventListener('touchend', () => { touchMove.x = touchMove.y = 0; knob.style.transform = ''; });
  canvas.addEventListener('touchstart', (e) => { const tt = e.touches[0]; mouse.x = tt.clientX; mouse.y = tt.clientY; mouse.l = true; audio.start(); });
  canvas.addEventListener('touchend', () => { mouse.l = false; });
}

// ------------------------------------------------------------------ frame
function loop(now: number) {
  (window as unknown as { __loop: boolean }).__loop = true;
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  frames++; if (now - fpsT > 1000) { fps = frames; frames = 0; fpsT = now; }
  const s = session;
  if (s) { try { frame(s, dt, now / 1000); } catch (err) { console.error(err); } }
  requestAnimationFrame(loop);
}

let lastHit = 0, stepT = 0;
function frame(s: Session, dt: number, t: number) {
  if (!s.ready) { s.update(dt); return; }
  const g = s.game;
  const p = g.players.get(s.me);
  // ---- input -> intents
  if (mode === 'adventure' && p && !(hud.win && hud.win !== 'map') && !hud.dialogNpc) {
    let sx = 0, sy = 0;
    if (keys.has('w') || keys.has('arrowup')) sy -= 1;
    if (keys.has('s') || keys.has('arrowdown')) sy += 1;
    if (keys.has('a') || keys.has('arrowleft')) sx -= 1;
    if (keys.has('d') || keys.has('arrowright')) sx += 1;
    sx += touchMove.x; sy += touchMove.y;
    let [dx, dy] = sx || sy ? screenToWorldDir(sx, sy) : [0, 0];
    let mag = Math.min(1, Math.hypot(sx, sy));
    if (mag > 0.1) goTo = null;
    else if (goTo) {
      const gp = goalPos(g);
      const reached = gp && (gp.r ? Math.hypot(gp.x - p.x, gp.y - p.y) <= gp.r : g.inReach(p, goTo.x, goTo.y, goTo.z, goTo.act === 'interact' ? 0.5 : -0.4));
      if (!gp) goTo = null;
      else if (!reached) {
        const dd = Math.hypot(gp.x - p.x, gp.y - p.y);
        goTo.stuck = dd > goTo.lastD - 0.01 ? goTo.stuck + dt : 0; goTo.lastD = Math.min(goTo.lastD, dd);
        if (goTo.stuck > 1.2) { hud.toast("Can't get there."); goTo = null; }
        else { dx = (gp.x - p.x) / dd; dy = (gp.y - p.y) / dd; mag = 1; }
      } else arrive(s, p);
    }
    s.send({ t: 'input', dx: dx * mag, dy: dy * mag, run: keys.has('shift'), jump: keys.has(' ') || (!!goTo && goTo.stuck > 0.3) });
    if (p.moving && p.onGround && !p.swimming) { stepT += dt * (p.running ? 1.6 : 1); if (stepT > 0.32) { stepT = 0; audio.sfx('step'); } }
  } else if (p && mode !== 'adventure') s.send({ t: 'input', dx: 0, dy: 0, run: false, jump: false });
  s.update(dt);
  // ---- camera
  let target = p ? { x: p.x, y: p.y, z: p.z } : { x: g.world.W / 2, y: g.world.D / 2, z: g.world.meta.sea };
  if (mode !== 'adventure') {
    const pan = 18 * dt * (keys.has('shift') ? 3 : 1);
    let sx = 0, sy = 0;
    if (keys.has('w')) sy -= 1; if (keys.has('s')) sy += 1; if (keys.has('a')) sx -= 1; if (keys.has('d')) sx += 1;
    if (sx || sy) { follow = null; const [dx, dy] = screenToWorldDir(sx, sy); cam.x += dx * pan; cam.y += dy * pan; }
    if (mode === 'spectator' && !follow && !sx && !sy && Math.floor(t) % 25 === 0 && g.creatures.length) { const c = g.creatures[Math.floor(Math.random() * g.creatures.length)]; if (c.hp > 0) follow = { kind: 'creature', id: c.id }; }
    const fc = follow?.kind === 'creature' ? g.creatures.find((c) => c.id === follow!.id && c.hp > 0) : null;
    target = fc ? { x: fc.x, y: fc.y, z: fc.z } : { x: cam.x, y: cam.y, z: g.world.groundAt(Math.floor(cam.x), Math.floor(cam.y)) + 1 };
    if (!cam.x && !cam.y) { cam.x = g.world.meta.spawn[0]; cam.y = g.world.meta.spawn[1]; }
  }
  const k = 1 - Math.pow(0.0005, dt);
  if (Math.abs(cam.x - target.x) > 30 || Math.abs(cam.y - target.y) > 30) { cam.x = target.x; cam.y = target.y; cam.z = target.z; }
  cam.x += (target.x - cam.x) * k; cam.y += (target.y - cam.y) * k; cam.z += (target.z - cam.z) * k;
  // ---- cut-away when underground / under a roof
  let cutZ: number | null = null;
  if (p && mode === 'adventure') {
    const px = Math.floor(p.x), py = Math.floor(p.y), pz = Math.floor(p.z + 0.1);
    let roofed = 0;
    for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [0, -1]]) for (let z = pz + 2; z < pz + 8; z++) if (g.world.solid(px + ox, py + oy, z)) { roofed++; break; }
    if (roofed >= 4) cutZ = pz + 2;
  }
  // ---- picking
  const m = bufMouse();
  hover = renderer.pick(g.world, m.x, m.y, cutZ);
  hoverEnt = null;
  let bestD = 14;
  for (const c of g.creatures) {
    if (c.hp <= 0) continue;
    const sc = renderer.toScreen(c.x, c.y, c.z + c.sp.size * 1.6);
    const d = Math.hypot(sc.sx - m.x, (sc.sy - m.y) * 0.8) - c.sp.size * 18;
    if (d < bestD) { bestD = d; hoverEnt = { kind: 'creature', c }; }
  }
  for (const n of g.realm?.npcs ?? []) {
    if (!n.body) continue;
    const sc = renderer.toScreen(n.body.x, n.body.y, n.body.z + 1);
    const d = Math.hypot(sc.sx - m.x, sc.sy - m.y) - 6;
    if (d < bestD) { bestD = d; hoverEnt = { kind: 'npc', n }; }
  }
  // ---- held mouse: mine / attack
  if (p && mouse.l && mode === 'adventure' && !hud.win && t - lastHit > 0.12) {
    lastHit = t;
    const ent = hoverEnt;
    const reachW = (g.heldItem(p)?.weapon?.reach ?? 1.3);
    if (ent && (ent.kind === 'creature' ? ent.c.tamedBy !== p.id : ent.n.body?.hostile || ent.n.civ !== p.civ)) {
      const ex = ent.kind === 'creature' ? ent.c.x : ent.n.body!.x, ey = ent.kind === 'creature' ? ent.c.y : ent.n.body!.y;
      const size = ent.kind === 'creature' ? ent.c.sp.size : 0.3;
      if (Math.hypot(ex - p.x, ey - p.y) > reachW + size + 0.2 && !g.heldItem(p)?.weapon?.ranged) setGoal('attack', 0, 0, 0, ent.kind === 'creature' ? ent.c.id : ent.n.id, undefined, ent.kind === 'npc');
      else s.send({ t: 'attack', face: Math.atan2(ey - p.y, ex - p.x) });
    } else if (hover && g.inReach(p, hover.x, hover.y, hover.z)) { goTo = null; s.send({ t: 'hit', x: hover.x, y: hover.y, z: hover.z }); }
    else if (hover && !goTo) setGoal('hit', hover.x, hover.y, hover.z);
    else if (!hover) s.send({ t: 'attack', face: aimFace(p) });
  }
  if (mouse.l && mode === 'god' && t - lastHit > 0.15) { lastHit = t; godTool(true); }
  if (mouse.l && mode === 'spectator' && hoverEnt?.kind === 'creature') follow = { kind: 'creature', id: hoverEnt.c.id };
  // ---- drawables
  const ds: Drawable[] = [];
  const view = (x: number, y: number) => Math.abs(x - cam.x) < 60 && Math.abs(y - cam.y) < 60;
  for (const o of g.players.values()) if (o.online && view(o.x, o.y)) ds.push(playerDrawable(atlas, o, o.id === s.me, g.t, spriteFor(o), o.mount !== null));
  for (const c of g.creatures) if (view(c.x, c.y)) ds.push(creatureDrawable(atlas, c, g.t, s.me, hoverEnt?.kind === 'creature' && hoverEnt.c === c));
  for (const n of g.realm?.npcs ?? []) if (n.body && view(n.body.x, n.body.y)) { const civ = g.realm!.civs[n.civ]; ds.push(npcDrawable(atlas, n, civ.sprite, g.t, civ.color, n.body.hostile)); }
  for (const d of g.drops) if (view(d.x, d.y)) ds.push(dropDrawable(atlas, d));
  for (const pr of g.projectiles) ds.push(projectileDrawable(pr));
  // ---- fx events from the simulation
  consumeFx(s, p);
  fx.step(dt);
  // ---- render
  const crack = p?.mine && !p.mine.key.startsWith('d') ? (() => { const [x, y, z] = p.mine!.key.split(',').map(Number); const b = BLOCKS[g.world.get(x, y, z)]; return { x, y, z, stage: Math.min(3, Math.floor(p.mine!.dmg / (b.hardness * 2.2) * 4)) }; })() : null;
  const shake = fx.shake > 0 ? { x: (Math.random() - 0.5) * fx.shake * 3, y: (Math.random() - 0.5) * fx.shake * 3 } : { x: 0, y: 0 };
  renderer.render(g.world, { x: cam.x + shake.x / 16, y: cam.y + shake.y / 16, z: cam.z, zoom: cam.zoom }, ds, {
    time: t, dayLight: g.daylight(), sunset: g.sunset(), cutZ, crack,
    cursor: hover && mode !== 'spectator' && (!p || g.inReach(p, hover.x, hover.y, hover.z)) && !hover.decor ? hover : null,
    highlightDecor: hover?.decor ? hover : null,
    focus: p && mode === 'adventure' ? p : null,
    weather: lowFx ? undefined : { rain: g.weather.rain, snow: g.weather.snow, fog: g.weather.fog, storm: g.weather.storm },
  });
  // fx overlay (into the low-res buffer, then re-present)
  fx.draw(renderer.b, renderer.ox, renderer.oy, atlas);
  renderer.ctx.drawImage(renderer.buf, 0, 0, renderer.vw, renderer.vh, 0, 0, renderer.vw * cam.zoom, renderer.vh * cam.zoom);
  // ---- HUD
  hud.update(hintText(s, p));
  const danger = p ? g.creatures.some((c) => c.hp > 0 && c.state === 'attack' && c.target === p.id) : false;
  const biome = p ? g.world.biomeAt(Math.floor(p.x), Math.floor(p.y)) : 'grassland';
  const boss = p ? g.creatures.some((c) => c.sp.boss && c.hp > 0 && Math.hypot(c.x - p.x, c.y - p.y) < 20) : false;
  let water = 0; if (p) for (let dy = -4; dy <= 4; dy += 2) for (let dx = -4; dx <= 4; dx += 2) if (g.world.liquid(Math.floor(p.x) + dx, Math.floor(p.y) + dy, g.world.surface(Math.floor(p.x) + dx, Math.floor(p.y) + dy))) water += 0.04;
  audio.update({ biome, night: g.daylight() < 0.2, rain: g.weather.rain, danger: danger ? 1 : 0, boss, war: !!g.realm?.war?.active, water, under: cutZ !== null });
  (window as unknown as { __stats: unknown }).__stats = { ...renderer.stats, fps, creatures: g.creatures.length, mode, day: g.day.toFixed(2) };
}

function consumeFx(s: Session, p: ReturnType<Session['game']['players']['get']>) {
  const g = s.game;
  if (fxSeen > g.fx.length) fxSeen = 0;
  for (; fxSeen < g.fx.length; fxSeen++) {
    const e = g.fx[fxSeen];
    const data = e.data as Record<string, unknown> | string | number | undefined;
    const mine = typeof data === 'object' && data && 'to' in data ? data.to === s.me : true;
    const near = p ? Math.hypot(e.x - p.x, e.y - p.y) < 30 : true;
    if (!near) continue;
    switch (e.kind) {
      case 'dig': fx.burst(e.x + 0.5, e.y + 0.5, e.z + 1, [String(data ?? '#8a5a38'), '#2a1a14'], 4, 1.5, 3, 0.5); audio.sfx('dig'); break;
      case 'break': fx.burst(e.x + 0.5, e.y + 0.5, e.z + 0.6, [String(data ?? '#8a5a38'), '#1b1220', '#c8a070'], 14, 2.5, 4, 0.8, 2); audio.sfx('break'); fx.shake = 0.6; break;
      case 'chop': fx.burst(e.x + 0.5, e.y + 0.5, e.z + 1, ['#8e5c30', '#c89058', '#4c8c34'], 5, 2, 3, 0.6); audio.sfx('chop'); break;
      case 'leaf': case 'pop': fx.burst(e.x + 0.5, e.y + 0.5, e.z + 0.5, ['#56a23a', '#86ba46', '#f0e0a0'], 6, 1.5, 3, 0.5); audio.sfx('leaf'); break;
      case 'fell': fx.burst(e.x + 0.5, e.y + 0.5, e.z + 2, ['#3c8434', '#549e3a', '#8e5c30'], 26, 3, 4, 1.1, 2); audio.sfx('fell'); fx.shake = 1; break;
      case 'place': fx.burst(e.x + 0.5, e.y + 0.5, e.z, ['#c8a070', '#f0e0c0'], 5, 1.5, 1, 0.4); break;
      case 'pickup': if (mine && typeof data === 'object' && data) { const d = data as { item: string; n: number }; fx.icon(e.x, e.y, e.z + 1, d.item, `+${d.n} ${ITEMS.get(d.item)?.name ?? d.item}`); audio.sfx('pickup'); } break;
      case 'dmg': fx.text(e.x, e.y, e.z, String(data), '#ffe060'); audio.sfx('hit'); break;
      case 'pdmg': if (mine) { const d = data as { n: number }; fx.text(e.x, e.y, e.z, '-' + d.n, '#ff5a4a'); audio.sfx('hurt'); fx.shake = 1.2; } break;
      case 'swing': if ((data as { hit: boolean })?.hit) fx.shake = Math.max(fx.shake, (data as { crit: boolean }).crit ? 1.2 : 0.4); audio.sfx('swing'); break;
      case 'craft': fx.burst(e.x, e.y, e.z, ['#ffe080', '#fff4c0'], 10, 1.5, 3, 0.7); break;
      case 'eat': fx.burst(e.x, e.y, e.z, ['#e8c8a0', '#c04030'], 6, 1, 2, 0.4); break;
      case 'heart': fx.text(e.x, e.y, e.z, '♥', '#ff70a0', 1.2); audio.sfx('heart'); break;
      case 'tamed': fx.burst(e.x, e.y, e.z, ['#ff70a0', '#ffe080', '#ffffff'], 30, 2.5, 4, 1.4, 2); fx.text(e.x, e.y, e.z + 0.5, 'TAMED!', '#ffb0d0', 2); audio.sfx('tamed'); break;
      case 'levelup': case 'classup': case 'secret': case 'quest': if (mine) { const d = data as { text: string }; fx.text(e.x, e.y, e.z, d.text, e.kind === 'secret' ? '#c0a0ff' : '#ffe080', 2.2); fx.burst(e.x, e.y, e.z - 1, ['#ffe080', '#fff4c0', '#f0a020'], 24, 2, 5, 1.2, 2); audio.sfx('levelup'); if (e.kind !== 'levelup') hud.banner(d.text, ''); } break;
      case 'toast': if (mine) hud.toast((data as { text: string }).text); break;
      case 'clink': audio.sfx('deny'); break;
      case 'splash': fx.burst(e.x, e.y, e.z + 1, ['#a8e0ee', '#e4f8ff'], 10, 1.5, 3, 0.5); break;
      case 'roar': fx.shake = 3; audio.sfx('roar'); break;
      case 'block': fx.burst(e.x, e.y, e.z + 0.5, ['#ffffff', '#c0c8ff'], 8, 2, 2, 0.3); break;
      case 'telegraph': for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; fx.add({ x: e.x + Math.cos(a) * 1.6, y: e.y + Math.sin(a) * 1.6, z: e.z + 0.1, life: 1, col: '#ff4020', grav: 0, size: 2 }); } break;
    }
  }
}

function hintText(s: Session, p: ReturnType<Session['game']['players']['get']>): string {
  const g = s.game;
  if (mode === 'spectator') return `<div><b>Spectator</b> — the world lives on its own</div><div><kbd>WASD</kbd>pan <kbd>Click</kbd>follow a creature <kbd>Tab</kbd>mode</div>`;
  if (mode === 'civ') return `<div><b>Civilization mode</b></div><div><kbd>WASD</kbd>pan <kbd>C</kbd>council & clans <kbd>Tab</kbd>mode</div>`;
  if (mode === 'god') return `<div><b>God mode</b> (sandbox)</div><div><kbd>LMB</kbd>apply <kbd>RMB</kbd>lower/erase</div><div>Tools: terrain · paint · spawn · tree · water</div>`;
  if (!p) return '';
  if (p.hp <= 0) return '<div><b>You died.</b> Respawning at your bed or camp…</div>';
  const st = p.inv[p.sel]; const d = st ? item(st.id) : null;
  const lines: string[] = [];
  if (hoverEnt?.kind === 'creature') {
    const c = hoverEnt.c;
    lines.push(`<div><b>${c.name ?? c.sp.name}</b> <span class="small">${c.sp.temper}${c.age < c.sp.adultDays ? ', young' : ''}</span></div>`);
    if (c.tamedBy === p.id) lines.push('<div><kbd>RMB</kbd>orders <kbd>R</kbd>ride</div>');
    else lines.push(`<div><kbd>LMB</kbd>attack <kbd>RMB</kbd>${c.sp.tame === 'none' ? 'cannot be tamed' : `feed (${c.sp.foods.map((f) => item(f).name).slice(0, 2).join('/')})`}</div>`);
  } else if (hoverEnt?.kind === 'npc') {
    const n = hoverEnt.n; const civ = g.realm!.civs[n.civ];
    lines.push(`<div><b style="color:${civ.color}">${n.name}</b> <span class="small">${civ.adj} ${n.job}</span></div><div>${n.body?.hostile ? '<kbd>LMB</kbd>fight!' : '<kbd>RMB</kbd>talk'}</div>`);
  } else if (hover) {
    const dec = g.world.decorAt(hover.x, hover.y, hover.z + 1) || (hover.decor ? g.world.decorAt(hover.x, hover.y, hover.z) : 0);
    const name = dec ? DECOR[dec].label : BLOCKS[g.world.get(hover.x, hover.y, hover.z)].label;
    lines.push(`<div><b>${name}</b></div>`);
    if (!g.inReach(p, hover.x, hover.y, hover.z)) lines.push('<div class="small" style="color:#ffd08a">too far — click to walk there</div>');
    const ownerC = dec ? g.realm?.ownerAt(hover.x, hover.y, g.world.decorAt(hover.x, hover.y, hover.z + 1) ? hover.z + 1 : hover.z) ?? -1 : -1;
    if (ownerC >= 0) lines.push(`<div class="small" style="color:${g.realm!.civs[ownerC].color}">${ownerC === p.civ ? 'Your clan\'s structure' : g.realm!.civs[ownerC].name + ' structure — destroying it angers them'}</div>`);
    else if (dec && DECOR[dec].harvest) lines.push(`<div><kbd>LMB</kbd>${DECOR[dec].harvest!.tool === 'axe' ? 'chop' : DECOR[dec].harvest!.tool === 'pick' ? 'break' : 'gather'}</div>`);
    else lines.push(`<div><kbd>LMB</kbd>${BLOCKS[g.world.get(hover.x, hover.y, hover.z)].tool === 'axe' ? 'chop' : 'dig'}</div>`);
    if (d?.places) lines.push(`<div><kbd>RMB</kbd>place ${d.name}</div>`);
    else if (d?.food) lines.push(`<div><kbd>RMB</kbd>eat ${d.name}</div>`);
  }
  const acts = p.prog.learned.filter((id) => nodeById.get(id)?.active).slice(0, 2);
  acts.forEach((id, i) => { const cd = Math.max(0, Math.ceil((p.buffs['cd_' + id] ?? 0) - g.t)); lines.push(`<div><kbd>${i ? 'X' : 'V'}</kbd>${nodeById.get(id)!.name.replace(' (active)', '')}${cd ? ` <span class="small">${cd}s</span>` : ' ✓'}</div>`); });
  lines.push(`<div class="small"><kbd>E</kbd>bag <kbd>K</kbd>skills <kbd>C</kbd>clans <kbd>H</kbd>help · ${fps} fps</div>`);
  return lines.join('');
}

void iso; void godSel;
boot();
