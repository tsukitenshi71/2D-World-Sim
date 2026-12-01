import { writeFileSync, mkdirSync } from 'node:fs';
import { generateWorld } from '../src/sim/worldgen.ts';
import { BLOCKS } from '../src/sim/content.ts';
import { encodePNG } from './png.ts';
const seed = Number(process.argv[2] ?? 1), size = Number(process.argv[3] ?? 192);
const t0 = performance.now();
const w = generateWorld({ seed, size });
console.log(`generated ${size}² in ${(performance.now() - t0).toFixed(0)} ms, decor ${w.decor.size}, pois`, w.meta.pois.map((p) => p.kind).join(','));
const px = new Uint8Array(size * size * 4);
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const z = w.surface(x, y), b = BLOCKS[w.get(x, y, z)];
  const c = parseInt(b.map.slice(1), 16);
  const sh = 0.6 + (z / w.H) * 0.8 - (w.surface(x - 1, y - 1) > z ? 0.2 : 0);
  const i = (y * size + x) * 4;
  px[i] = Math.min(255, ((c >> 16) & 255) * sh); px[i + 1] = Math.min(255, ((c >> 8) & 255) * sh); px[i + 2] = Math.min(255, (c & 255) * sh); px[i + 3] = 255;
  if (w.surfaceDecor(x, y)) { px[i] *= 0.75; px[i + 1] *= 0.85; px[i + 2] *= 0.75; }
}
for (const p of w.meta.pois) for (let d = -1; d <= 1; d++) for (const [x, y] of [[p.x + d, p.y], [p.x, p.y + d]]) { const i = (y * size + x) * 4; px[i] = 255; px[i + 1] = 0; px[i + 2] = 255; }
mkdirSync('reports', { recursive: true });
writeFileSync(`reports/map-${seed}.png`, encodePNG(size, size, px));
