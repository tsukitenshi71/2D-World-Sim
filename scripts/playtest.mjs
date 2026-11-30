// Automated playtest: starts a throwaway host, opens the game, widget and
// dashboard in headless Chromium (desktop + phone), runs in-page self-tests,
// performs terrain edits and writes screenshots + a JSON report to reports/.
// Usage: npm run build && npm run playtest
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

// Playwright is optional (developer tool). Install with: npm i -D playwright && npx playwright install chromium
let chromium, devices;
try {
  ({ chromium, devices } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

const PORT = 4300 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = mkdtempSync(join(tmpdir(), 'aiworld-playtest-'));
const shots = 'reports/screenshots';
mkdirSync(shots, { recursive: true });
const report = { startedAt: new Date().toISOString(), checks: {}, errors: [], screenshots: [] };
const check = (name, pass, detail) => {
  report.checks[name] = { pass: !!pass, detail };
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/main.ts'], {
  env: { ...process.env, AIWORLD_DATA_DIR: dataDir, AIWORLD_PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));

async function waitFor(fn, ms, label) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

let browser;
try {
  await waitFor(async () => (await fetch(`${BASE}/api/status`)).ok && (await (await fetch(`${BASE}/api/status`)).json()).world, 60000, 'host');
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

  // ---------------------------------------------------------------- desktop game
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => report.errors.push(`game: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && report.errors.push(`game console: ${m.text()}`));
  await page.goto(BASE);
  await page.waitForFunction(() => window.__aiworld?.ready(), null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  const self = await page.evaluate(() => window.__aiworld.runSelfTests());
  for (const [k, v] of Object.entries(self)) check(`game.${k}`, v.pass, v.detail);
  await page.screenshot({ path: `${shots}/game-overview.png` });
  report.screenshots.push('game-overview.png');

  // Zoom into land near the centre for the pixel-art view.
  const landTile = await page.evaluate(() => {
    const { client } = window.__aiworld;
    const g = client.grid;
    const reg = client.registry;
    let best = null;
    for (let r = 0; r < g.width / 2 && !best; r += 4) {
      for (let a = 0; a < 16 && !best; a++) {
        const x = Math.round(g.width / 2 + Math.cos(a) * r);
        const y = Math.round(g.height / 2 + Math.sin(a) * r);
        if (!g.inBounds(x, y)) continue;
        const i = g.idx(x, y);
        if (!reg.isWater(g.layers.biome[i]) && reg.biomes[g.layers.biome[i]].id !== 'beach') best = { x, y };
      }
    }
    return best;
  });
  check('game.foundLand', !!landTile, JSON.stringify(landTile));
  await page.evaluate((t) => window.__aiworld.view.centerOnTile(t.x, t.y, 24), landTile);
  await page.waitForTimeout(1500);
  const detail = await page.evaluate(() => window.__aiworld.getState().stats);
  check('game.detailChunksRendered', detail.detailChunks > 0, `${detail.detailChunks} chunks, ${detail.fps} fps`);
  await page.screenshot({ path: `${shots}/game-detail.png` });
  report.screenshots.push('game-detail.png');

  // Inspect a tile by clicking the centre.
  await page.mouse.click(720, 450);
  await page.waitForSelector('.inspector', { timeout: 5000 });
  check('game.inspectorOpens', true);

  // Raise terrain with the tool and verify the server applied it.
  const before = await page.evaluate((t) => window.__aiworld.client.grid.layers.height[window.__aiworld.client.grid.idx(t.x, t.y)], landTile);
  await page.keyboard.press('2');
  await page.mouse.move(720, 450);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.move(760, 470, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction(({ t, before }) => { const g = window.__aiworld.client.grid; return g.layers.height[g.idx(t.x, t.y)] > before; }, { t: landTile, before }, { timeout: 30000 }).catch(() => {});
  const after = await page.evaluate((t) => window.__aiworld.client.grid.layers.height[window.__aiworld.client.grid.idx(t.x, t.y)], landTile);
  check('game.raiseTerrain', after > before, `height ${before} → ${after}`);
  const undoEnabled = await page.isEnabled('button:has-text("Undo")');
  check('game.undoAvailable', undoEnabled);
  await page.click('button:has-text("Undo")');
  const undone = await page
    .waitForFunction(({ t, before }) => { const g = window.__aiworld.client.grid; const h = g.layers.height[g.idx(t.x, t.y)]; return h === before ? h : false; }, { t: landTile, before }, { timeout: 30000 })
    .then((h) => h.jsonValue())
    .catch(() => page.evaluate((t) => window.__aiworld.client.grid.layers.height[window.__aiworld.client.grid.idx(t.x, t.y)], landTile));
  check('game.undoRestores', undone === before, `height after undo ${undone}`);

  // Paint a lake of ocean then screenshot the edited land.
  await page.keyboard.press('6');
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${shots}/game-paint-tool.png` });
  report.screenshots.push('game-paint-tool.png');

  // Speed + pause controls.
  await page.click('.topbar .speed button:has-text("10×")');
  await page.waitForTimeout(1500);
  const sim = await page.evaluate(() => window.__aiworld.getState().sim);
  check('game.speedChange', sim.speed === 10 && !sim.paused, `speed ${sim.speed}`);

  // World manager opens.
  await page.click('.world-name');
  await page.waitForSelector('.world-card', { timeout: 5000 });
  await page.screenshot({ path: `${shots}/game-worlds.png` });
  report.screenshots.push('game-worlds.png');
  check('game.worldManager', true);
  await page.keyboard.press('Escape');

  // ------------------------------------------------------------------ widget
  const wctx = await browser.newContext({ viewport: { width: 360, height: 560 }, deviceScaleFactor: 1 });
  const wpage = await wctx.newPage();
  wpage.on('pageerror', (e) => report.errors.push(`widget: ${e.message}`));
  await wpage.goto(`${BASE}/widget`);
  await wpage.waitForFunction(() => window.__aiworld?.ready(), null, { timeout: 30000 });
  await wpage.waitForTimeout(1200);
  await wpage.screenshot({ path: `${shots}/widget.png` });
  report.screenshots.push('widget.png');
  check('widget.loads', true);

  // --------------------------------------------------------------- dashboard
  const dctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const dpage = await dctx.newPage();
  dpage.on('pageerror', (e) => report.errors.push(`dashboard: ${e.message}`));
  await dpage.goto(`${BASE}/dashboard`);
  await dpage.waitForFunction(() => window.__aiworld?.ready(), null, { timeout: 30000 });
  await dpage.waitForTimeout(4500);
  await dpage.screenshot({ path: `${shots}/dashboard.png`, fullPage: true });
  report.screenshots.push('dashboard.png');
  check('dashboard.biomeBars', (await dpage.locator('.bars li').count()) > 5);

  // --------------------------------------------------------------- phone
  const mctx = await browser.newContext({ ...devices['Pixel 7'] });
  const mpage = await mctx.newPage();
  mpage.on('pageerror', (e) => report.errors.push(`mobile: ${e.message}`));
  await mpage.goto(BASE);
  await mpage.waitForFunction(() => window.__aiworld?.ready(), null, { timeout: 30000 });
  await mpage.waitForTimeout(1500);
  await mpage.screenshot({ path: `${shots}/mobile-game.png` });
  report.screenshots.push('mobile-game.png');
  const overflow = await mpage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check('mobile.noHorizontalOverflow', !overflow);

  // Presence: four views connected.
  const status = await (await fetch(`${BASE}/api/status`)).json();
  check('host.multipleClients', status.clients.length >= 4, `${status.clients.length} clients`);
  check('host.ticking', status.sim.tick > 0, `tick ${status.sim.tick}, ${status.sim.tps} tps`);
  check('noPageErrors', report.errors.length === 0, report.errors.slice(0, 5).join(' | '));
} catch (e) {
  check('playtest.completed', false, String(e?.stack ?? e));
} finally {
  await browser?.close();
  server.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 800));
  rmSync(dataDir, { recursive: true, force: true });
  report.finishedAt = new Date().toISOString();
  report.serverLogTail = serverLog.split('\n').slice(-15);
  writeFileSync('reports/playtest-report.json', JSON.stringify(report, null, 2));
  const failed = Object.entries(report.checks).filter(([, v]) => !v.pass);
  console.log(`\n${Object.keys(report.checks).length - failed.length}/${Object.keys(report.checks).length} checks passed. Report: reports/playtest-report.json`);
  process.exit(failed.length ? 1 : 0);
}
