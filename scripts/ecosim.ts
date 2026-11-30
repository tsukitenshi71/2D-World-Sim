// Headless ecosystem check: populations over simulated days. Usage: node scripts/ecosim.ts [days] [size] [seed]
import { loadRegistry } from '../server/content/loader.ts';
import { generateWorld } from '../shared/worldgen.ts';
import { defaultGenParams } from '../shared/world.ts';
import { AnimalSystem } from '../shared/sim/animals.ts';
import { DEFAULT_SYSTEMS, seedHashOf, type SimContext } from '../shared/sim/systems.ts';
import { TICKS_PER_DAY, dateFromTick, daylight } from '../shared/sim/clock.ts';

const [daysArg = '120', sizeArg = '256', seed = 'eco'] = process.argv.slice(2);
const { registry } = loadRegistry('content/packs');
const size = Number(sizeArg);
const { grid } = generateWorld(defaultGenParams({ seed, width: size, height: size }), registry);
const a = new AnimalSystem(registry);
const sh = seedHashOf(seed);
console.log('spawned', a.populate(grid, sh));
const cal = { daysPerSeason: 10 };
const ctx: SimContext = { grid, reg: registry, tick: 0, seedHash: sh, calendar: cal, touch: () => {}, emit: (t, _s, m) => console.log('  event', t, m) };
const t0 = performance.now();
for (let tick = 1; tick <= Number(daysArg) * TICKS_PER_DAY; tick++) {
  ctx.tick = tick;
  for (const s of DEFAULT_SYSTEMS) if (tick % s.interval === 0) s.run(ctx);
  a.step(grid, tick, sh, daylight(dateFromTick(tick, cal).timeOfDay), ctx);
  if (tick % (TICKS_PER_DAY * 10) === 0) console.log(`day ${tick / TICKS_PER_DAY}`, JSON.stringify(a.populations()), `total ${a.count}`, 'deaths[starve,old,eaten]', JSON.stringify(Object.fromEntries(registry.species.map((sp, k) => [sp.id, a.deaths[k]]))));
}
console.log('ms per tick', ((performance.now() - t0) / (Number(daysArg) * TICKS_PER_DAY)).toFixed(3));
