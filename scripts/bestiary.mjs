// Renders every creature and animation frame to reports/screenshots/bestiary.png for art review.
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const js = buildSync({ entryPoints: ['client/src/render/creatures.ts'], bundle: true, format: 'iife', globalName: 'C', write: false }).outputFiles[0].text;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1400, height: 1200 }, deviceScaleFactor: 1 });
await p.setContent('<body style="margin:0;background:#7d8a52"><canvas id="c"></canvas></body>');
await p.addScriptTag({ content: js });
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.evaluate(() => {
  const { CREATURE_ART, FRAMES, CELL_W, CELL_H, drawCreature } = window.C;
  const names = Object.keys(CREATURE_ART);
  const cv = document.getElementById('c');
  const s = 1.2;
  cv.width = CELL_W * FRAMES.length * s;
  cv.height = CELL_H * names.length * s;
  const ctx = cv.getContext('2d');
  ctx.scale(s, s);
  names.forEach((n, r) => FRAMES.forEach((f, k) => drawCreature(ctx, CREATURE_ART[n], f, k * CELL_W, r * CELL_H)));
});
await p.locator('#c').screenshot({ path: 'reports/screenshots/bestiary.png' });
console.log('errors', errors);
await b.close();
