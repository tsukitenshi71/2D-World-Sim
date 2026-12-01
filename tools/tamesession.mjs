import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch({ args: ['--use-gl=swiftshader'] });
const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:5173/?quick&seed=' + (process.argv[2] ?? 1) + '&size=160&hour=10');
await page.waitForFunction(() => window.__session?.ready, null, { timeout: 60000 }); await page.waitForTimeout(1500);
// screen position of the nearest wild berry-eater (what a player would see and click)
const aim = () => page.evaluate(() => { const g = window.__session.game, r = window.__renderer, p = g.players.get('local'); let best = null, bd = 1e9; for (const c of g.creatures) { if (c.hp <= 0 || c.tamedBy || !c.sp.foods.includes('berries')) continue; const d = Math.hypot(c.x - p.x, c.y - p.y); if (d < bd) { bd = d; best = c; } } if (!best) return null; const s = r.toScreen(best.x, best.y, best.z + best.sp.size * 1.6); const z = window.innerWidth / r.vw; return { x: s.sx * z, y: s.sy * z, name: best.sp.name, id: best.id, d: bd.toFixed(1) }; });
await page.keyboard.press('5');
for (let k = 0; k < 14; k++) {
  const t = await aim(); if (!t) { console.log('no berry eaters'); break; }
  await page.mouse.move(t.x, t.y); await page.waitForTimeout(80);
  const hint = await page.evaluate(() => document.getElementById('hint').innerText.split('\n').slice(0, 2).join(' / '));
  await page.mouse.click(t.x, t.y, { button: 'right' }); await page.waitForTimeout(2200);
  const st = await page.evaluate((id) => { const g = window.__session.game, p = g.players.get('local'); const c = g.creatures.find((x) => x.id === id); return { trust: c ? c.trust.toFixed(1) + '/' + c.sp.tameEffort + ' fedToday ' + c.fedToday + ' tamed ' + c.tamedBy : 'gone', state: c?.state, berries: p.inv.reduce((t, s) => t + (s?.id === 'berries' ? s.n : 0), 0), toast: document.getElementById('toast').innerText }; }, t.id);
  console.log(`${t.name} d=${t.d} hint="${hint}" ->`, JSON.stringify(st));
  if (st.trust.includes('tamed local') || !st.berries) break;
}
console.log('events:', JSON.stringify(await page.evaluate(() => window.__session.game.events.filter((e) => /died|tame/.test(e.text)).map((e) => e.text))));
await page.screenshot({ path: 'reports/play/tame.png' });
await b.close();
