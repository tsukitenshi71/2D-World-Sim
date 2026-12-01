// Seventh Sun host: runs the authoritative simulation continuously (even with no browser open), serves
// the client, and syncs players over WebSocket. Private by default: binds to 127.0.0.1 unless
// AIWORLD_HOST/--lan is given; remote players need the invite code. Admin actions only from localhost.
import { createServer, type IncomingMessage } from 'node:http';
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, renameSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { WebSocketServer, type WebSocket } from 'ws';
import { Game, DEFAULT_CONFIG, type Intent } from '../sim/game.ts';
import { generateWorld } from '../sim/worldgen.ts';
import { Realm, flushLater } from '../sim/realm.ts';
import { spawnBosses, populate } from '../sim/creatures.ts';
import { serializeGame, deserializeGame } from '../sim/save.ts';

const args = process.argv.slice(2);
const DATA = process.env.SEVENTH_DATA ?? join(process.cwd(), 'data');
const PORT = Number(process.env.SEVENTH_PORT ?? 8787);
const HOST = process.env.SEVENTH_HOST ?? (args.includes('--lan') ? '0.0.0.0' : '127.0.0.1');
const WORLD = process.env.SEVENTH_WORLD ?? 'main';
const DIST = join(process.cwd(), 'dist');
mkdirSync(join(DATA, 'worlds', WORLD), { recursive: true });

interface ServerConfig { invite: string; absence: 'live' | 'slow' | 'pause'; maxPlayers: number; seed: number; size: number; dayLengthSec: number; warEveryYears: number; daysPerSeason: number; sandbox: boolean; mandatoryWar: boolean }
const cfgPath = join(DATA, 'server.json');
const scfg: ServerConfig = { invite: randomBytes(3).toString('hex'), absence: 'slow', maxPlayers: 16, seed: Math.floor(Math.random() * 1e6), size: 192, dayLengthSec: 600, warEveryYears: 7, daysPerSeason: 7, sandbox: false, mandatoryWar: true, ...(existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, 'utf8')) : {}) };
writeFileSync(cfgPath, JSON.stringify(scfg, null, 2));
const accPath = join(DATA, 'accounts.json');
const accounts: Record<string, { id: string; name: string; role: 'admin' | 'member'; last: number }> = existsSync(accPath) ? JSON.parse(readFileSync(accPath, 'utf8')) : {};

// ------------------------------------------------------------------ world
const wdir = join(DATA, 'worlds', WORLD);
let game: Game;
if (existsSync(join(wdir, 'world.bin'))) {
  game = deserializeGame(new Uint8Array(readFileSync(join(wdir, 'world.bin'))), readFileSync(join(wdir, 'state.json'), 'utf8'));
  log(`loaded world "${WORLD}" day ${game.day.toFixed(1)}, era ${game.realm?.era}`);
} else {
  const t0 = Date.now();
  const w = generateWorld({ seed: scfg.seed, size: scfg.size });
  game = new Game(w, { ...DEFAULT_CONFIG, dayLengthSec: scfg.dayLengthSec, warEveryYears: scfg.warEveryYears, daysPerSeason: scfg.daysPerSeason, creativeAllowed: scfg.sandbox });
  game.realm = new Realm(scfg.seed); game.realm.found(game); spawnBosses(game); populate(game, w.meta.spawn[0], w.meta.spawn[1]);
  log(`generated world "${WORLD}" (${scfg.size}², seed ${scfg.seed}) in ${Date.now() - t0} ms`);
}
let saving = false;
function save() {
  if (saving) return; saving = true;
  try {
    const { world, state } = serializeGame(game);
    writeFileSync(join(wdir, 'world.bin.tmp'), world); writeFileSync(join(wdir, 'state.json.tmp'), state);
    renameSync(join(wdir, 'world.bin.tmp'), join(wdir, 'world.bin')); renameSync(join(wdir, 'state.json.tmp'), join(wdir, 'state.json'));
    writeFileSync(accPath, JSON.stringify(accounts, null, 1));
  } catch (e) { log('save failed: ' + (e as Error).message); }
  saving = false;
}

