// Automated playtest: drives the real game through the same intents the UI sends, checks results,
// and captures screenshots for the visual gallery (reports/gallery/*.png, reports/playtest.json).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.URL ?? 'http://localhost:5173/';
mkdirSync('reports/gallery', { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, info }); console.log(ok ? 'PASS' : 'FAIL', name, info); };
const shot = async (n) => { await page.waitForTimeout(700); await page.screenshot({ path: `reports/gallery/${n}.png` }); };
await page.goto(base + '?quick&seed=3&size=160&hour=9');
await page.waitForFunction(() => window.__session?.ready, null, { timeout: 60000 });
await page.waitForTimeout(1500);
const E = (fn, arg) => page.evaluate(fn, arg);
await shot('01-jungle-start');

// movement through keyboard
const p0 = await E(() => { const p = window.__session.game.players.get('local'); return [p.x, p.y]; });
await page.keyboard.down('d'); await page.waitForTimeout(700); await page.keyboard.up('d');
const p1 = await E(() => { const p = window.__session.game.players.get('local'); return [p.x, p.y]; });
check('keyboard movement', Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 0.8, JSON.stringify([p0, p1]));

// chop the nearest tree (walk there by placing the player beside it, then send real hit intents)
const chop = await E(async () => {
  const s = window.__session, g = s.game, p = g.players.get('local'), w = g.world;
  let best = null, bd = 1e9;
  for (let y = Math.floor(p.y) - 20; y < p.y + 20; y++) for (let x = Math.floor(p.x) - 20; x < p.x + 20; x++) {
    const z = w.surface(x, y) + 1, d = w.decorAt(x, y, z);
    if (d && ['jungle_tree', 'fern_tree', 'broadleaf', 'conifer', 'palm'].includes(window.__content?.DECOR?.[d]?.name ?? (g.world.decorDef?.(x, y)?.name))) {}
    if (d) { const name = (await import('/src/sim/content.ts')).DECOR[d].name; if (['jungle_tree', 'fern_tree', 'broadleaf', 'conifer', 'palm'].includes(name)) { const dd = Math.hypot(x - p.x, y - p.y); if (dd < bd) { bd = dd; best = [x, y, z]; } } }
  }
  if (!best) return { ok: false };
  const [x, y, z] = best;
  p.x = x + 1.5; p.y = y + 0.5; p.z = w.groundAt(x + 1, y) + 1;
  const before = p.inv.reduce((t, s) => t + (s?.id === 'wood' ? s.n : 0), 0);
  for (let i = 0; i < 40 && w.decorAt(x, y, z); i++) { s.send({ t: 'hit', x, y, z }); await new Promise((r) => setTimeout(r, 260)); }
  const after = p.inv.reduce((t, s) => t + (s?.id === 'wood' ? s.n : 0), 0);
  return { ok: after > before, before, after };
});
check('chop tree gives wood', chop.ok, JSON.stringify(chop));
await shot('02-after-chop');

// dig a block and place it back
const dig = await E(async () => {
  const s = window.__session, g = s.game, p = g.players.get('local'), w = g.world;
  const inv = await import('/src/sim/inventory.ts');
  const { BLOCKS } = await import('/src/sim/content.ts');
  let x = Math.floor(p.x) + 2, y = Math.floor(p.y), z = w.groundAt(x, y);
  for (let k = 0; k < 8; k++) { let wet = false; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (BLOCKS[w.get(x + a, y + b, z)].liquid || BLOCKS[w.get(x + a, y + b, z + 1)].liquid) wet = true; if (!wet) break; x += 3; z = w.groundAt(x, y); }
  p.x = x - 1.5; p.y = y + 0.5; p.z = w.groundAt(Math.floor(p.x), y) + 1;
  const id0 = w.get(x, y, z);
  const drop = BLOCKS[id0].drops[0]?.[0];
  const had = inv.count(p.inv, drop);
  for (let i = 0; i < 30 && w.get(x, y, z) === id0; i++) { s.send({ t: 'hit', x, y, z }); await new Promise((r) => setTimeout(r, 240)); }
  const removed = w.get(x, y, z) === 0 && inv.count(p.inv, drop) > had;
  const slot = p.inv.findIndex((st) => st && st.id === drop);
  await new Promise((r) => setTimeout(r, 300));
  s.send({ t: 'place', x, y, z, slot });
  await new Promise((r) => setTimeout(r, 100));
  return { removed, placedBack: w.get(x, y, z) !== 0 && inv.count(p.inv, drop) === had, slot, drop };
});
check('dig block', dig.removed, JSON.stringify(dig));
check('place block', dig.placedBack, JSON.stringify(dig));

// craft: stick from wood, then a workbench (gather stone first via the inventory to keep the test short)
const craft = await E(async () => {
  const s = window.__session, p = s.game.players.get('local');
  const inv = await import('/src/sim/inventory.ts');
  inv.add(p.inv, 'stone', 4); inv.add(p.inv, 'wood', 8);
  s.send({ t: 'craft', recipe: 'stick', n: 1 });
  s.send({ t: 'craft', recipe: 'workbench', n: 1 });
  return { sticks: inv.count(p.inv, 'stick'), bench: inv.count(p.inv, 'workbench') };
});
check('craft sticks', craft.sticks >= 2, JSON.stringify(craft));
check('craft workbench', craft.bench === 1, JSON.stringify(craft));
// place the workbench, then craft at it
const station = await E(async () => {
  const s = window.__session, g = s.game, p = g.players.get('local'), w = g.world;
  const x = Math.floor(p.x) - 1, y = Math.floor(p.y) + 1, z = w.groundAt(x, y) + 1;
  for (let k = 0; k < 3; k++) if (w.get(x, y, z + k)) w.set(x, y, z + k, 0);
  s.send({ t: 'place', x, y, z, slot: p.inv.findIndex((st) => st?.id === 'workbench') });
  await new Promise((r) => setTimeout(r, 200));
  const inv = await import('/src/sim/inventory.ts'); inv.add(p.inv, 'bone', 1); inv.add(p.inv, 'fiber', 3);
  s.send({ t: 'craft', recipe: 'stone_shovel', n: 1 });
  return { near: g.nearStation(p, 'workbench'), shovel: inv.count(p.inv, 'stone_shovel') };
});
check('workbench station crafting', station.near && station.shovel === 1, JSON.stringify(station));

