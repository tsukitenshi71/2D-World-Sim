// Integration: real HTTP + WebSocket host in-process, as browsers use it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import WebSocket from 'ws';
import { ConfigSchema, type Paths } from '../server/config.ts';
import { createHandler } from '../server/http.ts';
import { WorldHost } from '../server/host.ts';
import { NetHub } from '../server/net.ts';
import { WorldStore } from '../server/store.ts';
import { BIN_CHUNKS, decodeBinary } from '../shared/protocol.ts';
import { CHUNK_BYTES } from '../shared/game/world.ts';
import { registry, tempDir } from './helpers.ts';

const dir = tempDir();
const store = new WorldStore(join(dir, 'w.sqlite'));
const server = createServer();
const net = new NetHub(server);
const host = new WorldHost(store, registry, ConfigSchema.parse({ autosaveSeconds: 3600 }), {
  broadcast: (m) => net.broadcast(m), clients: () => net.clients(), clientCount: () => net.count,
});
net.host = host;
server.on('request', createHandler(host, net, { dataDir: dir, dbFile: join(dir, 'w.sqlite'), clientDist: join(dir, 'nodist') } as Paths, () => {}));
await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
const port = (server.address() as { port: number }).port;
const base = `http://127.0.0.1:${port}`;
await host.createWorld({ name: 'Test World', params: { seed: 'host', width: 128, height: 128 } });
host.start();
after(() => {
  host.stop();
  net.closeAll();
  server.close();
  store.close();
});

function connect() {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const json: any[] = [];
  const bin: ReturnType<typeof decodeBinary>[] = [];
  ws.on('message', (d, isBin) => (isBin ? bin.push(decodeBinary(new Uint8Array(d as Buffer))) : json.push(JSON.parse(d.toString()))));
  const waitFor = async <T>(fn: () => T | undefined | false, ms = 8000): Promise<T> => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('timeout');
  };
  const open = new Promise((r) => ws.on('open', r));
  return { ws, json, bin, waitFor, open, send: async (m: unknown) => { await open; ws.send(JSON.stringify(m)); } };
}

test('join → move → stream chunks → mine, all server-authoritative', async () => {
  const c = connect();
  const world = await c.waitFor(() => c.json.find((m) => m.type === 'world'));
  assert.equal(world.meta.kind, 'layered');
  await c.send({ type: 'join', key: 'test-key-123', name: 'Tester' });
  const you = await c.waitFor(() => c.json.find((m) => m.type === 'you'));
  const me = await c.waitFor(() => c.json.find((m) => m.type === 'me'));
  assert.ok(me.me.inventory.some((s: any) => s?.item === 'stone_pickaxe'));
  const p = host.game.players.get(you.playerId)!;
  // clear space and walk right
  const cx = Math.floor(p.x);
  const cy = Math.floor(p.y);
  for (let dx = -2; dx <= 4; dx++) for (let dy = -1; dy <= 1; dy++) host.world.block[host.world.idx(cx + dx, cy + dy, 0)] = 0;
  const x0 = p.x;
  await c.send({ type: 'input', mx: 1, my: 0, run: false, seq: 1 });
  await c.waitFor(() => p.x > x0 + 1);
  await c.send({ type: 'input', mx: 0, my: 0, run: false, seq: 2 });
  // subscribe to the chunk we're in
  const chunk = host.world.chunkId(cx, cy, 0);
  await c.send({ type: 'view', z: 0, chunks: [chunk] });
  const frame = await c.waitFor(() => c.bin.find((f) => f.kind === BIN_CHUNKS && f.header.chunks.includes(chunk)));
  assert.equal(inflateRawSync(frame.payload).length, frame.header.chunks.length * CHUNK_BYTES);
  // mine a rock next to the player
  await new Promise((r) => setTimeout(r, 300));
  const tx = Math.floor(p.x) + 1;
  const ty = Math.floor(p.y);
  host.world.block[host.world.idx(tx, ty, 0)] = registry.blockIdx('boulder')!;
  const before = c.bin.length;
  for (let k = 0; k < 8 && host.world.block[host.world.idx(tx, ty, 0)]; k++) {
    await c.send({ type: 'act', action: { type: 'use', x: tx, y: ty } });
    await new Promise((r) => setTimeout(r, 420));
  }
  assert.equal(host.world.block[host.world.idx(tx, ty, 0)], 0, 'boulder mined');
  await c.waitFor(() => c.bin.length > before, 3000);
  const me2 = await c.waitFor(() => [...c.json].reverse().find((m) => m.type === 'me' && m.me.inventory.some((s: any) => s?.item === 'stone')));
  assert.ok(me2);
  c.ws.close();
  await c.waitFor(() => !host.game.players.has(you.playerId));
  // reconnecting restores the character
  const c2 = connect();
  await c2.send({ type: 'join', key: 'test-key-123', name: '' });
  const me3 = await c2.waitFor(() => c2.json.find((m) => m.type === 'me'));
  assert.ok(me3.me.inventory.some((s: any) => s?.item === 'stone'), 'inventory persisted');
  c2.ws.close();
});

