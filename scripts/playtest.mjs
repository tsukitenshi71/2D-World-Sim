// Automated playtest of the real app: starts a throwaway host, then drives
// headless Chromium through character creation, movement, building, mining,
// crafting, caves, a second player, persistence, widget, dashboard and phone.
// Writes reports/playtest-report.json and reports/screenshots/pt-*.png.
// Usage: npm run build && npm run playtest
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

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
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
};
const shot = async (page, name) => {
  await page.screenshot({ path: `${shots}/pt-${name}.png` });
  report.screenshots.push(`pt-${name}.png`);
};

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/main.ts'], {
  env: { ...process.env, AIWORLD_DATA_DIR: dataDir, AIWORLD_PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'],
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
const S = (page) => page.evaluate(() => window.__aiworld.getState());

async function enter(browser, name, opts = {}) {
  const ctx = await browser.newContext(opts.device ?? { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => report.errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/favicon/.test(m.text()) && report.errors.push(`${name} console: ${m.text().slice(0, 200)}`));
  await page.goto(BASE);
  await page.waitForSelector('#char-start', { timeout: 60000 });
  await page.fill('#char-name', name);
  await page.click('#char-start');
  await page.waitForFunction(() => window.__aiworld?.getState().myId && window.__aiworld.getState().me && window.__aiworld.getState().stats?.chunks > 0, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  return { ctx, page };
}

let browser;
try {
  await waitFor(async () => (await (await fetch(`${BASE}/api/status`)).json()).world, 90000, 'host');
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

  // ------------------------------------------------------------- player one
  const { ctx: ctxA, page } = await enter(browser, 'Ada');
  const self = await page.evaluate(() => window.__aiworld.runSelfTests());
  for (const [k, v] of Object.entries(self)) check(`game.${k}`, v.pass, v.detail);
  await shot(page, 'start');
  let st = await S(page);
  check('game.starterKit', st.me.inventory.some((s) => s?.item === 'copper_pickaxe') && st.me.inventory.some((s) => s?.item === 'workbench'));

  // walk (keyboard): whichever direction is free
  const before = st.body;
  let moved = 0;
  for (const key of ['d', 's', 'a', 'w']) {
    await page.keyboard.down(key);
    await page.waitForTimeout(900);
    await page.keyboard.up(key);
    await page.waitForTimeout(400);
    const b = (await S(page)).body;
    moved = Math.hypot(b.x - before.x, b.y - before.y);
    if (moved > 1) break;
  }
  check('game.walk', moved > 1, `moved ${moved.toFixed(2)} tiles`);
  // server agrees with the prediction
  await page.waitForTimeout(600);
  const agree = await page.evaluate(() => {
    const { client, view } = window.__aiworld;
    const sv = client.players.list.find((p) => p.id === client.state.myId);
    return Math.hypot(sv.x - view.me.x, sv.y - view.me.y);
  });
  check('game.predictionMatchesServer', agree < 0.75, `${agree.toFixed(3)} tiles apart`);

  // place the workbench on a free neighbouring tile, then craft at it, then pick it back up
  const placed = await page.evaluate(async () => {
    const { client, view } = window.__aiworld;
    const w = client.world;
    const reg = client.registry;
    const me = client.state.me;
    const bench = me.inventory.findIndex((s) => s?.item === 'workbench');
    client.act({ type: 'select', slot: bench });
    await new Promise((r) => setTimeout(r, 300));
    const px = Math.floor(view.me.x);
    const py = Math.floor(view.me.y);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1]]) {
      const i = w.idx(px + dx, py + dy, view.me.z);
      if (!w.block[i] && !w.liquid[i]) {
        client.act({ type: 'use', x: px + dx, y: py + dy });
        for (let k = 0; k < 30; k++) {
          await new Promise((r) => setTimeout(r, 100));
          if (reg.blocks[w.block[i]]?.id === 'workbench') return { x: px + dx, y: py + dy, ok: true };
        }
        return { ok: false, x: px + dx, y: py + dy, note: 'no chunk update' };
      }
    }
    return { ok: false, note: 'no free tile' };
  });
  check('game.placeBlock', placed.ok, placed);
  const crafted = await page.evaluate(async () => {
    const { client } = window.__aiworld;
    const count = () => client.state.me.inventory.filter((s) => s?.item === 'ladder').reduce((a, s) => a + s.count, 0);
    const n0 = count();
    client.act({ type: 'craft', recipe: 'ladder' });
    for (let k = 0; k < 30 && count() === n0; k++) await new Promise((r) => setTimeout(r, 100));
    const pick0 = client.state.me.inventory.some((s) => s?.item === 'wooden_pickaxe');
    client.act({ type: 'craft', recipe: 'wooden_pickaxe' });
    for (let k = 0; k < 30 && !client.state.me.inventory.some((s) => s?.item === 'wooden_pickaxe'); k++) await new Promise((r) => setTimeout(r, 100));
    return { ladders: count() - n0, stationRecipe: !pick0 && client.state.me.inventory.some((s) => s?.item === 'wooden_pickaxe') };
  });
  check('game.craftHand', crafted.ladders === 1, crafted);
  check('game.craftAtStation', crafted.stationRecipe, crafted);
  await shot(page, 'built');
  if (placed.ok) {
    const mined = await page.evaluate(async (t) => {
      const { client } = window.__aiworld;
      const w = client.world;
      const i = w.idx(t.x, t.y, 0);
      client.act({ type: 'select', slot: 0 });
      await new Promise((r) => setTimeout(r, 200));
      for (let k = 0; k < 12 && w.block[i]; k++) {
        client.act({ type: 'use', x: t.x, y: t.y });
        await new Promise((r) => setTimeout(r, 450));
      }
      await new Promise((r) => setTimeout(r, 400));
      return { gone: !w.block[i], back: client.state.me.inventory.some((s) => s?.item === 'workbench') };
    }, placed);
    check('game.mineBlock', mined.gone && mined.back, mined);
  }

  // ------------------------------------------------------------- player two
  const { ctx: ctxB, page: pageB } = await enter(browser, 'Bo');
  await page.waitForTimeout(800);
  const both = await page.evaluate(() => window.__aiworld.client.players.list.map((p) => p.name));
  check('multiplayer.seesOtherPlayer', both.includes('Bo') && both.includes('Ada'), both.join(', '));
  const presence = await (await fetch(`${BASE}/api/status`)).json();
  check('multiplayer.hostCountsPlayers', presence.sim.players >= 2, `${presence.sim.players} players`);
  await shot(pageB, 'second-player');

  // ------------------------------------------------------------- caves
  const down = await page.evaluate(async () => {
    const { client, view } = window.__aiworld;
    const w = client.world;
    const slot = client.state.me.inventory.findIndex((s) => s?.item === 'ladder');
    client.act({ type: 'select', slot });
    await new Promise((r) => setTimeout(r, 300));
    const px = Math.floor(view.me.x);
    const py = Math.floor(view.me.y);
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
      const i = w.idx(px + dx, py + dy, 0);
      if (w.block[i] || w.liquid[i]) continue;
      client.act({ type: 'use', x: px + dx, y: py + dy });
      await new Promise((r) => setTimeout(r, 600));
      client.act({ type: 'interact', x: px + dx, y: py + dy });
      for (let k = 0; k < 30; k++) {
        await new Promise((r) => setTimeout(r, 100));
        const me = client.players.list.find((p) => p.id === client.state.myId);
        if (me?.z === 1) return { z: 1 };
      }
    }
    return { z: 0 };
  });
  check('game.ladderToCaves', down.z === 1, down);
  await page.waitForTimeout(2500);
  await shot(page, 'cave');

  // ------------------------------------------------------------- persistence
  const invBefore = (await S(page)).me.inventory.filter(Boolean).length;
  await page.reload();
  await page.waitForFunction(() => window.__aiworld?.getState().myId && window.__aiworld.getState().me, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  const after = await S(page);
  const zNow = await page.evaluate(() => window.__aiworld.client.players.list.find((p) => p.id === window.__aiworld.client.state.myId)?.z);
  check('persistence.characterRestored', after.me.inventory.filter(Boolean).length === invBefore && zNow === 1, { invBefore, invAfter: after.me.inventory.filter(Boolean).length, z: zNow });

  // ------------------------------------------------------------- views
  const wctx = await browser.newContext({ viewport: { width: 360, height: 560 } });
  const wpage = await wctx.newPage();
  wpage.on('pageerror', (e) => report.errors.push(`widget: ${e.message}`));
  await wpage.goto(`${BASE}/widget`);
  await wpage.waitForTimeout(3000);
  await shot(wpage, 'widget');
  check('widget.loads', await wpage.locator('.minimap').count() > 0);
  const dctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const dpage = await dctx.newPage();
  dpage.on('pageerror', (e) => report.errors.push(`dashboard: ${e.message}`));
  await dpage.goto(`${BASE}/dashboard`);
  await dpage.waitForTimeout(5000);
  await dpage.screenshot({ path: `${shots}/pt-dashboard.png`, fullPage: true });
  check('dashboard.levels', (await dpage.locator('.level-stats').count()) >= 1);
  const { page: mpage } = await enter(browser, 'Phone', { device: devices['Pixel 7'] });
  await shot(mpage, 'mobile');
  check('mobile.noHorizontalOverflow', !(await mpage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  check('mobile.touchControls', (await mpage.locator('.joystick').count()) === 1);
  check('noPageErrors', report.errors.length === 0, report.errors.slice(0, 5).join(' | '));
  await ctxA.close();
  await ctxB.close();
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