// eat
await page.waitForTimeout(700);
const eat = await E(() => { const s = window.__session, p = s.game.players.get('local'); p.hunger = 50; const i = p.inv.findIndex((st) => st?.id === 'berries'); s.send({ t: 'use', slot: i }); return p.hunger; });
check('eating restores hunger', eat > 50, String(eat));

// taming a compy with meat
const tame = await E(async () => {
  const s = window.__session, g = s.game, p = g.players.get('local');
  const { spawnCreature } = await import('/src/sim/creatures.ts'); const { speciesById } = await import('/src/sim/species.ts'); const inv = await import('/src/sim/inventory.ts');
  const c = spawnCreature(g, speciesById.get('compy'), p.x + 1, p.y, p.z, true); c.temperOverride = 'passive';
  inv.add(p.inv, 'raw_meat', 5);
  for (let i = 0; i < 5 && !c.tamedBy; i++) { p.sel = p.inv.findIndex((st) => st?.id === 'raw_meat'); c.x = p.x + 1; c.y = p.y; s.send({ t: 'tame', target: c.id }); await new Promise((r) => setTimeout(r, 120)); }
  return { tamed: c.tamedBy === 'local', name: c.name, trust: c.trust };
});
check('taming by feeding', tame.tamed, JSON.stringify(tame));
await shot('03-tamed');

// combat: kill a hostile raptor
const fight = await E(async () => {
  const s = window.__session, g = s.game, p = g.players.get('local');
  const { spawnCreature } = await import('/src/sim/creatures.ts'); const { speciesById } = await import('/src/sim/species.ts');
  const c = spawnCreature(g, speciesById.get('raptor'), p.x + 1.2, p.y, p.z, true);
  p.sel = p.inv.findIndex((st) => st?.id === 'flint_spear'); p.hp = 100;
  for (let i = 0; i < 60 && c.hp > 0; i++) { c.x = p.x + 1.2; c.y = p.y; s.send({ t: 'attack', face: 0 }); await new Promise((r) => setTimeout(r, 140)); if (p.hp < 30) p.hp = 100; }
  return { dead: c.hp <= 0, hp: c.hp, hunting: p.prog.xp.hunting ?? 0 };
});
check('melee combat kills a raptor', fight.dead, JSON.stringify(fight));

// skills: progression has levels and the skill window opens
await page.keyboard.press('k'); await shot('04-skills');
const skillsOpen = await E(() => !document.getElementById('window').classList.contains('hidden'));
check('skills window', skillsOpen);
await page.keyboard.press('Escape');
await page.keyboard.press('e'); await shot('05-inventory'); await page.keyboard.press('Escape');
await page.keyboard.press('c'); await shot('06-civilization'); await page.keyboard.press('Escape');
await page.keyboard.press('j'); await shot('07-chronicle'); await page.keyboard.press('Escape');
await page.keyboard.press('m'); await shot('08-map'); await page.keyboard.press('Escape');

// dig down into the ground: cut-away view
await E(() => { const s = window.__session, g = s.game, p = g.players.get('local'), w = g.world; const x = Math.floor(p.x), y = Math.floor(p.y); for (let dz = 0; dz < 6; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) w.set(x + dx, y + dy, Math.floor(p.z) - 1 - dz, 0); p.z -= 6; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (Math.abs(dx) === 3 || Math.abs(dy) === 3) {} });
await shot('09-underground');

// night + weather
await E(() => { const g = window.__session.game; const p = g.players.get('local'); p.z = g.world.groundAt(Math.floor(p.x) + 6, Math.floor(p.y)) + 1; p.x += 6; g.t = g.cfg.dayLengthSec * (Math.floor(g.day) + 1 + 22 / 24); g.weather.kind = 'clear'; });
await shot('10-night');
await E(() => { const g = window.__session.game; g.t = g.cfg.dayLengthSec * (Math.floor(g.day) + 0.55); g.weather.kind = 'storm'; g.weather.until = g.t + 999; g.weather.rain = 1; g.weather.storm = 1; });
await shot('11-storm');

// save + load round trip
const saved = await E(async () => { const s = window.__session; await s.save(); return s.slot; });
const reload = await E(async (slot) => { const { LocalSession } = await import('/src/client/session.ts'); const ls = await LocalSession.load(slot); return { ok: !!ls, wood: ls.game.players.get('local').inv.some((st) => st?.id === 'workbench' || st?.id === 'wood'), creatures: ls.game.creatures.length, npcs: ls.game.realm.npcs.length }; }, saved);
check('save and load', reload.ok && reload.npcs > 0, JSON.stringify(reload));

// simulation keeps running: let it run a bit and confirm fps
const stats = await E(() => window.__stats);
check('frame rate (software GPU)', stats.fps >= 15, JSON.stringify(stats));
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
writeFileSync('reports/playtest.json', JSON.stringify({ when: new Date().toISOString(), results, errors }, null, 1));
await browser.close();
console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
