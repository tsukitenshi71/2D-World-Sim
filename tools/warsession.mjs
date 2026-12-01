import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch({ args: ['--use-gl=swiftshader'] });
const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:5173/?quick&seed=1&size=160&hour=10');
await page.waitForFunction(() => window.__session?.ready, null, { timeout: 60000 }); await page.waitForTimeout(1500);
async function findHover(re) { for (let i = 0; i < 900; i++) { const ring = Math.floor(Math.sqrt(i)), a = i * 2.39996; const x = 800 + Math.cos(a) * ring * 14, y = 430 + Math.sin(a) * ring * 9; await page.mouse.move(x, y); await page.waitForTimeout(5); const h = await page.evaluate(() => document.getElementById('hint').innerText); if (re.test(h)) return [x, y, h.split('\n').slice(0, 2).join(' / ')]; } return null; }
// talk
const v = await findHover(/RMB\s*talk/); console.log('villager', v);
if (v) { await page.mouse.click(v[0], v[1], { button: 'right' }); await page.waitForTimeout(2500); }
console.log('dialog:', await page.evaluate(() => document.getElementById('dialog').classList.contains('hidden') ? 'closed' : document.getElementById('dialog').innerText));
await page.screenshot({ path: 'reports/play/dialog.png' });
await page.keyboard.press('Escape');
// fast-forward to the war and trigger a raid on our camp
await page.evaluate(() => { const g = window.__session.game, r = g.realm; g.t = (r.cycleStartYear + g.cfg.warEveryYears) * g.daysPerYear * g.cfg.dayLengthSec + g.cfg.dayLengthSec * 0.42; r.lastHour = Math.floor(g.day * 24) - 1; });
await page.waitForTimeout(3000);
await page.evaluate(() => { const g = window.__session.game, r = g.realm; if (r.war?.active) { r.npcs.filter((n) => n.alive && n.civ === 1).slice(0, 5).forEach((n) => (n.job = 'soldier')); r.raid(g, r.civs[1], 4); } });
await page.waitForTimeout(4000);
const st = await page.evaluate(() => { const g = window.__session.game, p = g.players.get('local'); return { war: g.realm.war?.active, raiders: g.realm.npcs.filter((n) => n.body?.hostile).map((n) => Math.hypot(n.body.x - p.x, n.body.y - p.y).toFixed(1)), hp: Math.round(p.hp), feed: [...document.querySelectorAll('#feed div')].map((e) => e.innerText) }; });
console.log('war state', JSON.stringify(st));
await page.screenshot({ path: 'reports/play/raid.png' });
// fight: hold attack on hostiles
for (let r = 0; r < 8; r++) { const t = await findHover(/LMB\s*fight/); if (!t) break; await page.mouse.move(t[0], t[1]); await page.mouse.down(); await page.waitForTimeout(2500); await page.mouse.up(); }
const after = await page.evaluate(() => { const g = window.__session.game, p = g.players.get('local'); return { raidersLeft: g.realm.npcs.filter((n) => n.body?.hostile && n.alive).length, hp: Math.round(p.hp), combat: p.prog.skillLevel('combat'), deaths: p.deaths }; });
console.log('after fight', JSON.stringify(after));
await page.screenshot({ path: 'reports/play/raid-after.png' });
await b.close();
