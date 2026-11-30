import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { WorldStore } from '../server/store.ts';
import type { WorldMeta } from '../shared/protocol.ts';
import { gen, registry, tempDir } from './helpers.ts';

function makeStore() {
  return new WorldStore(join(tempDir(), 'w.sqlite'));
}
function meta(id: string, grid: { width: number; height: number }): WorldMeta {
  const ts = new Date().toISOString();
  return {
    id, name: id, width: grid.width, height: grid.height, params: { seed: 's' } as WorldMeta['params'], calendar: { daysPerSeason: 10 },
    tick: 0, createdAt: ts, updatedAt: ts, parentWorldId: null, parentSnapshotId: null, origin: 'generated',
  };
}
const palette = { biomes: registry.biomes.map((b) => b.id), resources: registry.resources.map((r) => r.id) };

test('worlds round-trip through SQLite exactly', () => {
  const store = makeStore();
  const { grid } = gen({ seed: 'persist' });
  store.createWorld(meta('w_a', grid), grid, palette, { speed: 5, paused: false });
  const loaded = store.loadWorld('w_a');
  assert.equal(loaded.grid.checksum(), grid.checksum());
  assert.equal(loaded.sim.speed, 5);
  assert.deepEqual(loaded.palette, palette);
});

test('only dirty chunks are rewritten and the change persists', () => {
  const store = makeStore();
  const { grid } = gen({ seed: 'dirty' });
  const m = meta('w_b', grid);
  store.createWorld(m, grid, palette, { speed: 1, paused: false });
  grid.layers.height[5] = 7;
  m.tick = 1234;
  const n = store.saveWorld(m, grid, palette, { speed: 1, paused: true }, [grid.chunkOf(5)]);
  assert.equal(n, 1);
  const loaded = store.loadWorld('w_b');
  assert.equal(loaded.grid.layers.height[5], 7);
  assert.equal(loaded.meta.tick, 1234);
  assert.throws(() => store.saveWorld(m, grid, palette, { speed: 1, paused: true }, [grid.chunksX * grid.chunksY]));
  assert.equal(store.loadWorld('w_b').grid.checksum(), grid.checksum(), 'failed save leaves the world intact');
});

test('snapshots rewind, branch into alternate timelines and prune', () => {
  const store = makeStore();
  const { grid } = gen({ seed: 'snap' });
  const m = meta('w_c', grid);
  store.createWorld(m, grid, palette, { speed: 1, paused: false });
  m.tick = 100;
  store.saveWorld(m, grid, palette, { speed: 1, paused: false }, []);
  store.addEvent('w_c', 50, 'test.before', 'info', 'before');
  const snap = store.createSnapshot('w_c', 'checkpoint', false);
  const original = grid.checksum();
  grid.layers.height.fill(200, 0, 2048);
  m.tick = 500;
  store.saveWorld(m, grid, palette, { speed: 1, paused: false }, null);
  store.addEvent('w_c', 400, 'test.after', 'info', 'after');

  const branch = store.branchFromSnapshot(snap.id, 'w_alt', 'Alt');
  assert.equal(branch.parentWorldId, 'w_c');
  assert.equal(store.loadWorld('w_alt').grid.checksum(), original);
  assert.equal(store.loadWorld('w_alt').meta.tick, 100);
  assert.deepEqual(store.listEvents('w_alt').map((e) => e.type), ['test.before']);

  store.restoreSnapshot(snap.id);
  const rewound = store.loadWorld('w_c');
  assert.equal(rewound.grid.checksum(), original);
  assert.equal(rewound.meta.tick, 100);
  assert.ok(!store.listEvents('w_c').some((e) => e.type === 'test.after'), 'future history removed');

  for (let k = 0; k < 5; k++) store.createSnapshot('w_c', `auto ${k}`, true);
  assert.equal(store.pruneAutoSnapshots('w_c', 2), 3);
  assert.equal(store.listSnapshots('w_c').filter((s) => s.auto).length, 2);
});

test('duplicate, export and import preserve the world and history', () => {
  const store = makeStore();
  const { grid } = gen({ seed: 'export' });
  store.createWorld(meta('w_d', grid), grid, palette, { speed: 2, paused: false });
  store.addEvent('w_d', 3, 'world.created', 'important', 'hello world');
  const copy = store.duplicateWorld('w_d', 'w_copy', 'Copy');
  assert.equal(copy.origin, 'duplicate');
  assert.equal(store.loadWorld('w_copy').grid.checksum(), grid.checksum());

  const save = JSON.parse(JSON.stringify(store.exportWorld('w_d')));
  const other = makeStore();
  const imported = other.importWorld(save, 'w_imp');
  assert.equal(other.loadWorld(imported.id).grid.checksum(), grid.checksum());
  assert.equal(other.listEvents('w_imp')[0]!.message, 'hello world');
  assert.throws(() => other.importWorld({ ...save, format: 'nope' }, 'w_bad'));
  assert.throws(() => other.importWorld({ ...save, formatVersion: 99 }, 'w_bad2'));
});

test('event search filters by text and severity', () => {
  const store = makeStore();
  const { grid } = gen({ seed: 'ev' });
  store.createWorld(meta('w_e', grid), grid, palette, { speed: 1, paused: false });
  store.addEvent('w_e', 1, 'a', 'info', 'The river flooded');
  store.addEvent('w_e', 2, 'b', 'important', 'A great storm');
  store.addEvent('w_e', 3, 'c', 'critical', 'The volcano erupted');
  assert.equal(store.listEvents('w_e', { q: 'river' }).length, 1);
  assert.equal(store.listEvents('w_e', { severity: 'important' }).length, 2);
  assert.equal(store.listEvents('w_e', { q: "'; DROP TABLE events; --" }).length, 0);
  assert.equal(store.listEvents('w_e').length, 3);
});
