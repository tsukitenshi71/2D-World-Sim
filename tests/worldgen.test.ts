import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ContentRegistry } from '../shared/content/registry.ts';
import { ContentPackSchema } from '../shared/content/schemas.ts';
import { generateWorld } from '../shared/worldgen.ts';
import { SEA_LEVEL, WORLD_SHAPES, defaultGenParams } from '../shared/world.ts';
import { readFileSync } from 'node:fs';
import { gen, registry } from './helpers.ts';

test('same seed produces an identical world', () => {
  assert.equal(gen({ seed: 'alpha' }).grid.checksum(), gen({ seed: 'alpha' }).grid.checksum());
});

test('different seeds produce different worlds', () => {
  assert.notEqual(gen({ seed: 'alpha' }).grid.checksum(), gen({ seed: 'beta' }).grid.checksum());
});

test('every shape generates land and water near the requested ratio', () => {
  for (const shape of WORLD_SHAPES) {
    const { grid, report } = gen({ shape, waterRatio: 0.55, width: 256, height: 256 });
    assert.ok(report.landFraction > 0.25 && report.landFraction < 0.65, `${shape}: land ${report.landFraction}`);
    let below = 0;
    for (let i = 0; i < grid.size; i++) if (grid.layers.height[i]! < SEA_LEVEL) below++;
    assert.ok(Math.abs(below / grid.size - 0.55) < 0.05, `${shape}: submerged ${below / grid.size}`);
  }
});

test('medium worlds contain rivers, varied biomes and resources', () => {
  const { grid, report } = gen({ seed: 'rivers', width: 512, height: 512 });
  assert.ok(report.rivers > 3, `rivers ${report.rivers}`);
  const biomes = new Set(grid.layers.biome);
  assert.ok(biomes.size >= 12, `only ${biomes.size} biomes`);
  for (const id of ['ocean', 'river', 'beach', 'forest', 'mountain']) assert.ok(biomes.has(registry.biomeIdx(id)!), `missing ${id}`);
  const resources = new Set(grid.layers.resource);
  assert.ok(resources.size >= 6, `only ${resources.size - 1} resource types`);
});

test('water tiles never carry vegetation or resources', () => {
  const { grid } = gen({ seed: 'wet' });
  for (let i = 0; i < grid.size; i++) {
    if (!registry.isWater(grid.layers.biome[i]!)) continue;
    assert.equal(grid.layers.vegetation[i], 0);
    assert.equal(grid.layers.resource[i], 0);
  }
});

test('imported heightmaps shape the terrain', () => {
  const size = 128;
  const hm = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) hm[y * size + x] = x < size / 2 ? 30 : 220;
  const { grid } = generateWorld(defaultGenParams({ seed: 'hm', width: size, height: size, waterRatio: 0.5 }), registry, { heightmap: hm });
  assert.ok(grid.layers.height[grid.idx(10, 64)]! < SEA_LEVEL, 'dark side should be sea');
  assert.ok(grid.layers.height[grid.idx(120, 64)]! >= SEA_LEVEL, 'bright side should be land');
});

test('content packs are validated and later packs override earlier ones', () => {
  const core = JSON.parse(readFileSync('content/packs/core/pack.json', 'utf8'));
  assert.throws(() => ContentPackSchema.parse({ ...core, biomes: [{ id: 'Bad Id', name: 'x' }] }));
  assert.throws(() => ContentPackSchema.parse({ ...core, biomes: [{ ...core.biomes[0], color: 'blue' }] }));
  const override = { schemaVersion: 1, id: 'mod', name: 'Mod', version: '1.0.0', biomes: [{ ...core.biomes.find((b: { id: string }) => b.id === 'plains'), color: '#ff00ff' }] };
  const reg = ContentRegistry.fromPacks([core, override]);
  assert.equal(reg.biomes[reg.biomeIdx('plains')!]!.color, '#ff00ff');
  assert.equal(reg.biomes.length, registry.biomes.length);
  // Registry survives the round trip to clients.
  assert.deepEqual(ContentRegistry.fromDTO(reg.toDTO()).gen, reg.gen);
});
