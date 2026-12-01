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
import { BIN_CHUNKS, BIN_WORLD, decodeBinary } from '../shared/protocol.ts';
import { CLIENT_LAYERS } from '../shared/world.ts';
import { registry, tempDir } from './helpers.ts';

const dir = tempDir();
const store = new WorldStore(join(dir, 'w.sqlite'));
const server = createServer();
const net = new NetHub(server);
const config = ConfigSchema.parse({ autosaveSeconds: 3600 });
const host = new WorldHost(store, registry, config, {
  broadcast: (m) => net.broadcast(m), broadcastBinary: (d) => net.broadcastBinary(d), clientCount: () => net.count,
});
net.host = host;
const paths = { dataDir: dir, dbFile: join(dir, 'w.sqlite'), clientDist: join(dir, 'nodist') } as Paths;
server.on('request', createHandler(host, net, paths, () => {}));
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
  const waitFor = async <T>(fn: () => T | undefined, ms = 8000): Promise<T> => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await new Promise((r) => setTimeout(r, 30));
    }
    throw new Error('timeout');
  };
  return { ws, json, bin, waitFor, send: (m: unknown) => ws.send(JSON.stringify(m)) };
}

test('a client receives hello, world metadata and the tile mirror', async () => {
  const c = connect();
  const hello = await c.waitFor(() => c.json.find((m) => m.type === 'hello'));
  assert.equal(hello.role, 'god');
  const world = await c.waitFor(() => c.json.find((m) => m.type === 'world'));
  assert.equal(world.meta.name, 'Test World');
  const frame = await c.waitFor(() => c.bin.find((b) => b.kind === BIN_WORLD));
  const raw = inflateRawSync(frame.payload);
  assert.equal(raw.length, 128 * 128 * CLIENT_LAYERS.length);
  assert.equal(raw[0], host.grid.layers.height[0]);
  c.ws.close();
});

test('edits are applied by the host and broadcast to every client; undo works', async () => {
  const a = connect();
  const b = connect();
  await a.waitFor(() => a.bin.find((f) => f.kind === BIN_WORLD));
  await b.waitFor(() => b.bin.find((f) => f.kind === BIN_WORLD));
  const i = host.grid.idx(64, 64);
  const before = host.grid.layers.height[i]!;
  a.send({ type: 'edit', strokeId: 's1', cmd: { tool: 'raise', x: 64, y: 64, radius: 2, strength: 1 } });
  a.send({ type: 'endStroke', strokeId: 's1' });
  const chunkFrame = await b.waitFor(() => b.bin.find((f) => f.kind === BIN_CHUNKS));
  assert.ok(chunkFrame.header.chunks.includes(host.grid.chunkOf(i)));
  assert.ok(host.grid.layers.height[i]! > before);
  await a.waitFor(() => a.json.find((m) => m.type === 'undoState' && m.canUndo));
  a.send({ type: 'undo' });
  await a.waitFor(() => (host.grid.layers.height[i] === before ? true : undefined));
  a.ws.close();
  b.ws.close();
});

test('invalid messages are rejected with a notice, not applied', async () => {
  const c = connect();
  await c.waitFor(() => c.json.find((m) => m.type === 'hello'));
  c.send({ type: 'edit', strokeId: 'x', cmd: { tool: 'format_c', x: 1, y: 1, radius: 1, strength: 1 } });
  c.ws.send('not json');
  const notices = await c.waitFor(() => (c.json.filter((m) => m.type === 'notice').length >= 2 ? c.json.filter((m) => m.type === 'notice') : undefined));
  assert.ok(notices.every((n) => n.level === 'error'));
  c.ws.close();
});

test('time advances while no browser is connected, and speed/pause controls work', async () => {
  const t0 = host.meta.tick;
  await new Promise((r) => setTimeout(r, 600));
  assert.ok(host.meta.tick > t0, 'simulation runs headless');
  host.setPaused(true);
  const t1 = host.meta.tick;
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(host.meta.tick, t1);
  host.setPaused(false);
});

test('simulation steps are deterministic from the same state', () => {
  const t = host.meta.tick;
  host.setPaused(true);
  const saved = Object.fromEntries(Object.entries(host.grid.layers).map(([k, v]) => [k, v.slice()]));
  const fauna = host.animals.serialize();
  for (let k = 0; k < 300; k++) host.step();
  const sumA = host.grid.checksum();
  for (const [k, v] of Object.entries(saved)) host.grid.layers[k as keyof typeof host.grid.layers].set(v);
  host.meta.tick = t;
  host.animals.load(fauna);
  for (let k = 0; k < 300; k++) host.step();
  assert.equal(host.grid.checksum(), sumA);
  host.setPaused(false);
});

test('REST: status, checkpoints, branching and export', async () => {
  const status = await (await fetch(`${base}/api/status`)).json();
  assert.equal(status.world.name, 'Test World');
  const snap = await (await fetch(`${base}/api/snapshots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label: 'cp' }) })).json();
  assert.ok(snap.snapshot.id > 0);
  const br = await fetch(`${base}/api/snapshots/${snap.snapshot.id}/branch`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Alt', activate: false }) });
  assert.equal(br.status, 201);
  const worlds = await (await fetch(`${base}/api/worlds`)).json();
  assert.equal(worlds.worlds.length, 2);
  const exp = await fetch(`${base}/api/worlds/${host.meta.id}/export`);
  assert.equal(exp.status, 200);
  assert.ok((await exp.arrayBuffer()).byteLength > 1000);
  const bad = await fetch(`${base}/api/worlds`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '', size: 'galactic' }) });
  assert.equal(bad.status, 400);
  const missing = await fetch(`${base}/api/nope`);
  assert.equal(missing.status, 404);
});

test('wildlife is populated, streamed to clients, spawnable and persisted', async () => {
  assert.ok(host.animals.count > 0, 'world has animals');
  const c = connect();
  await c.waitFor(() => c.bin.find((f) => f.kind === BIN_WORLD));
  const ent = await c.waitFor(() => c.bin.find((f) => f.kind === 3));
  assert.equal(inflateRawSync(ent.payload).length, ent.header.count * 12);
  const before = host.animals.count;
  // find land
  let lx = -1, ly = -1;
  for (let i = 0; i < host.grid.size && lx < 0; i++) if (!host.reg.isWater(host.grid.layers.biome[i]!)) { lx = i % host.grid.width; ly = Math.floor(i / host.grid.width); }
  c.send({ type: 'spawn', species: 'bear', x: lx, y: ly, count: 2 });
  await c.waitFor(() => (host.animals.count > before ? true : undefined));
  host.save('manual');
  const stored = store.loadEntities(host.meta.id)!;
  assert.ok(stored.length > 100);
  c.ws.close();
});
