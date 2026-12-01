// Dev helper: generate a world and write a PNG preview + biome stats.
// Usage: node scripts/preview.ts [seed] [size] [shape]
import { writeFileSync, mkdirSync } from 'node:fs';
import { loadRegistry } from '../server/content/loader.ts';
import { generateWorld } from '../shared/worldgen.ts';
import { defaultGenParams, type WorldShape } from '../shared/world.ts';
import { renderOverview } from '../shared/render/palette.ts';
import { encodePng } from '../server/png.ts';

const [seed = 'demo', sizeArg = '512', shape = 'continents'] = process.argv.slice(2);
const size = Number(sizeArg);
const { registry } = loadRegistry('content/packs');
const { grid, report } = generateWorld(defaultGenParams({ seed, width: size, height: size, shape: shape as WorldShape }), registry);
const counts = new Map<string, number>();
for (let i = 0; i < grid.size; i++) {
  const id = registry.biomes[grid.layers.biome[i]!]!.id;
  counts.set(id, (counts.get(id) ?? 0) + 1);
}
console.log(report);
console.log([...counts].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${((v / grid.size) * 100).toFixed(1)}%`).join(' '));
mkdirSync('reports/screenshots', { recursive: true });
const out = `reports/screenshots/preview-${seed}-${size}-${shape}.png`;
writeFileSync(out, encodePng(size, size, new Uint8Array(renderOverview(grid, registry).buffer)));
console.log('wrote', out);
