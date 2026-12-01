// WorldHost: owns the active world and the authoritative Game. Runs a fixed
// 30 Hz physics loop plus the world clock independently of any browser,
// streams chunks to subscribed clients, autosaves and checkpoints.
import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import { deflateRaw } from 'node:zlib';
import { promisify } from 'node:util';
import type { ContentRegistry } from '../shared/content/registry.ts';
import { Game, type Action, type Player, type PlayerSave } from '../shared/game/game.ts';
import { Director } from '../shared/sim/director.ts';
import { eraName, type RealmState } from '../shared/sim/realm.ts';
import { PHYS_DT, PHYS_HZ, type Appearance, type MoveInput } from '../shared/game/player.ts';
import { renderMap } from '../shared/game/map.ts';
import { CHUNK_BYTES, TileWorld, defaultGenParams, type WorldGenParams } from '../shared/game/world.ts';
import { BIN_CHUNKS, encodeBinary, type ChunksFrameHeader, type EventSeverity, type ServerMessage, type SimStatus, type WorldEvent, type WorldMeta } from '../shared/protocol.ts';
import { BASE_TICKS_PER_SECOND, DEFAULT_DAYS_PER_SEASON, SPEEDS, TICKS_PER_DAY, dateFromTick, formatDate } from '../shared/sim/clock.ts';
import type { HostConfig } from './config.ts';
import { encodePng } from './png.ts';
import type { Palette, SimState, WorldStore } from './store.ts';

const deflateRawAsync = promisify(deflateRaw);
const LOOP_MS = 1000 / PHYS_HZ;
const MAX_UNDO_PLAYERS = 0;
void MAX_UNDO_PLAYERS;

export interface PerfSample {
  t: number;
  tickMs: number;
  physMs: number;
  tps: number;
  rssMb: number;
  heapMb: number;
  clients: number;
  players: number;
  chunksSent: number;
}

/** Per-connection streaming state, owned by the net layer but used by the host. */
export interface StreamClient {
  id: string;
  playerId: string | null;
  z: number;
  /** chunk ids the client wants */
  wanted: Set<number>;
  /** chunk ids already sent (and still current) */
  sent: Set<number>;
  sendJson(msg: ServerMessage): void;
  sendBinary(data: Uint8Array): void;
  lastMeRev: number;
}

export interface HostHooks {
  broadcast(msg: ServerMessage): void;
  clients(): Iterable<StreamClient>;
  clientCount(): number;
}

export function makeWorldId(): string {
  return `w_${randomUUID().slice(0, 8)}`;
}

export function generateInWorker(params: WorldGenParams, reg: ContentRegistry): Promise<{ world: TileWorld; spawn: WorldMeta['spawn']; report: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./genworker.ts', import.meta.url), { workerData: { params, registry: reg.toDTO() } });
    worker.on('message', (m) => {
      if (m.type !== 'done') return;
      const w = new TileWorld(params.width, params.height, m.levels);
      w.floor.set(m.floor);
      w.block.set(m.block);
      w.liquid.set(m.liquid);
      w.liquidType.set(m.liquidType);
      w.biome.set(m.biome);
      resolve({ world: w, spawn: m.report.spawn, report: m.report });
      void worker.terminate();
    });
    worker.on('error', reject);
    worker.on('exit', (code) => code !== 0 && reject(new Error(`Generator exited with code ${code}`)));
  });
}

export class WorldHost {
  meta!: WorldMeta;
  world!: TileWorld;
  game!: Game;
  director!: Director;
  private realmRev = -1;
  private lastRealm = 0;
  private carry: { cycle: number; stats: RealmState['stats'] } | null = null;
  sim: SimState = { speed: 1, paused: false };
  readonly store: WorldStore;
  readonly reg: ContentRegistry;
  readonly config: HostConfig;
  readonly hooks: HostHooks;
  private dirtySave = new Set<number>();
  private dirtyNet = new Set<number>();
  private timer?: NodeJS.Timeout;
  private lastLoop = 0;
  private physDebt = 0;
  private tickDebt = 0;
  private lastSave = Date.now();
  private lastStatus = 0;
  private lastPlayers = 0;
  private lastStream = 0;
  private window = { ticks: 0, tickMs: 0, physMs: 0, start: Date.now(), sent: 0 };
  private stats = { tps: 0, tickMs: 0, physMs: 0, lagging: false };
  readonly perf: PerfSample[] = [];
  private lastCheckpointYear = 0;
  private playerFrames = 0;
  private mapCache = new Map<number, { png: Buffer; at: number }>();
  private mapDirty = new Set<number>();
  busy: string | null = null;
  readonly startedAt = Date.now();
  lastSaveAt: string | null = null;
  lastSaveMs = 0;

