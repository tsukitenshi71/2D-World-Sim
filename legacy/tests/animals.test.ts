import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AnimalSystem, STATE } from '../shared/sim/animals.ts';
import { TICKS_PER_DAY } from '../shared/sim/clock.ts';
import { gen, registry } from './helpers.ts';

const noop = { emit: () => {}, touch: () => {} };
const sp = (id: string) => registry.speciesIdx(id)!;
function landTile(grid: ReturnType<typeof gen>['grid']) {
  for (let y = 30; y < grid.height - 30; y++) for (let x = 30; x < grid.width - 30; x++) {
    let ok = true;
    for (let dy = -3; dy <= 3 && ok; dy++) for (let dx = -3; dx <= 3 && ok; dx++) if (registry.isWater(grid.layers.biome[grid.idx(x + dx, y + dy)]!)) ok = false;
    if (ok) return { x, y };
  }
  throw new Error('no land');
}

test('core pack defines validated species with existing prey', () => {
  assert.ok(registry.species.length >= 8);
  for (const s of registry.species) for (const p of s.prey) assert.ok(registry.speciesIdx(p) !== undefined, `${s.id} hunts unknown ${p}`);
});

test('populate places animals on suitable land, deterministically', () => {
  const { grid } = gen({ seed: 'fauna', width: 256, height: 256 });
  const a = new AnimalSystem(registry);
  const b = new AnimalSystem(registry);
  const n = a.populate(grid, 42);
  assert.ok(n > 50, `only ${n} animals`);
  assert.equal(b.populate(grid, 42), n);
  for (let i = 0; i < a.count; i++) assert.ok(!registry.isWater(grid.layers.biome[grid.idx(a.x[i]! | 0, a.y[i]! | 0)]!), 'animal in water');
});

test('simulation is deterministic and keeps animals out of water', () => {
  const { grid } = gen({ seed: 'fauna2', width: 128, height: 128 });
  const run = () => {
    const g = { ...grid, layers: Object.fromEntries(Object.entries(grid.layers).map(([k, v]) => [k, v.slice()])) } as typeof grid;
    Object.setPrototypeOf(g, Object.getPrototypeOf(grid));
    const a = new AnimalSystem(registry);
    a.populate(g, 7);
    for (let t = 1; t <= 3000; t++) a.step(g, t, 7, 1, noop);
    for (let i = 0; i < a.count; i++) assert.ok(!registry.isWater(g.layers.biome[g.idx(a.x[i]! | 0, a.y[i]! | 0)]!));
    return Array.from(a.x.subarray(0, a.count)).join(',');
  };
  assert.equal(run(), run());
});

test('grazing consumes vegetation; starvation kills', () => {
  const { grid } = gen({ seed: 'graze' });
  const t = landTile(grid);
  const a = new AnimalSystem(registry);
  a.migration = false;
  const i = grid.idx(t.x, t.y);
  grid.layers.vegetation[i] = 200;
  a.spawn(sp('deer'), t.x + 0.5, t.y + 0.5, true, 1);
  a.hunger[0] = 0.6;
  for (let k = 1; k <= 16; k++) a.step(grid, k, 1, 1, noop);
  assert.ok(grid.layers.vegetation[i]! < 200, 'vegetation eaten');
  assert.ok(a.hunger[0]! < 0.6, 'hunger reduced');
  // starve
  for (let x = 0; x < grid.size; x++) grid.layers.vegetation[x] = 0;
  for (let k = 17; k < 17 + registry.species[sp('deer')]!.starveDays * TICKS_PER_DAY + 10; k++) a.step(grid, k, 1, 1, noop);
  assert.equal(a.count, 0);
  assert.equal(a.deaths[sp('deer')]![0], 1);
});

test('a hungry wolf hunts and eats nearby prey', () => {
  const { grid } = gen({ seed: 'hunt' });
  const t = landTile(grid);
  const a = new AnimalSystem(registry);
  a.spawn(sp('wolf'), t.x, t.y, true, 1);
  a.spawn(sp('rabbit'), t.x + 2, t.y, true, 2);
  a.hunger[0] = 0.8;
  let ate = false;
  for (let k = 1; k <= 600 && !ate; k++) {
    a.step(grid, k, 3, 1, noop);
    if (a.deaths[sp('rabbit')]![2] > 0) ate = true;
  }
  assert.ok(ate, 'rabbit was eaten');
  const w = [...Array(a.count).keys()].find((i) => a.sp[i] === sp('wolf'))!;
  assert.ok(a.hunger[w]! < 0.5);
  assert.ok([STATE.eat, STATE.idle, STATE.wander, STATE.hunt].includes(a.state[w]! as 0));
});

test('serialize/load round-trips the population', () => {
  const { grid } = gen({ seed: 'save' });
  const a = new AnimalSystem(registry);
  a.populate(grid, 3);
  const b = new AnimalSystem(registry);
  b.load(a.serialize());
  assert.equal(b.count, a.count);
  assert.deepEqual(b.populations(), a.populations());
  assert.equal(b.x[5], a.x[5]);
  assert.equal(b.nextId, a.nextId);
});
