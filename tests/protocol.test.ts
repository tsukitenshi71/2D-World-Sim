import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ClientMessageSchema, decodeBinary, encodeBinary } from '../shared/protocol.ts';
import { dateFromTick, TICKS_PER_DAY } from '../shared/sim/clock.ts';

test('valid client messages pass validation', () => {
  for (const m of [
    { type: 'join', key: 'abcdefgh12', name: 'Ada' },
    { type: 'input', mx: 1, my: -0.5, run: true, seq: 4 },
    { type: 'act', action: { type: 'use', x: 3, y: 4 } },
    { type: 'act', action: { type: 'craft', recipe: 'torch' } },
    { type: 'view', z: 1, chunks: [1, 2, 3] },
    { type: 'setSpeed', speed: 5 },
  ]) assert.ok(ClientMessageSchema.safeParse(m).success, JSON.stringify(m));
});

test('hostile messages are rejected', () => {
  for (const m of [
    { type: 'input', mx: 50, my: 0, run: false, seq: 1 },
    { type: 'act', action: { type: 'give', item: 'gold_bar', count: 999 } },
    { type: 'act', action: { type: 'use', x: -1, y: 4 } },
    { type: 'view', z: 1, chunks: new Array(5000).fill(1) },
    { type: 'exec', cmd: 'calc.exe' },
  ]) assert.equal(ClientMessageSchema.safeParse(m).success, false, JSON.stringify(m));
});

test('binary frames round-trip', () => {
  const { kind, header, payload } = decodeBinary(encodeBinary(2, { a: 1 }, new Uint8Array([1, 2, 3])));
  assert.equal(kind, 2);
  assert.deepEqual(header, { a: 1 });
  assert.deepEqual([...payload], [1, 2, 3]);
});

test('calendar advances seasons and years', () => {
  const cal = { daysPerSeason: 10 };
  assert.equal(dateFromTick(TICKS_PER_DAY * 10, cal).season, 'Summer');
  assert.equal(dateFromTick(TICKS_PER_DAY * 40, cal).year, 2);
});
