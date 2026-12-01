import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, applyUndo, UndoRecord } from '../shared/edits.ts';
import { SEA_LEVEL } from '../shared/world.ts';
import { gen, registry } from './helpers.ts';

function findLand(grid: ReturnType<typeof gen>['grid']) {
  for (let y = 20; y < grid.height - 20; y++) for (let x = 20; x < grid.width - 20; x++) {
    const h = grid.layers.height[grid.idx(x, y)]!;
    if (h > SEA_LEVEL + 10 && h < SEA_LEVEL + 50 && !registry.isWater(grid.layers.biome[grid.idx(x, y)]!)) return { x, y };
  }
  throw new Error('no land');
}

test('raise increases height around the brush and undo restores exactly', () => {
  const { grid } = gen({ seed: 'edit' });
  const sum = grid.checksum();
  const t = findLand(grid);
  const before = grid.layers.height[grid.idx(t.x, t.y)]!;
  const rec = new UndoRecord('raise');
  for (let k = 0; k < 5; k++) applyEdit(grid, registry, { tool: 'raise', x: t.x, y: t.y, radius: 3, strength: 1 }, rec);
  assert.ok(grid.layers.height[grid.idx(t.x, t.y)]! > before);
  assert.ok(rec.size >= 29, 'radius-3 brush should touch ~29 tiles');
  applyUndo(grid, rec, 'undo');
  assert.equal(grid.checksum(), sum);
  applyUndo(grid, rec, 'redo');
  assert.ok(grid.layers.height[grid.idx(t.x, t.y)]! > before);
});

test('high terrain becomes mountains/snow; sunk terrain becomes water', () => {
  const { grid } = gen({ seed: 'edit2' });
  const t = findLand(grid);
  const rec = new UndoRecord('x');
  for (let k = 0; k < 40; k++) applyEdit(grid, registry, { tool: 'raise', x: t.x, y: t.y, radius: 0, strength: 1 }, rec);
  const top = registry.biomes[grid.layers.biome[grid.idx(t.x, t.y)]!]!.id;
  assert.ok(['mountain', 'snow'].includes(top), `peak became ${top}`);
  for (let k = 0; k < 80; k++) applyEdit(grid, registry, { tool: 'lower', x: t.x, y: t.y, radius: 0, strength: 1 }, rec);
  assert.ok(registry.isWater(grid.layers.biome[grid.idx(t.x, t.y)]!));
  assert.equal(grid.layers.vegetation[grid.idx(t.x, t.y)], 0);
});

test('painting keeps height consistent with water/land', () => {
  const { grid } = gen({ seed: 'paint' });
  const t = findLand(grid);
  const rec = new UndoRecord('p');
  applyEdit(grid, registry, { tool: 'paint', x: t.x, y: t.y, radius: 2, strength: 1, biome: 'ocean' }, rec);
  assert.ok(grid.layers.height[grid.idx(t.x, t.y)]! < SEA_LEVEL);
  applyEdit(grid, registry, { tool: 'paint', x: t.x, y: t.y, radius: 2, strength: 1, biome: 'desert' }, rec);
  assert.ok(grid.layers.height[grid.idx(t.x, t.y)]! >= SEA_LEVEL);
  assert.throws(() => applyEdit(grid, registry, { tool: 'paint', x: t.x, y: t.y, radius: 1, strength: 1, biome: 'nope' }, rec));
});

test('edits at the map edge stay in bounds', () => {
  const { grid } = gen({ seed: 'edge' });
  const rec = new UndoRecord('e');
  applyEdit(grid, registry, { tool: 'smooth', x: 0, y: 0, radius: 10, strength: 1 }, rec);
  applyEdit(grid, registry, { tool: 'raise', x: grid.width - 1, y: grid.height - 1, radius: 10, strength: 1 }, rec);
  assert.ok(rec.size > 0);
});