  constructor(store: WorldStore, reg: ContentRegistry, config: HostConfig, hooks: HostHooks) {
    this.store = store;
    this.reg = reg;
    this.config = config;
    this.hooks = hooks;
  }

  get palette(): Palette {
    return { floors: this.reg.floors.map((f) => f.id), blocks: this.reg.blocks.map((b) => b.id), liquids: this.reg.liquids.map((l) => l.id) };
  }

  hasWorld(): boolean {
    return !!this.meta;
  }

  // ---------------------------------------------------------------- lifecycle
  load(id: string): void {
    const stored = this.store.loadWorld(id);
    this.remapPalette(stored.world, stored.palette);
    this.install(stored.meta, stored.world, stored.sim);
    this.store.setSetting('active_world', id);
  }

  private remapPalette(world: TileWorld, pal: Palette): void {
    const cur = this.palette;
    if (pal.floors.join() === cur.floors.join() && pal.blocks.join() === cur.blocks.join() && pal.liquids.join() === cur.liquids.join()) return;
    const fm = new Uint16Array(pal.floors.map((id) => this.reg.floorIdx(id) ?? 1));
    const bm = new Uint16Array(pal.blocks.map((id) => this.reg.blockIdx(id) ?? 0));
    const lm = new Uint8Array(pal.liquids.map((id) => this.reg.liquidIdx(id) ?? 0));
    world.remap(fm, bm, lm);
  }

  private install(meta: WorldMeta, world: TileWorld, sim: SimState): void {
    // save players of the previous world
    if (this.game) for (const p of this.game.players.values()) this.savePlayer(p);
    this.meta = meta;
    this.world = world;
    this.sim = { speed: (SPEEDS as readonly number[]).includes(sim.speed) ? sim.speed : 1, paused: !!sim.paused };
    this.dirtySave.clear();
    this.dirtyNet.clear();
    this.mapCache.clear();
    this.physDebt = 0;
    this.tickDebt = 0;
    this.lastCheckpointYear = dateFromTick(meta.tick, meta.calendar).year;
    this.game = new Game(world, this.reg, meta.spawn, meta.params.seed, {
      touch: (x, y, z) => this.touch(x, y, z),
      event: (type, sev, msg, data) => this.logEvent(type, sev, msg, data),
    });
    const ent = this.readEntities();
    this.game.loadEntities(ent?.game ?? null);
    this.director = new Director(this.game, ent?.realm ?? null, meta.params.era ?? 1, {
      seed: meta.params.seed, daysPerYear: meta.calendar.daysPerSeason * 4, maintenanceMs: this.config.eraMaintenanceHours * 3600_000,
      event: (type, level, text, data) => this.logEvent(type, level, text, data),
    });
    if (this.carry && !ent?.realm) {
      this.director.realm.state.cycle = this.carry.cycle;
      this.director.realm.state.stats = { ...this.carry.stats, bestEra: Math.max(this.carry.stats.bestEra, this.director.era) };
    }
    this.carry = null;
    this.realmRev = -1;
    this.syncClock();
  }

  private readEntities(): { game?: Parameters<Game['loadEntities']>[0]; realm?: RealmState } | null {
    try {
      const raw = this.store.loadEntities(this.meta.id);
      return raw ? JSON.parse(new TextDecoder().decode(raw)) : null;
    } catch {
      return null;
    }
  }

  private writeEntities(): void {
    const data = { v: 1, game: this.game.saveEntities(), realm: this.director.save() };
    this.store.saveEntities(this.meta.id, new TextEncoder().encode(JSON.stringify(data)));
  }

  /** Push the calendar into the game (creatures sleep at night, recipes follow the era). */
  private syncClock(): void {
    const d = dateFromTick(this.meta.tick, this.meta.calendar);
    const day = Math.floor(this.meta.tick / TICKS_PER_DAY);
    this.game.setClock(day, d.timeOfDay, this.era());
    this.director?.onClock(day, Date.now());
  }

