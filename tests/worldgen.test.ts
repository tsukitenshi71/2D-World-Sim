import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ContentRegistry } from '../shared/content/registry.ts';
import { ContentPackSchema } from '../shared/content/schemas.ts';
import { readFileSync } from 'node:fs';
import { gen, registry } from './helpers.ts';

test('same seed → identical world; different seed → different', () => {
  assert.equal(gen({ seed: 'a' }).world.checksum(), gen({ seed: 'a' }).world.checksum());
  assert.notEqual(gen({ seed: 'a' }).world.checksum(), gen({ seed: 'b' }).world.checksum());
});

test('surface has land, water, mountains, biomes and features; caves have rock, open space and ores', () => {
  const { world, report } = gen({ seed: 'layers', width: 256, height: 256 });
  assert.equal(world.levels, 1 + registry.worldgen.caves.length);
  assert.ok(report.landFraction > 0.5 && report.landFraction < 0.95, `land ${report.landFraction}`);
  const LS = world.levelSize;
  const biomes = new Set<number>();
  let water = 0;
  let mountain = 0;
  const mr = registry.blockIdx('mountain_rock')!;
  for (let i = 0; i < LS; i++) {
    if (world.liquid[i]) water++;
    if (world.block[i] === mr) mountain++;
    if (world.biome[i] !== 255) biomes.add(world.biome[i]!);
  }
  assert.ok(water > LS * 0.08, 'some water');
  assert.ok(mountain > LS * 0.03, 'some mountains');
  assert.ok(biomes.size >= 4, `biomes ${biomes.size}`);
  assert.ok(report.features > 500);
  for (let z = 1; z < world.levels; z++) {
    let open = 0;
    const ores = new Set<number>();
    for (let i = z * LS; i < (z + 1) * LS; i++) {
      const b = world.block[i]!;
      if (!b) open++;
      else if (registry.blocks[b]!.style === 'ore' || registry.blocks[b]!.style === 'crystal') ores.add(b);
    }
    assert.ok(open > LS * 0.2 && open < LS * 0.85, `level ${z} open ${open / LS}`);
    assert.ok(ores.size >= 2, `level ${z} ores ${ores.size}`);
  }
  assert.ok(report.stairs >= world.levels - 1, 'levels are connected by stairs');
});

test('spawn is on dry, clear land', () => {
  const { world, report } = gen({ seed: 'spawn' });
  const i = world.idx(Math.floor(report.spawn.x), Math.floor(report.spawn.y), 0);
  assert.equal(world.liquid[i], 0);
  assert.equal(registry.solid[world.block[i]!], 0);
});

test('content packs are validated and cross-references checked', () => {
  const core = JSON.parse(readFileSync('content/packs/core/pack.json', 'utf8'));
  assert.throws(() => ContentPackSchema.parse({ ...core, blocks: [{ id: 'Bad Id' }] }));
  assert.throws(() => ContentRegistry.fromPacks([{ ...core, recipes: [{ id: 'x_recipe', output: { item: 'nope' }, inputs: [{ item: 'wood', count: 1 }] }] }]), /unknown item "nope"/);
  const mod = { schemaVersion: 2, id: 'mod', name: 'Mod', version: '1.0.0', blocks: [{ ...core.blocks.find((b: { id: string }) => b.id === 'rock'), durability: 999 }] };
  const reg = ContentRegistry.fromPacks([core, mod]);
  assert.equal(reg.blocks[reg.blockIdx('rock')!]!.durability, 999);
  assert.deepEqual(ContentRegistry.fromDTO(reg.toDTO()).blocks.length, reg.blocks.length);
});
