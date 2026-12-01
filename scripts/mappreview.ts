// Dev helper: generate a world and write one PNG per level to reports/screenshots/.
// Usage: node scripts/mappreview.ts [seed] [size]
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadRegistry } from '../server/content/loader.ts';
import { generateWorld } from '../shared/game/gen.ts';
import { renderMap } from '../shared/game/map.ts';
import { defaultGenParams } from '../shared/game/world.ts';
import { encodePng } from '../server/png.ts';

const [seed = 'demo', sizeArg = '256'] = process.argv.slice(2);
const size = Number(sizeArg);
const { registry } = loadRegistry('content/packs');
const { world, report } = generateWorld(defaultGenParams({ seed, width: size, height: size }), registry);
console.log(report);
mkdirSync('reports/screenshots', { recursive: true });
for (let z = 0; z < world.levels; z++) writeFileSync(`reports/screenshots/map-${seed}-L${z}.png`, encodePng(size, size, renderMap(world, registry, z)));