test('invalid messages and impossible actions are rejected', async () => {
  const c = connect();
  await c.send({ type: 'act', action: { type: 'give', item: 'gold_bar' } });
  await c.send({ type: 'act', action: { type: 'use', x: 1, y: 1 } });
  const notices = await c.waitFor(() => (c.json.filter((m) => m.type === 'notice').length >= 2 ? c.json.filter((m) => m.type === 'notice') : undefined));
  assert.ok(notices.every((n) => n.level === 'error'));
  await c.send({ type: 'join', key: 'reach-key-1', name: 'Reach' });
  await c.waitFor(() => c.json.find((m) => m.type === 'you'));
  await c.send({ type: 'act', action: { type: 'use', x: 1, y: 1 } });
  const r = await c.waitFor(() => c.json.find((m) => m.type === 'result'));
  assert.equal(r.error, 'Too far away');
  c.ws.close();
});

test('the world clock runs with nobody connected; REST works', async () => {
  const t0 = host.meta.tick;
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(host.meta.tick > t0);
  const st = await (await fetch(`${base}/api/stats/world`)).json();
  assert.equal(st.levels.length, host.world.levels);
  const map = await fetch(`${base}/api/map?z=1`);
  assert.equal(map.headers.get('content-type'), 'image/png');
  const snap = await (await fetch(`${base}/api/snapshots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label: 'cp' }) })).json();
  assert.ok(snap.snapshot.id > 0);
  const exp = await fetch(`${base}/api/worlds/${host.meta.id}/export`);
  assert.equal(exp.status, 200);
  assert.equal((await fetch(`${base}/api/worlds`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '' }) })).status, 400);
});

test('players receive creatures and the realm; a won war advances the world to the next era with characters kept', async () => {
  const c = connect();
  await c.send({ type: 'join', key: 'era-key-1234', name: 'Victor' });
  const realm = await c.waitFor(() => c.json.find((m) => m.type === 'realm'));
  assert.equal(realm.realm.era, 1);
  assert.equal(realm.realm.factions.length, 5);
  await c.send({ type: 'view', z: 0, chunks: Array.from({ length: 16 }, (_, k) => k) });
  await c.waitFor(() => c.json.find((m) => m.type === 'creatures'));
  // finish the war in the players' favour and let the (zero-length) maintenance end
  const r = host.director.realm;
  for (const f of r.rivals) {
    f.alive = false;
  }
  r.state.phase = 'war';
  r.state.warStartDay = 0;
  (r as unknown as { finish(o: string, d: number, ctx: object, out: unknown[]): void }).finish('advance', 0, { now: Date.now() - 10, maintenanceMs: 0 }, []);
  host.save('manual');
  const oldId = host.meta.id;
  await c.waitFor(() => host.meta.id !== oldId && !host.busy, 20000);
  assert.equal(host.director.era, 2);
  assert.equal(host.meta.params.era, 2);
  assert.match(host.meta.name, /Continents Divide/);
  assert.ok(store.loadPlayer(host.meta.id, 'era-key-1234'), 'the character moved to the new world');
  c.ws.close();
});
