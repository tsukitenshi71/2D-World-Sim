// Usage: node tools/snap.mjs "<query>" out.png [w h]  — screenshots the dev server page.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [, , query = '', out = 'reports/snap.png', w = '1600', h = '900'] = process.argv;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console:', m.text()); });
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto(`http://localhost:5173/${query}`);
await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
await page.waitForTimeout(Number(process.env.WAIT ?? 1500));
if (process.env.EVAL) await page.evaluate(process.env.EVAL);
if (process.env.EVAL) await page.waitForTimeout(800);
await page.screenshot({ path: out });
console.log('stats', JSON.stringify(await page.evaluate(() => window.__stats)));
await browser.close();
