import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { WorldStore } from '../server/store.ts';
import type { WorldMeta } from '../shared/protocol.ts';
import { defaultGenParams } from '../shared/game/world.ts';
import { gen, registry, tempDir } from './helpers.ts';

const store = () => new WorldStore(join(tempDir(), 'w.sqlite'));
const palette = { floors: registry.floors.map((f) => f.id), blocks: registry.blocks.map((b) => b.id), liquids: registry.liquids.map((l) => l.id) };
function meta(id: string, w: { width: number; height: number; levels: number }): WorldMeta {
  const ts = new Date().toISOString();
  return { id, name: id, kind: 'layered', width: w.width, height: w.height, levels: w.levels, params: defaultGenParams({ seed: 's' }), calendar: { daysPerSeason: 10 }, tick: 0, spawn: { x: 1, y: 1, z: 0 }, createdAt: ts, updatedAt: ts, parentWorldId: null, parentSnapshotId: null, origin: 'generated' };
}

test('layered worlds round-trip exactly; dirty chunks save incrementally', () => {
  const s = store();
  const { world } = gen({ seed: 'p' });
  const m = meta('w_a', world);
  s.createWorld(m, world, palette, { speed: 2, paused: false });
  assert.equal(s.loadWorld('w_a').world.checksum(), world.checksum());
  world.block[world.idx(5, 5, 2)] = 3;
  assert.equal(s.saveWorld(m, world, palette, { speed: 2, paused: false }, [world.chunkId(5, 5, 2)]), 1);
  assert.equal(s.loadWorld('w_a').world.block[world.idx(5, 5, 2)], 3);
  assert.throws(() => s.saveWorld(m, world, palette, { speed: 1, paused: false }, [world.totalChunks]));
});

test('players persist per world and are copied with duplicates', () => {
  const s = store();
  const { world } = gen({ seed: 'q' });
  s.createWorld(meta('w_b', world), world, palette, { speed: 1, paused: false });
  s.savePlayer('w_b', 'key1', 'Ada', { x: 3, hunger: 55 });
  assert.deepEqual(s.loadPlayer('w_b', 'key1'), { x: 3, hunger: 55 });
  s.duplicateWorld('w_b', 'w_c', 'Copy');
  assert.deepEqual(s.loadPlayer('w_c', 'key1'), { x: 3, hunger: 55 });
  assert.equal(s.listPlayers('w_b')[0]!.name, 'Ada');
});

test('snapshots rewind and branch; export/import round-trips', () => {
  const s = store();
  const { world } = gen({ seed: 'r' });
  const m = meta('w_d', world);
  s.createWorld(m, world, palette, { speed: 1, paused: false });
  const snap = s.createSnapshot('w_d', 'cp', false);
  const sum = world.checksum();
  world.block.fill(1, 0, 4000);
  s.saveWorld(m, world, palette, { speed: 1, paused: false }, null);
  s.branchFromSnapshot(snap.id, 'w_alt', 'Alt');
  assert.equal(s.loadWorld('w_alt').world.checksum(), sum);
  s.restoreSnapshot(snap.id);
  assert.equal(s.loadWorld('w_d').world.checksum(), sum);
  s.savePlayer('w_d', 'k', 'Bo', { name: 'Bo' });
  const other = store();
  const imp = other.importWorld(JSON.parse(JSON.stringify(s.exportWorld('w_d'))), 'w_imp');
  assert.equal(other.loadWorld(imp.id).world.checksum(), sum);
  assert.deepEqual(other.loadPlayer('w_imp', 'k'), { name: 'Bo' });
});

test('event search filters by text and severity', () => {
  const s = store();
  const { world } = gen({ seed: 'e' });
  s.createWorld(meta('w_e', world), world, palette, { speed: 1, paused: false });
  s.addEvent('w_e', 1, 'a', 'info', 'The river flooded');
  s.addEvent('w_e', 2, 'b', 'critical', 'The volcano erupted');
  assert.equal(s.listEvents('w_e', { q: 'river' }).length, 1);
  assert.equal(s.listEvents('w_e', { severity: 'critical' }).length, 1);
  assert.equal(s.listEvents('w_e', { q: "'; DROP TABLE events; --" }).length, 0);
});
