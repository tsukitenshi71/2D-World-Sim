import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ClientMessageSchema, decodeBinary, encodeBinary } from '../shared/protocol.ts';
import { dateFromTick, TICKS_PER_DAY } from '../shared/sim/clock.ts';

test('valid client messages pass validation', () => {
  for (const m of [
    { type: 'setSpeed', speed: 5 },
    { type: 'setPaused', paused: true },
    { type: 'edit', strokeId: 'abc', cmd: { tool: 'raise', x: 1, y: 2, radius: 3, strength: 0.5 } },
    { type: 'inspect', x: 0, y: 0 },
  ]) assert.ok(ClientMessageSchema.safeParse(m).success, JSON.stringify(m));
});

test('invalid or hostile client messages are rejected', () => {
  for (const m of [
    { type: 'setSpeed', speed: 1e9 },
    { type: 'edit', strokeId: 'a', cmd: { tool: 'rm -rf', x: 1, y: 1, radius: 1, strength: 1 } },
    { type: 'edit', strokeId: 'a', cmd: { tool: 'raise', x: -5, y: 1, radius: 1, strength: 1 } },
    { type: 'edit', strokeId: 'a', cmd: { tool: 'raise', x: 1, y: 1, radius: 500, strength: 1 } },
    { type: 'exec', cmd: 'calc.exe' },
    { type: 'hello', name: 'x'.repeat(500) },
  ]) assert.equal(ClientMessageSchema.safeParse(m).success, false, JSON.stringify(m));
});

test('binary frames round-trip', () => {
  const payload = new Uint8Array([1, 2, 3, 250]);
  const { kind, header, payload: p } = decodeBinary(encodeBinary(2, { a: 1, s: 'ü' }, payload));
  assert.equal(kind, 2);
  assert.deepEqual(header, { a: 1, s: 'ü' });
  assert.deepEqual([...p], [...payload]);
});

test('calendar advances seasons and years', () => {
  const cal = { daysPerSeason: 10 };
  assert.equal(dateFromTick(0, cal).year, 1);
  assert.equal(dateFromTick(TICKS_PER_DAY * 10, cal).season, 'Summer');
  assert.equal(dateFromTick(TICKS_PER_DAY * 40, cal).year, 2);
  const t = dateFromTick(0, cal).timeOfDay;
  assert.ok(t > 0.25 && t < 0.35, 'worlds start in the morning');
});
