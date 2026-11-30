// Screenshots of wildlife in the world (demo build). Usage: npm run build:demo && node scripts/animal-shots.mjs
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.goto('file://' + resolve('reports/demo/index.html'));
await p.waitForFunction(() => window.__aiworld?.ready(), null, { timeout: 30000 });
await p.evaluate(() => {
  const c = window.__aiworld.client;
  c.newWorld('Wild', { seed: 'wild-1', width: 256, height: 256 });
});
await p.waitForTimeout(1500);
await p.addStyleTag({ content: '.toolbar,.feed,.minimap-wrap,.toasts,.inspector{display:none!important}' });
// find an open grassy/forest-edge spot and release a mix of animals there
const spot = await p.evaluate(() => {
  const { client } = window.__aiworld;
  const g = client.grid, reg = client.registry;
  for (let r = 0; r < 120; r += 2) for (let a = 0; a < 24; a++) {
    const x = Math.round(128 + Math.cos(a) * r), y = Math.round(128 + Math.sin(a) * r);
    if (!g.inBounds(x, y)) continue;
    const ok = (dx, dy) => { const b = reg.biomes[g.layers.biome[g.idx(x + dx, y + dy)]]; return b.kind === 'land' && (b.style === 'grass' || b.style === 'savanna'); };
    let good = true;
    for (let dy = -4; dy <= 4 && good; dy += 2) for (let dx = -6; dx <= 6 && good; dx += 2) if (!ok(dx, dy)) good = false;
    if (good) return { x, y };
  }
  return { x: 128, y: 128 };
});
await p.evaluate((s) => {
  const c = window.__aiworld.client;
  for (const [sp, dx, dy, n] of [['deer', -4, -2, 4], ['bison', 4, 2, 3], ['sheep', -3, 3, 4], ['rabbit', 1, -3, 3], ['wolf', 6, -3, 2], ['bear', -6, 2, 1], ['fox', 2, 4, 1], ['boar', 7, 4, 2]])
    c.send({ type: 'spawn', species: sp, x: s.x + dx, y: s.y + dy, count: n });
  c.state.meta.tick = Math.round(1 * 10 * 240 + 0.15 * 240); // summer morning
}, spot);
const shot = async (name, tilePx, waitMs = 2500) => {
  await p.evaluate(({ s, tilePx }) => window.__aiworld.view.centerOnTile(s.x, s.y, tilePx), { s: spot, tilePx });
  await p.waitForTimeout(waitMs);
  await p.screenshot({ path: `reports/screenshots/${name}.png` });
};
await shot('animals-close', 44, 3000);
await shot('animals-mid', 20);
console.log('spot', spot, 'fauna', await p.evaluate(() => window.__aiworld.client.fauna?.count), 'errors', errors);
await b.close();