// ------------------------------------------------------------------ http
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain' };
const isLocal = (req: IncomingMessage) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
const http = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/api/status') {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(statusJson(isLocal(req))));
    return;
  }
  if (url.pathname.startsWith('/api/admin/') && req.method === 'POST') {
    if (!isLocal(req)) { res.statusCode = 403; res.end('admin only from this computer'); return; }
    const cmd = url.pathname.slice(11);
    if (cmd === 'save') save();
    if (cmd === 'invite') { scfg.invite = randomBytes(3).toString('hex'); writeFileSync(cfgPath, JSON.stringify(scfg, null, 2)); }
    if (cmd === 'absence') { scfg.absence = (url.searchParams.get('v') as ServerConfig['absence']) ?? 'slow'; writeFileSync(cfgPath, JSON.stringify(scfg, null, 2)); }
    if (cmd === 'kick') { const id = url.searchParams.get('id'); for (const c of clients) if (c.pid === id) c.ws.close(); }
    res.end('ok'); return;
  }
  let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p === '/' || p === '\\') p = '/index.html';
  const file = join(DIST, p);
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) { res.statusCode = 404; res.end(existsSync(DIST) ? 'not found' : 'client not built: run npm run build'); return; }
  res.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream');
  res.end(readFileSync(file));
});

function statusJson(local: boolean) {
  const r = game.realm!;
  return {
    world: WORLD, day: game.day, calendar: game.calendar(), era: r.era, cycle: r.cycle, war: r.war?.active ?? false, warIn: r.warCountdownDays(game),
    players: [...game.players.values()].map((p) => ({ id: p.id, name: p.name, online: p.online, title: p.prog.title(), hp: Math.round(p.hp) })),
    civs: r.civs.map((c) => ({ id: c.id, name: c.name, color: c.color, pop: r.pop(c), army: Math.round(r.armyPower(game, c)), techs: c.techs.length, food: Math.round(c.stock.food ?? 0), alive: c.alive, morale: Math.round(c.morale), buildings: c.buildings.length })),
    creatures: game.creatures.filter((c) => c.hp > 0).length, events: game.events.slice(-25), perf: { stepMs: +stepMs.toFixed(3), tickHz: TICK },
    absence: scfg.absence, ...(local ? { invite: scfg.invite, lan: HOST !== '127.0.0.1' } : {}),
  };
}

// ------------------------------------------------------------------ websocket
interface Client { ws: WebSocket; pid: string; viewer: boolean; dirty: Set<number>; budget: number; local: boolean }
const clients = new Set<Client>();
const wss = new WebSocketServer({ server: http, perMessageDeflate: true, maxPayload: 64 * 1024 });
wss.on('connection', (ws, req) => {
  let client: Client | null = null;
  const local = isLocal(req);
  ws.on('message', (raw) => {
    let m: { t: string; [k: string]: unknown };
    try { m = JSON.parse(String(raw)); } catch { return; }
    if (!client) {
      if (m.t !== 'hello') return;
      const viewer = m.viewer === true;
      if (!local && m.invite !== scfg.invite && !(typeof m.token === 'string' && accounts[m.token])) { ws.send(JSON.stringify({ t: 'denied', reason: 'invalid invite code' })); ws.close(); return; }
      if (!viewer && [...clients].filter((c) => !c.viewer).length >= scfg.maxPlayers) { ws.send(JSON.stringify({ t: 'denied', reason: 'server full' })); ws.close(); return; }
      let token = typeof m.token === 'string' && accounts[m.token] ? m.token : randomBytes(12).toString('hex');
      const name = String(m.name ?? 'Survivor').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 20) || 'Survivor';
      if (!accounts[token]) accounts[token] = { id: 'p_' + randomBytes(4).toString('hex'), name, role: Object.keys(accounts).length === 0 && local ? 'admin' : 'member', last: Date.now() };
      const acc = accounts[token]; acc.last = Date.now();
      if (viewer) token = '';
      client = { ws, pid: viewer ? '' : acc.id, viewer, dirty: new Set(), budget: 60, local };
      clients.add(client);
      if (!viewer) { const p = game.addPlayer(acc.id, acc.name); p.online = true; }
      const { world, state } = serializeGame(game);
      ws.send(world);
      ws.send(JSON.stringify({ t: 'welcome', you: client.pid, token, state, server: WORLD, role: acc.role }));
      log(`${viewer ? 'viewer' : acc.name} connected (${local ? 'local' : req.socket.remoteAddress})`);
      return;
    }
    if (m.t === 'intent' && !client.viewer) {
      if (client.budget-- <= 0) return; // rate limit
      const it = m.it as Intent;
      if (!it || typeof it !== 'object' || typeof it.t !== 'string') return;
      game.intent(client.pid, it);
    }
  });
  ws.on('close', () => {
    if (!client) return;
    clients.delete(client);
    const p = game.players.get(client.pid);
    if (p && ![...clients].some((c) => c.pid === client!.pid)) { p.online = false; game.log('leave', `${p.name} left.`); }
  });
});

