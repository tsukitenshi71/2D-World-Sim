// A "human" play session: only real keyboard/mouse input, screenshots every step, a log of what happened.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch({ args: ['--use-gl=swiftshader'] });
const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
const log = []; const L = (s) => { log.push(s); console.log(s); };
page.on('pageerror', (e) => L('PAGEERROR ' + e.message));
await page.goto('http://localhost:5173/?quick&seed=' + (process.argv[2] ?? 4) + '&size=160');
await page.waitForFunction(() => window.__session?.ready, null, { timeout: 60000 });
await page.waitForTimeout(1500);
const st = () => page.evaluate(() => { const g = window.__session.game, p = g.players.get('local'); return { x: +p.x.toFixed(1), y: +p.y.toFixed(1), z: p.z, hp: Math.round(p.hp), hu: Math.round(p.hunger), th: Math.round(p.thirst), inv: p.inv.filter(Boolean).map((s) => s.id + ':' + s.n).join(' '), hint: document.getElementById('hint').innerText.replace(/\n/g, ' | '), toast: document.getElementById('toast').innerText, fps: window.__stats?.fps }; });
let n = 0; const shot = async (name) => { await page.screenshot({ path: `reports/play/${String(++n).padStart(2, '0')}-${name}.png` }); L(`[shot ${n} ${name}] ` + JSON.stringify(await st())); };
const hold = async (k, ms) => { await page.keyboard.down(k); await page.waitForTimeout(ms); await page.keyboard.up(k); };
await shot('start');
// 1. Look for the nearest tree on screen by hovering in a grid and reading the hint.
async function findHover(re, tries = 400) {
  for (let i = 0; i < tries; i++) {
    const r = Math.floor(i / 20), c = i % 20;
    const x = 800 + (c - 10) * 22 + (r % 2) * 11, y = 450 + (r - 10) * 18;
    await page.mouse.move(x, y); await page.waitForTimeout(8);
    const h = await page.evaluate(() => document.getElementById('hint').innerText);
    if (re.test(h)) return [x, y, h.split('\n')[0]];
  }
  return null;
}
let t = await findHover(/LMB\s*chop/i);
L('tree hover: ' + JSON.stringify(t));
if (t) { await page.mouse.down(); await page.waitForTimeout(4000); await page.mouse.up(); }
await shot('after-chopping');
// 2. Walk around with WASD
await hold('w', 1200); await hold('d', 1200); await shot('walked');
// 3. Gather a small plant
t = await findHover(/LMB\s*gather/i); L('plant: ' + JSON.stringify(t));
if (t) { await page.mouse.down(); await page.waitForTimeout(1500); await page.mouse.up(); }
// 4. Open inventory, try crafting a workbench via UI buttons
await page.keyboard.press('e'); await page.waitForTimeout(600);
const crafted = await page.evaluate(() => { const rows = [...document.querySelectorAll('.recipe')]; const r = rows.find((e) => /Workbench/.test(e.innerText) && !e.classList.contains('no')); if (r) { r.querySelector('button').click(); return true; } return rows.filter((e) => !e.classList.contains('no')).map((e) => e.innerText.split('\n')[0]).slice(0, 6); });
L('craft workbench via UI: ' + JSON.stringify(crafted));
await shot('inventory'); await page.keyboard.press('Escape');
// 5. Find a creature and attack it
t = await findHover(/LMB\s*attack/i, 400); L('creature: ' + JSON.stringify(t));
if (t) { for (let i = 0; i < 12; i++) { await page.mouse.move(t[0], t[1]); await page.mouse.down(); await page.waitForTimeout(300); await page.mouse.up(); } }
await shot('combat');
// 6. Night falls: fast-forward with sleep isn't possible yet; time-skip via game for visual check only
await page.evaluate(() => { const g = window.__session.game; g.t += g.cfg.dayLengthSec * 0.45; });
await page.waitForTimeout(1500); await shot('evening');
// 7. Eat from the hotbar with right click on food
await page.keyboard.press('5'); await page.mouse.click(800, 300, { button: 'right' }); await page.waitForTimeout(400); await shot('ate');
// 8. Place the campfire
const camp = await page.evaluate(() => window.__session.game.players.get('local').inv.findIndex((s) => s?.id === 'campfire'));
if (camp >= 0 && camp < 12) { await page.keyboard.press(String((camp + 1) % 10)); await page.mouse.move(860, 470); await page.waitForTimeout(100); await page.mouse.click(860, 470, { button: 'right' }); await page.waitForTimeout(500); }
await shot('campfire');
writeFileSync('reports/play/log.txt', log.join('\n'));
await b.close();
