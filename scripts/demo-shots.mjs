// Automated walkthrough of the in-browser demo with screenshots (reports/screenshots/adv-*.png).
// Usage: npm run build:demo && node scripts/demo-shots.mjs [--phone]
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const phone = process.argv.includes('--phone');
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = phone ? await b.newContext({ ...devices['Pixel 7'] }) : await b.newContext({ viewport: { width: 1280, height: 800 } });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
await p.goto('file://' + resolve('reports/demo/index.html'));
const pre = phone ? 'adv-phone' : 'adv';
await p.waitForSelector('#char-start', { timeout: 30000 });
await p.screenshot({ path: `reports/screenshots/${pre}-creator.png` });
await p.fill('#char-name', 'Ada');
await p.click('#char-start');
await p.waitForFunction(() => window.__aiworld?.getState().myId && window.__aiworld.getState().stats?.chunks > 0, null, { timeout: 30000 });
await p.waitForTimeout(2500);
await p.screenshot({ path: `reports/screenshots/${pre}-start.png` });
const res = {};
// walk right for a second
await p.evaluate(() => { window.__aiworld.view.controls.right = true; });
await p.waitForTimeout(1200);
await p.evaluate(() => { window.__aiworld.view.controls.right = false; });
res.walked = await p.evaluate(() => window.__aiworld.getState().body);
// find the nearest tree and rock and act on them via the game core (aim + use)
const r = await p.evaluate(async () => {
  const { client, view } = window.__aiworld;
  const g = client.game;
  const me = g.players.get(client.state.myId);
  const w = client.world;
  const reg = client.registry;
  const out = {};
  // chop the nearest tree: teleport next to it for the test
  let tree = null;
  for (let r = 1; r < 40 && !tree; r++) for (let dy = -r; dy <= r && !tree; dy++) for (let dx = -r; dx <= r && !tree; dx++) {
    const x = Math.floor(me.x) + dx, y = Math.floor(me.y) + dy;
    if (w.inBounds(x, y, 0) && reg.blocks[w.block[w.idx(x, y, 0)]].style === 'tree' && !reg.solid[w.block[w.idx(x, y + 1, 0)]] && !w.liquid[w.idx(x, y + 1, 0)]) tree = { x, y };
  }
  if (tree) {
    me.x = tree.x + 0.5; me.y = tree.y + 1.5; view.me.x = me.x; view.me.y = me.y;
    me.selected = me.inventory.findIndex((s) => s && reg.items[s.item].id === 'stone_axe');
    for (let k = 0; k < 12 && w.block[w.idx(tree.x, tree.y, 0)]; k++) { g.now += 500; g.act(me.id, { type: 'use', x: tree.x, y: tree.y }); }
    out.treeChopped = !w.block[w.idx(tree.x, tree.y, 0)];
  }
  // place a workbench and a torch next to the player
  g.now += 1000;
  me.selected = me.inventory.findIndex((s) => s && reg.items[s.item].id === 'workbench');
  out.bench = g.act(me.id, { type: 'use', x: Math.floor(me.x) + 1, y: Math.floor(me.y) }).ok;
  me.selected = me.inventory.findIndex((s) => s && reg.items[s.item].id === 'torch');
  g.act(me.id, { type: 'use', x: Math.floor(me.x) - 1, y: Math.floor(me.y) });
  out.craft = g.act(me.id, { type: 'craft', recipe: 'wooden_pickaxe' });
  me.selected = 0;
  me.rev++;
  return out;
});
Object.assign(res, r);
await p.waitForTimeout(1500);
await p.screenshot({ path: `reports/screenshots/${pre}-chop.png` });
// evening shot
await p.evaluate(() => { const m = window.__aiworld.client.state.meta; m.tick = Math.round(240 * 0.55); });
await p.waitForTimeout(1500);
await p.screenshot({ path: `reports/screenshots/${pre}-dusk.png` });
await p.evaluate(() => { const m = window.__aiworld.client.state.meta; m.tick = Math.round(240 * 1.05); });
// dig down with a ladder and go below
res.down = await p.evaluate(() => {
  const { client, view } = window.__aiworld;
  const g = client.game;
  const me = g.players.get(client.state.myId);
  const reg = client.registry;
  const w = client.world;
  me.selected = me.inventory.findIndex((s) => s && reg.items[s.item].id === 'ladder');
  let spot = null;
  for (const [dx, dy] of [[0, 1], [1, 1], [-1, 1], [0, -1], [1, 0], [-1, 0]]) {
    const x = Math.floor(me.x) + dx, y = Math.floor(me.y) + dy;
    if (!w.block[w.idx(x, y, 0)] && !w.liquid[w.idx(x, y, 0)]) { spot = { x, y }; break; }
  }
  if (!spot) return 'no spot';
  const a = g.act(me.id, { type: 'use', x: spot.x, y: spot.y });
  const b = g.act(me.id, { type: 'interact', x: spot.x, y: spot.y });
  me.selected = me.inventory.findIndex((s) => s && reg.items[s.item].id === 'torch');
  // light the cave a little
  for (const [dx, dy] of [[2, 1], [-2, 1]]) g.act(me.id, { type: 'use', x: Math.floor(me.x) + dx, y: Math.floor(me.y) + dy });
  me.selected = 0;
  void view;
  return { placed: a, went: b, z: me.z };
});
await p.waitForTimeout(2500);
await p.screenshot({ path: `reports/screenshots/${pre}-cave.png` });
// world map
await p.evaluate(() => { const { client } = window.__aiworld; const g = client.game; g.act(client.state.myId, { type: 'interact', x: Math.floor(g.players.get(client.state.myId).x), y: Math.floor(g.players.get(client.state.myId).y) - 1 }); });
await p.keyboard.press('m');
await p.waitForTimeout(2500);
await p.screenshot({ path: `reports/screenshots/${pre}-map.png` });
await p.keyboard.press('m');
await p.keyboard.press('e');
await p.waitForTimeout(800);
await p.screenshot({ path: `reports/screenshots/${pre}-inventory.png` });
console.log(JSON.stringify(res), 'errors', errors.slice(0, 5));
await b.close();