// ------------------------------------------------------------------ loop
const TICK = 30;
let stepMs = 0, snapN = 0, last = performance.now();
setInterval(() => {
  const now = performance.now();
  let dt = Math.min(0.25, (now - last) / 1000); last = now;
  const online = [...game.players.values()].some((p) => p.online);
  if (!online) dt *= scfg.absence === 'pause' ? 0 : scfg.absence === 'slow' ? 0.25 : 1;
  const t0 = performance.now();
  if (dt > 0) { game.step(dt); flushLater(); }
  if (game.realm?.needsReset) resetWorld();
  stepMs = stepMs * 0.95 + (performance.now() - t0) * 0.05;
  for (const c of game.world.dirty) for (const cl of clients) cl.dirty.add(c);
  game.world.dirty.clear();
}, 1000 / TICK);

let fxSent = 0, evSent = 0;
setInterval(() => {
  snapN++;
  const fx = game.fx.slice(fxSent); fxSent = game.fx.length;
  const evs = game.events.slice(evSent); evSent = game.events.length;
  if (game.fx.length > 250) { game.fx.splice(0, 150); fxSent = game.fx.length; }
  const r = game.realm!;
  const realm: Record<string, unknown> = { era: r.era, cycle: r.cycle, cycleStartYear: r.cycleStartYear, war: r.war, quests: r.quests, civs: r.civs, legacy: r.legacy };
  if (snapN % 20 === 1) realm.npcs = r.npcs.filter((n) => n.alive);
  else realm.bodies = r.npcs.filter((n) => n.body).map((n) => [n.id, n.body]);
  for (const cl of clients) {
    cl.budget = 60;
    const me = game.players.get(cl.pid);
    const cx = me?.x ?? game.world.meta.spawn[0], cy = me?.y ?? game.world.meta.spawn[1];
    const near = (x: number, y: number, r = 64) => Math.abs(x - cx) < r && Math.abs(y - cy) < r;
    const cols: [number, number, number[], [number, number][]][] = [];
    for (const c of cl.dirty) {
      const x = c % game.world.W, y = Math.floor(c / game.world.W);
      if (!cl.viewer && !near(x, y, 96)) continue;
      cl.dirty.delete(c);
      const base = c * game.world.H;
      const dec: [number, number][] = [];
      for (let z = 0; z < game.world.H; z++) { const v = game.world.decor.get(base + z); if (v) dec.push([z, v]); }
      cols.push([x, y, Array.from(game.world.blocks.subarray(base, base + game.world.H)), dec]);
      if (cols.length > 300) break;
    }
    const msg = {
      t: 'snap', time: game.t, weather: game.weather,
      players: [...game.players.values()].filter((p) => p.online || p.id === cl.pid).map((p) => ({ ...p, prog: { ...p.prog }, input: undefined })),
      creatures: game.creatures.filter((c) => cl.viewer || near(c.x, c.y)).map((c) => ({ ...c, sp: c.sp.id })),
      containers: [...game.containers.entries()].filter(([k]) => { const c = Math.floor(k / game.world.H); return near(c % game.world.W, Math.floor(c / game.world.W), 16); }),
      drops: game.drops.filter((d) => near(d.x, d.y)), projectiles: game.projectiles, cols, realm, fx: fx.filter((f) => near(f.x, f.y, 40)), events: evs,
    };
    if (cl.ws.readyState === 1 && cl.ws.bufferedAmount < 2_000_000) cl.ws.send(JSON.stringify(msg));
  }
}, 100);

setInterval(save, 60_000);
function resetWorld() {
  const seed = (game.world.meta.seed * 31 + 7) | 0;
  const w = generateWorld({ seed, size: game.world.W });
  game.world = w; game.creatures = []; game.drops = []; game.growth.clear();
  for (const p of game.players.values()) { p.inv = p.inv.map(() => null); p.x = w.meta.spawn[0] + 0.5; p.y = w.meta.spawn[1] + 0.5; p.z = w.meta.spawn[2]; p.spawn = [p.x, p.y, p.z]; }
  game.realm!.rebirth(game); spawnBosses(game); populate(game, w.meta.spawn[0], w.meta.spawn[1]);
  const { world, state } = serializeGame(game);
  for (const cl of clients) { cl.ws.send(world); cl.ws.send(JSON.stringify({ t: 'welcome', you: cl.pid, token: '', state, server: WORLD })); }
  log('cycle lost — world regenerated');
}
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { log('saving and stopping…'); save(); process.exit(0); });

http.listen(PORT, HOST, () => {
  const url = `http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/`;
  log(`Seventh Sun host on ${url}  (invite code: ${scfg.invite}${HOST === '127.0.0.1' ? ', local only — use --lan to allow LAN players' : ''})`);
  if (args.includes('--open')) {
    const opener = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    try { spawn(opener[0] as string, opener[1] as string[], { detached: true, stdio: 'ignore' }).unref(); } catch { /* no browser */ }
  }
});
function log(s: string) { console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`); }