  era(): number {
    return this.director?.era ?? this.meta?.params.era ?? 1;
  }

  /** Era change: after the maintenance window, the next world is generated (next era on victory, era 1 on defeat). */
  private async eraTransition(): Promise<void> {
    if (this.busy) return;
    const realm = this.director.realm;
    const next = realm.nextEra();
    const advance = realm.state.outcome === 'advance';
    const old = this.meta;
    const players = this.store.listPlayers(old.id).map((p) => ({ key: p.key, save: this.store.loadPlayer(old.id, p.key) as PlayerSave | null }));
    for (const p of this.game.players.values()) this.savePlayer(p);
    this.save('switch');
    this.carry = { cycle: realm.state.cycle + 1, stats: realm.state.stats };
    const base = old.name.replace(/ — .*$/, '');
    const meta = await this.createWorld({
      name: `${base} — ${eraName(next)}`, params: { ...old.params, seed: Math.random().toString(36).slice(2, 10), era: next }, daysPerSeason: old.calendar.daysPerSeason,
    });
    // characters: on victory they keep skills and belongings; on defeat everyone starts over (fresh starter kit)
    if (advance) {
      for (const p of players) {
        if (!p.save) continue;
        this.store.savePlayer(meta.id, p.key, p.save.name, { ...p.save, x: meta.spawn.x, y: meta.spawn.y, z: 0, spawn: { ...meta.spawn } });
      }
    }
    this.logEvent('realm.new_era', 'critical', advance ? `The world rises into the ${eraName(next)}.` : 'The world is reborn in the Age of Dinosaurs.', { era: next });
  }

  /** Admin/testing: jump straight to the war, or end maintenance now. */
  realmCommand(cmd: 'war' | 'end-maintenance'): void {
    const day = Math.floor(this.meta.tick / TICKS_PER_DAY);
    if (cmd === 'war') {
      this.director.realm.startWarNow(day, this.meta.calendar.daysPerSeason * 4);
      this.director.realm.state.lastDay = day - 1;
      this.director.onClock(day + 1, Date.now());
    } else if (this.director.inMaintenance) this.director.realm.state.maintenanceUntil = Date.now();
    this.director.rev++;
  }

  async createWorld(opts: { name: string; params: Partial<WorldGenParams>; daysPerSeason?: number; activate?: boolean }): Promise<WorldMeta> {
    if (this.busy) throw new Error(`Host is busy: ${this.busy}`);
    this.busy = `Generating "${opts.name}"`;
    this.hooks.broadcast({ type: 'worldLoading', message: this.busy });
    try {
      const params = defaultGenParams(opts.params);
      const { world, spawn, report } = await generateInWorker(params, this.reg);
      const ts = new Date().toISOString();
      const meta: WorldMeta = {
        id: makeWorldId(), name: opts.name, kind: 'layered', width: params.width, height: params.height, levels: world.levels, params,
        calendar: { daysPerSeason: opts.daysPerSeason ?? DEFAULT_DAYS_PER_SEASON }, tick: 0, spawn, createdAt: ts, updatedAt: ts,
        parentWorldId: null, parentSnapshotId: null, origin: 'generated',
      };
      this.store.createWorld(meta, world, this.palette, { speed: 1, paused: false });
      this.store.saveBiomes(meta.id, world.biome);
      this.store.setThumbnail(meta.id, this.thumbnail(world));
      this.store.addEvent(meta.id, 0, 'world.created', 'important',
        `The world "${meta.name}" was shaped from seed "${params.seed}" (${params.width}×${params.height}, ${world.levels - 1} cave levels).`,
        { seed: params.seed, ms: report.ms });
      if (opts.activate !== false) await this.activate(meta.id);
      return meta;
    } finally {
      this.busy = null;
    }
  }

  async activate(id: string): Promise<void> {
    if (this.meta) this.save('switch');
    this.load(id);
    this.logEvent('host.world_loaded', 'info', `World "${this.meta.name}" loaded at ${formatDate(dateFromTick(this.meta.tick, this.meta.calendar))}.`);
    this.sendWorldToAll();
  }

