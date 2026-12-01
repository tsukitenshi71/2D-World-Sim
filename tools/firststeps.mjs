// Plays the "First steps" objectives with real mouse/keyboard input only.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch({ args: ['--use-gl=swiftshader'] });
const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:5173/?quick&seed=' + (process.argv[2] ?? 7) + '&size=160&hour=9');
await page.waitForFunction(() => window.__session?.ready, null, { timeout: 60000 }); await page.waitForTimeout(1200);
const S = () => page.evaluate(() => { const p = window.__session.game.players.get('local'); const c = (id) => p.inv.reduce((t, s) => t + (s?.id === id ? s.n : 0), 0); return { wood: c('wood'), stone: c('stone'), flint: c('flint'), fiber: c('fiber'), tut: Object.keys(p.prog.feats).filter((k) => k.startsWith('tut_')), steps: [...document.querySelectorAll('#rightcol .qline')].map((e) => e.innerText).slice(0, 3) }; });
async function findHover(re, start = 0) {
  for (let i = start; i < 900; i++) {
    const ring = Math.floor(Math.sqrt(i)), a = i * 2.39996;
    const x = 800 + Math.cos(a) * ring * 14, y = 450 + Math.sin(a) * ring * 9;
    await page.mouse.move(x, y); await page.waitForTimeout(6);
    const h = await page.evaluate(() => document.getElementById('hint').innerText);
    if (re.test(h)) return [x, y, h.split('\n')[0]];
  }
  return null;
}
const t0 = Date.now();
for (let round = 0; round < 6; round++) {
  const s = await S();
  if (s.wood >= 5) break;
  await page.keyboard.press('1');
  const t = await findHover(/LMB\s*chop/i); console.log('chop', t?.[2]);
  if (!t) { await page.keyboard.down('d'); await page.waitForTimeout(1500); await page.keyboard.up('d'); continue; }
  await page.mouse.down(); await page.waitForTimeout(6500); await page.mouse.up();
  console.log(' ->', JSON.stringify(await S()));
}
for (let round = 0; round < 6; round++) {
  if ((await S()).stone >= 2) break;
  await page.keyboard.press('2');
  const t = await findHover(/^(Stone|Mossy Stone|Cobble|Basalt|Boulder|Loose Stones|Gravel)/m); console.log('stone', t?.[2]);
  if (!t) { await page.keyboard.down('a'); await page.waitForTimeout(1500); await page.keyboard.up('a'); continue; }
  await page.mouse.down(); await page.waitForTimeout(6000); await page.mouse.up();
  console.log(' ->', JSON.stringify(await S()));
}
// craft at the camp workbench: walk home is unknown for a human; open the inventory and craft anything craftable at a station
await page.keyboard.press('e'); await page.waitForTimeout(500);
const crafted = await page.evaluate(() => { const r = [...document.querySelectorAll('.recipe')].filter((e) => !e.classList.contains('no')); r.forEach((e) => console.log(e.innerText.split('\n')[0])); const w = r.find((e) => /workbench|Planks|Log Wall|Cobble/i.test(e.innerText)); if (w) { w.querySelector('button').click(); return w.innerText.split('\n')[0]; } return r.map((e) => e.innerText.split('\n')[0]); });
console.log('crafted:', crafted);
await page.waitForTimeout(800); await page.keyboard.press('Escape'); await page.waitForTimeout(800);
console.log('final', JSON.stringify(await S()), ((Date.now() - t0) / 1000).toFixed(0) + 's');
await page.screenshot({ path: 'reports/play/firststeps.png' });
await b.close();
