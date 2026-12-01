// Visual review helper: renders the in-browser demo at several zoom levels and
// seasons and saves screenshots to reports/screenshots/art-*.png.
// Usage: npm run build:demo && node scripts/art-shots.mjs [seed]
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const seed = process.argv[2] ?? 'phone-demo-1';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
p.on('pageerror', (e) => errors.push(e.stack.split('\n').slice(0,4).join(' | ')));
p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.text().slice(0, 600)));
await p.goto('file://' + resolve('reports/demo/index.html'));
await p.waitForFunction(() => window.__aiworld?.ready(), null, { timeout: 30000 });
await p.evaluate((seed) => {
  const c = window.__aiworld.client;
  c.newWorld('Art', { seed, width: 256, height: 256 });
  c.send({ type: 'setPaused', paused: true });
}, seed);
await p.waitForTimeout(1500);
await p.addStyleTag({ content: '.toolbar,.feed,.minimap-wrap,.toasts,.inspector{display:none!important}' });
const target = await p.evaluate(() => {
  const { client } = window.__aiworld;
  const g = client.grid;
  const reg = client.registry;
  // find a coast with forest and mountains nearby: score tiles by biome variety in a 20-tile window
  let best = { x: g.width / 2, y: g.height / 2, s: -1 };
  for (let y = 20; y < g.height - 20; y += 6) for (let x = 20; x < g.width - 20; x += 6) {
    const set = new Set();
    for (let dy = -10; dy <= 10; dy += 3) for (let dx = -14; dx <= 14; dx += 3) set.add(reg.biomes[g.layers.biome[g.idx(x + dx, y + dy)]].style);
    if (set.size > best.s) best = { x, y, s: set.size };
  }
  return best;
});
const shot = async (name, tilePx, season) => {
  await p.evaluate(({ t, tilePx, season }) => {
    const v = window.__aiworld.view;
    const c = window.__aiworld.client;
    if (season !== undefined) c.state.meta.tick = Math.round((season * 10 + 5) * 240 + 0.15 * 240);
    if (tilePx) v.centerOnTile(t.x, t.y, tilePx);
    else v.fitWorld();
  }, { t: target, tilePx, season });
  await p.waitForTimeout(2500);
  await p.screenshot({ path: `reports/screenshots/art-${name}.png` });
};
await shot('far', 0, 1);
await shot('mid', 3, 1);
await shot('detail', 16, 1);
await shot('close', 32, 1);
await shot('autumn', 16, 2);
await shot('winter', 16, 3);
console.log('target', target, 'errors', [...new Set(errors)].slice(0, 6));
await b.close();