  start(): void {
    this.lastLoop = performance.now();
    this.timer = setInterval(() => this.loop(), LOOP_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  // ------------------------------------------------------------------- loop
  private loop(): void {
    const now = performance.now();
    const dt = Math.min(500, now - this.lastLoop);
    this.lastLoop = now;
    if (!this.meta || this.busy) return;
    const maint = this.director?.inMaintenance;
    if (maint && Date.now() >= (this.director.realm.state.maintenanceUntil ?? 0)) void this.eraTransition();
    const paused = maint || this.sim.paused || (this.config.pauseWhenNoClients && this.hooks.clientCount() === 0);
    if (!paused) {
      // player physics in real time
      const p0 = performance.now();
      this.physDebt += dt / 1000;
      let steps = 0;
      while (this.physDebt >= PHYS_DT && steps < 6) {
        this.game.step();
        this.physDebt -= PHYS_DT;
        steps++;
      }
      if (this.physDebt > PHYS_DT * 6) this.physDebt = 0;
      this.window.physMs += performance.now() - p0;
      // world clock at speed
      const t0 = performance.now();
      this.tickDebt += (dt / 1000) * BASE_TICKS_PER_SECOND * this.sim.speed;
      let ran = 0;
      while (this.tickDebt >= 1 && performance.now() - t0 < 20) {
        this.worldTick();
        this.tickDebt -= 1;
        ran++;
      }
      const maxDebt = BASE_TICKS_PER_SECOND * this.sim.speed * 0.5;
      this.stats.lagging = this.tickDebt > maxDebt;
      if (this.tickDebt > maxDebt) this.tickDebt = maxDebt;
      this.window.ticks += ran;
      this.window.tickMs += performance.now() - t0;
    }
    const wall = Date.now();
    if (wall - this.lastPlayers >= 50) {
      this.lastPlayers = wall;
      this.sendPlayers();
    }
    if (wall - this.lastStream >= 100) {
      this.lastStream = wall;
      void this.stream();
    }
    if (wall - this.window.start >= 1000) this.sampleStats(wall);
    if (this.director && (this.director.rev !== this.realmRev || wall - this.lastRealm >= 3000)) {
      this.realmRev = this.director.rev;
      this.lastRealm = wall;
      this.hooks.broadcast({ type: 'realm', realm: this.director.view(Math.floor(this.meta.tick / TICKS_PER_DAY)) });
    }
    if (wall - this.lastStatus >= 250) {
      this.lastStatus = wall;
      this.hooks.broadcast({ type: 'sim', sim: this.status() });
    }
    if (wall - this.lastSave >= this.config.autosaveSeconds * 1000) this.save('autosave');
  }

  private sampleStats(wall: number): void {
    const secs = (wall - this.window.start) / 1000;
    this.stats.tps = this.window.ticks / secs;
    this.stats.tickMs = this.window.ticks ? this.window.tickMs / this.window.ticks : 0;
    this.stats.physMs = this.window.physMs / secs / PHYS_HZ;
    const mem = process.memoryUsage();
    this.perf.push({
      t: wall, tickMs: this.stats.tickMs, physMs: this.stats.physMs, tps: this.stats.tps, rssMb: mem.rss / 1048576, heapMb: mem.heapUsed / 1048576,
      clients: this.hooks.clientCount(), players: this.game.players.size, chunksSent: this.window.sent,
    });
    if (this.perf.length > 600) this.perf.shift();
    this.window = { ticks: 0, tickMs: 0, physMs: 0, start: wall, sent: 0 };
  }

  /** One world-clock tick (calendar now; ecosystems and civilizations plug in here). */
  worldTick(): void {
    const prev = dateFromTick(this.meta.tick, this.meta.calendar);
    this.meta.tick++;
    const cur = dateFromTick(this.meta.tick, this.meta.calendar);
    if (this.meta.tick % 10 === 0) this.syncClock();
    if (cur.year !== prev.year) this.logEvent('calendar.new_year', 'info', `Year ${cur.year} begins.`, { year: cur.year });
    else if (cur.seasonIndex !== prev.seasonIndex) this.logEvent('calendar.season', 'info', `${cur.season} arrives.`, { season: cur.season });
    const every = this.config.checkpointEveryYears;
    if (every > 0 && cur.year - this.lastCheckpointYear >= every) {
      this.lastCheckpointYear = cur.year;
      this.checkpoint(`Start of year ${cur.year}`, true);
    }
  }

  private touch(x: number, y: number, z: number): void {
    if (!this.world.inBounds(x, y, z)) return;
    const c = this.world.chunkId(x, y, z);
    this.dirtySave.add(c);
    this.dirtyNet.add(c);
    this.mapDirty.add(z);
  }

  status(): SimStatus {
    return {
      tick: this.meta?.tick ?? 0, speed: this.sim.speed, paused: this.sim.paused, tps: Math.round(this.stats.tps * 10) / 10,
      tickMs: Math.round(this.stats.tickMs * 1000) / 1000, lagging: this.stats.lagging, population: 0, civilizations: 0, fauna: this.game?.creatures.list.size ?? 0,
      players: this.game?.players.size ?? 0,
    };
  }

  setSpeed(speed: number): void {
    this.sim.speed = speed;
    this.tickDebt = 0;
    this.hooks.broadcast({ type: 'sim', sim: this.status() });
  }

  setPaused(paused: boolean, who = 'Someone'): void {
    if (this.sim.paused === paused) return;
    this.sim.paused = paused;
    this.logEvent(paused ? 'host.paused' : 'host.resumed', 'info', `${who} ${paused ? 'paused' : 'resumed'} time.`);
    this.hooks.broadcast({ type: 'sim', sim: this.status() });
  }

  // ---------------------------------------------------------------- players
  joinPlayer(key: string, name: string, appearance?: Partial<Appearance>): Player {
    const save = this.store.loadPlayer(this.meta.id, key) as PlayerSave | null;
    const p = this.game.join(key, name, appearance, save);
    this.savePlayer(p);
    return p;
  }

  leavePlayer(id: string): void {
    const p = this.game.players.get(id);
    if (!p) return;
    this.savePlayer(p);
    this.game.leave(id);
    this.logEvent('player.left', 'info', `${p.name} left the world.`);
  }

  private savePlayer(p: Player): void {
    if (!this.meta) return;
    this.store.savePlayer(this.meta.id, p.key, p.name, this.game.save(p));
  }

  input(playerId: string, input: MoveInput): void {
    this.game.setInput(playerId, input);
  }

  act(playerId: string, action: Action) {
    return this.game.act(playerId, action);
  }

  // ------------------------------------------------------------- streaming
  private sendPlayers(): void {
    const list = [...this.game.players.values()].map((p) => this.game.view(p));
    const msg: ServerMessage = { type: 'players', t: Date.now(), list };
    const dmg = this.game.damageList();
    const sendCreatures = (this.playerFrames = (this.playerFrames + 1) % 2) === 0;
    const t = Date.now();
    for (const c of this.hooks.clients()) {
      c.sendJson(msg);
      if (sendCreatures && c.wanted.size) {
        const list = this.game.creatures.encode((cr) => cr.z === c.z && c.wanted.has(this.world.chunkId(Math.floor(cr.x), Math.floor(cr.y), cr.z)), this.game.now);
        c.sendJson({ type: 'creatures', z: c.z, t, list });
      }
      if (dmg.length) c.sendJson({ type: 'damage', list: dmg });
      if (c.playerId) {
        const p = this.game.players.get(c.playerId);
        if (p && p.rev !== c.lastMeRev) {
          c.lastMeRev = p.rev;
          c.sendJson({ type: 'me', me: this.game.private(p) });
        }
      }
    }
  }

  /** Send changed chunks to subscribers and newly wanted chunks to each client. */
  private async stream(): Promise<void> {
    if (!this.meta) return;
    const changed = [...this.dirtyNet];
    this.dirtyNet.clear();
    for (const c of changed) for (const cl of this.hooks.clients()) cl.sent.delete(c);
    for (const cl of this.hooks.clients()) {
      const need: number[] = [];
      for (const c of cl.wanted) if (!cl.sent.has(c) && c < this.world.totalChunks) need.push(c);
      if (!need.length) continue;
      const batch = need.slice(0, 48);
      for (const c of batch) cl.sent.add(c);
      const raw = new Uint8Array(batch.length * CHUNK_BYTES);
      batch.forEach((c, k) => raw.set(this.world.packChunk(c), k * CHUNK_BYTES));
      const header: ChunksFrameHeader = { worldId: this.meta.id, chunks: batch, compressed: 'deflate-raw' };
      cl.sendBinary(encodeBinary(BIN_CHUNKS, header, await deflateRawAsync(raw, { level: 1 })));
      this.window.sent += batch.length;
    }
  }

  sendWorldTo(c: StreamClient): void {
    c.sent.clear();
    c.sendJson({ type: 'world', meta: this.meta, content: this.reg.toDTO() });
    c.sendJson({ type: 'events', events: this.store.listEvents(this.meta.id, { limit: 60 }) });
    c.sendJson({ type: 'sim', sim: this.status() });
  }

  private sendWorldToAll(): void {
    for (const c of this.hooks.clients()) {
      c.playerId = null;
      this.sendWorldTo(c);
    }
  }

  /** PNG map of a level (cached, refreshed at most every 10 s when changed). */
  mapPng(z: number): Buffer {
    const cached = this.mapCache.get(z);
    if (cached && (!this.mapDirty.has(z) || Date.now() - cached.at < 10000)) return cached.png;
    const png = encodePng(this.world.width, this.world.height, renderMap(this.world, this.reg, z));
    this.mapCache.set(z, { png, at: Date.now() });
    this.mapDirty.delete(z);
    return png;
  }

  // ------------------------------------------------------------------ events
  logEvent(type: string, severity: EventSeverity, message: string, data?: Record<string, unknown>): WorldEvent | null {
    if (!this.meta) return null;
    const ev = this.store.addEvent(this.meta.id, this.meta.tick, type, severity, message, data);
    this.hooks.broadcast({ type: 'event', event: ev });
    if (this.config.pauseOnEvents.includes(type) && !this.sim.paused) {
      this.sim.paused = true;
      this.hooks.broadcast({ type: 'notice', level: 'info', message: `Paused automatically: ${message}` });
    }
    return ev;
  }

  // ------------------------------------------------------------- persistence
  save(reason: 'autosave' | 'manual' | 'shutdown' | 'switch' | 'snapshot'): number {
    if (!this.meta) return 0;
    const t0 = performance.now();
    const n = this.store.saveWorld(this.meta, this.world, this.palette, this.sim, this.dirtySave);
    this.dirtySave.clear();
    for (const p of this.game.players.values()) this.savePlayer(p);
    this.writeEntities();
    this.lastSave = Date.now();
    this.lastSaveAt = new Date().toISOString();
    if (reason !== 'autosave' || n > 0) {
      try {
        this.store.setThumbnail(this.meta.id, this.thumbnail(this.world));
      } catch { /* best effort */ }
    }
    this.lastSaveMs = performance.now() - t0;
    if (reason === 'manual') this.logEvent('host.saved', 'info', `World saved (${n} changed chunks).`);
    return n;
  }

  checkpoint(label: string, auto: boolean) {
    this.save('snapshot');
    const snap = this.store.createSnapshot(this.meta.id, label, auto);
    if (auto) this.store.pruneAutoSnapshots(this.meta.id, this.config.keepAutoCheckpoints);
    else this.logEvent('host.checkpoint', 'info', `Checkpoint "${label}" saved.`, { snapshotId: snap.id });
    return snap;
  }

  async restoreSnapshot(snapshotId: number): Promise<void> {
    const snap = this.store.getSnapshot(snapshotId);
    if (!snap) throw new Error('Snapshot not found');
    if (this.meta && snap.worldId === this.meta.id) this.save('switch');
    this.store.restoreSnapshot(snapshotId);
    this.load(snap.worldId);
    this.sim.paused = true;
    this.logEvent('host.rewound', 'important', `Time was rewound to "${snap.label}".`, { snapshotId });
    this.sendWorldToAll();
  }

  thumbnail(world: TileWorld): Uint8Array {
    const step = Math.max(1, Math.ceil(Math.max(world.width, world.height) / 256));
    const full = renderMap(world, this.reg, 0);
    const w = Math.floor(world.width / step);
    const h = Math.floor(world.height / step);
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const si = (y * step * world.width + x * step) * 4;
      out.set(full.subarray(si, si + 4), (y * w + x) * 4);
    }
    return encodePng(w, h, out);
  }
}
