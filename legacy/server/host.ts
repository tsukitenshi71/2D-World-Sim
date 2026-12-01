// WorldHost: owns the active world, runs the fixed-step simulation loop
// independently of any connected browser, autosaves, and checkpoints.
import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import { deflateRaw } from 'node:zlib';
import { promisify } from 'node:util';
import type { ContentRegistry } from '../shared/content/registry.ts';
import { applyEdit, applyUndo, UndoRecord, type EditCommand } from '../shared/edits.ts';
import {
  BIN_CHUNKS, BIN_ENTITIES, BIN_WORLD, encodeBinary, type ChunksFrameHeader, type EventSeverity, type ServerMessage,
  type SimStatus, type TileInfo, type WorldEvent, type WorldFrameHeader, type WorldMeta,
} from '../shared/protocol.ts';
import { BASE_TICKS_PER_SECOND, SPEEDS, dateFromTick, daylight, formatDate } from '../shared/sim/clock.ts';
import { DEFAULT_SYSTEMS, seedHashOf, type SimContext, type SimSystem } from '../shared/sim/systems.ts';
import { AnimalSystem } from '../shared/sim/animals.ts';
import {
  CLIENT_LAYERS, FLAG_COAST, FLAG_EDITED, LAYERS, SEA_LEVEL, WorldGrid, defaultGenParams, effectiveTemperature,
  landHeight01, type WorldGenParams,
} from '../shared/world.ts';
import { renderOverview } from '../shared/render/palette.ts';
import { inspectTile } from '../shared/inspect.ts';
import type { HostConfig } from './config.ts';
import { encodePng } from './png.ts';
import type { Palette, SimState, WorldStore } from './store.ts';

const deflateRawAsync = promisify(deflateRaw);
const LOOP_MS = 50;
const TICK_BUDGET_MS = 30;
const MAX_UNDO = 60;

export interface PerfSample {
  t: number;
  tickMs: number;
  tps: number;
  rssMb: number;
  heapMb: number;
  clients: number;
}

export interface HostHooks {
  broadcast(msg: ServerMessage): void;
  broadcastBinary(data: Uint8Array): void;
  clientCount(): number;
}

export function makeWorldId(): string {
  return `w_${randomUUID().slice(0, 8)}`;
}

export function generateInWorker(
  params: WorldGenParams, reg: ContentRegistry, heightmap?: Uint8Array, onProgress?: (stage: string, f: number) => void,
): Promise<{ grid: WorldGrid; report: Record<string, number> }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./genworker.ts', import.meta.url), {
      workerData: { params, registry: reg.toDTO(), heightmap },
    });
    worker.on('message', (m) => {
      if (m.type === 'progress') onProgress?.(m.stage, m.fraction);
      if (m.type === 'done') {
        const layers = Object.fromEntries(LAYERS.map((l, k) => [l, m.layers[k] as Uint8Array]));
        resolve({ grid: new WorldGrid(params.width, params.height, layers), report: m.report });
        void worker.terminate();
      }
    });
    worker.on('error', reject);
    worker.on('exit', (code) => code !== 0 && reject(new Error(`Generator exited with code ${code}`)));
  });
}

export class WorldHost {
  meta!: WorldMeta;
  grid!: WorldGrid;
  sim: SimState = { speed: 1, paused: false };
  animals!: AnimalSystem;
  private lastEntityFlush = 0;
  private systems: SimSystem[] = DEFAULT_SYSTEMS;
  private seedHash = 0;
  private dirtySave = new Set<number>();
  private dirtyNet = new Set<number>();
  private undoStack: UndoRecord[] = [];
  private redoStack: UndoRecord[] = [];
  private strokes = new Map<string, UndoRecord>();
  private timer?: NodeJS.Timeout;
  private lastLoop = 0;
  private tickDebt = 0;
  private lastSave = Date.now();
  private lastNetFlush = 0;
  private lastStatus = 0;
  private windowTicks = 0;
  private windowMs = 0;
  private windowStart = Date.now();
  private stats = { tps: 0, tickMs: 0, lagging: false };
  readonly perf: PerfSample[] = [];
  private lastCheckpointYear = 0;
  busy: string | null = null;
  readonly startedAt = Date.now();
  lastSaveAt: string | null = null;
  lastSaveMs = 0;

  readonly store: WorldStore;
  readonly reg: ContentRegistry;
  readonly config: HostConfig;
  readonly hooks: HostHooks;

  constructor(store: WorldStore, reg: ContentRegistry, config: HostConfig, hooks: HostHooks) {
    this.store = store;
    this.reg = reg;
    this.config = config;
    this.hooks = hooks;
  }

  // ----------------------------------------------------------- lifecycle
  get palette(): Palette {
    return { biomes: this.reg.biomes.map((b) => b.id), resources: this.reg.resources.map((r) => r.id) };
  }

  hasWorld(): boolean {
    return !!this.meta;
  }

  /** Load a world from the store, remapping content indices if packs changed since it was saved. */
  load(id: string): void {
    const stored = this.store.loadWorld(id);
    this.remapPalette(stored.grid, stored.palette);
    this.install(stored.meta, stored.grid, stored.sim);
    const ents = this.store.loadEntities(id);
    if (ents) this.animals.load(ents);
    else {
      // Worlds from before wildlife existed get their animals now.
      const n = this.animals.populate(this.grid, this.seedHash);
      if (n > 0) this.logEvent('fauna.populated', 'important', `Wild animals spread across the land (${n} in ${this.reg.species.length} species).`);
    }
    this.store.setSetting('active_world', id);
  }

  private remapPalette(grid: WorldGrid, palette: Palette): void {
    const cur = this.palette;
    const same = palette.biomes.join() === cur.biomes.join() && palette.resources.join() === cur.resources.join();
    if (same) return;
    const bmap = palette.biomes.map((id) => this.reg.biomeIdx(id) ?? this.reg.gen.fallbackLand);
    const rmap = [0, ...palette.resources.map((id) => (this.reg.resourceIdx(id) ?? -1) + 1)];
    const { biome, resource, height } = grid.layers;
    for (let i = 0; i < grid.size; i++) {
      let b = bmap[biome[i]!] ?? this.reg.gen.fallbackLand;
      if (height[i]! < SEA_LEVEL && !this.reg.isWater(b)) b = this.reg.gen.shallowWater;
      biome[i] = b;
      resource[i] = rmap[resource[i]!] ?? 0;
    }
  }

  private install(meta: WorldMeta, grid: WorldGrid, sim: SimState): void {
    this.meta = meta;
    this.grid = grid;
    this.sim = { speed: (SPEEDS as readonly number[]).includes(sim.speed) ? sim.speed : 1, paused: !!sim.paused };
    this.seedHash = seedHashOf(meta.params.seed);
    this.dirtySave.clear();
    this.dirtyNet.clear();
    this.undoStack = [];
    this.redoStack = [];
    this.strokes.clear();
    this.tickDebt = 0;
    this.lastCheckpointYear = dateFromTick(meta.tick, meta.calendar).year;
    this.animals = new AnimalSystem(this.reg);
  }

  async createWorld(opts: {
    name: string; params: Partial<WorldGenParams>; heightmap?: Uint8Array; daysPerSeason?: number; activate?: boolean;
  }): Promise<WorldMeta> {
    if (this.busy) throw new Error(`Host is busy: ${this.busy}`);
    this.busy = `Generating "${opts.name}"`;
    this.hooks.broadcast({ type: 'worldLoading', message: this.busy });
    try {
      const params = defaultGenParams(opts.params);
      const { grid, report } = await generateInWorker(params, this.reg, opts.heightmap);
      const ts = new Date().toISOString();
      const meta: WorldMeta = {
        id: makeWorldId(), name: opts.name, width: params.width, height: params.height, params,
        calendar: { daysPerSeason: opts.daysPerSeason ?? 10 }, tick: 0, createdAt: ts, updatedAt: ts,
        parentWorldId: null, parentSnapshotId: null, origin: opts.heightmap ? 'imported-heightmap' : 'generated',
      };
      this.store.createWorld(meta, grid, this.palette, { speed: 1, paused: false });
      const fauna = new AnimalSystem(this.reg);
      const spawned = fauna.populate(grid, seedHashOf(params.seed));
      this.store.saveEntities(meta.id, fauna.serialize());
      this.store.setThumbnail(meta.id, this.thumbnail(grid));
      this.store.addEvent(meta.id, 0, 'world.created', 'important',
        `The world "${meta.name}" was shaped from seed "${params.seed}" (${params.width}×${params.height}, ${params.shape}).`,
        { ...report, seed: params.seed });
      if (spawned) this.store.addEvent(meta.id, 0, 'fauna.populated', 'info', `${spawned} wild animals of ${this.reg.species.length} species roam the new world.`);
      if (opts.activate !== false) await this.activate(meta.id);
      return meta;
    } finally {
      this.busy = null;
    }
  }

  /** Save the current world and switch every client to another one. */
  async activate(id: string): Promise<void> {
    if (this.meta) this.save('switch');
    this.load(id);
    this.logEvent('host.world_loaded', 'info', `World "${this.meta.name}" loaded at ${formatDate(dateFromTick(this.meta.tick, this.meta.calendar))}.`);
    await this.sendWorldToAll();
  }

  start(): void {
    this.lastLoop = performance.now();
    this.timer = setInterval(() => this.loop(), LOOP_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  // -------------------------------------------------------------- the loop
  private loop(): void {
    const now = performance.now();
    const dt = Math.min(1000, now - this.lastLoop);
    this.lastLoop = now;
    if (!this.meta || this.busy) return;
    const paused = this.sim.paused || (this.config.pauseWhenNoClients && this.hooks.clientCount() === 0);
    if (!paused) {
      this.tickDebt += (dt / 1000) * BASE_TICKS_PER_SECOND * this.sim.speed;
      const start = performance.now();
      let ran = 0;
      while (this.tickDebt >= 1 && performance.now() - start < TICK_BUDGET_MS) {
        this.step();
        this.tickDebt -= 1;
        ran++;
      }
      const spent = performance.now() - start;
      this.windowTicks += ran;
      this.windowMs += spent;
      // Never let debt grow unbounded: drop what we cannot catch up on.
      const maxDebt = BASE_TICKS_PER_SECOND * this.sim.speed * 0.5;
      this.stats.lagging = this.tickDebt > maxDebt;
      if (this.tickDebt > maxDebt) this.tickDebt = maxDebt;
    }
    const wall = Date.now();
    if (wall - this.windowStart >= 1000) {
      const secs = (wall - this.windowStart) / 1000;
      this.stats.tps = this.windowTicks / secs;
      this.stats.tickMs = this.windowTicks ? this.windowMs / this.windowTicks : 0;
      this.windowTicks = 0;
      this.windowMs = 0;
      this.windowStart = wall;
      const mem = process.memoryUsage();
      this.perf.push({ t: wall, tickMs: this.stats.tickMs, tps: this.stats.tps, rssMb: mem.rss / 1048576, heapMb: mem.heapUsed / 1048576, clients: this.hooks.clientCount() });
      if (this.perf.length > 600) this.perf.shift();
    }
    if (wall - this.lastNetFlush >= 250) {
      this.lastNetFlush = wall;
      void this.flushNet();
    }
    if (wall - this.lastEntityFlush >= 200 && this.hooks.clientCount() > 0) {
      this.lastEntityFlush = wall;
      void this.entityFrame().then((f) => f && this.hooks.broadcastBinary(f));
    }
    if (wall - this.lastStatus >= 250) {
      this.lastStatus = wall;
      this.hooks.broadcast({ type: 'sim', sim: this.status() });
    }
    if (wall - this.lastSave >= this.config.autosaveSeconds * 1000) this.save('autosave');
  }

  /** Advance the world exactly one tick (also used by tests and benchmarks). */
  step(): void {
    this.meta.tick++;
    const ctx: SimContext = {
      grid: this.grid, reg: this.reg, tick: this.meta.tick, seedHash: this.seedHash, calendar: this.meta.calendar,
      touch: (i) => this.touch(i),
      emit: (type, severity, message, data) => this.logEvent(type, severity, message, data),
    };
    for (const s of this.systems) if (this.meta.tick % s.interval === 0) s.run(ctx);
    this.animals.step(this.grid, this.meta.tick, this.seedHash, daylight(dateFromTick(this.meta.tick, this.meta.calendar).timeOfDay), {
      emit: ctx.emit, touch: ctx.touch,
    });
    const year = dateFromTick(this.meta.tick, this.meta.calendar).year;
    const every = this.config.checkpointEveryYears;
    if (every > 0 && year - this.lastCheckpointYear >= every) {
      this.lastCheckpointYear = year;
      this.checkpoint(`Start of year ${year}`, true);
    }
  }

  private touch(i: number): void {
    const c = this.grid.chunkOf(i);
    this.dirtySave.add(c);
    this.dirtyNet.add(c);
  }

  status(): SimStatus {
    return {
      tick: this.meta?.tick ?? 0, speed: this.sim.speed, paused: this.sim.paused, tps: Math.round(this.stats.tps * 10) / 10,
      tickMs: Math.round(this.stats.tickMs * 1000) / 1000, lagging: this.stats.lagging, population: 0, civilizations: 0, fauna: this.animals?.count ?? 0,
    };
  }

  // ------------------------------------------------------------ controls
  setSpeed(speed: number): void {
    this.sim.speed = speed;
    this.tickDebt = 0;
    this.hooks.broadcast({ type: 'sim', sim: this.status() });
  }

  setPaused(paused: boolean, who = 'A player'): void {
    if (this.sim.paused === paused) return;
    this.sim.paused = paused;
    this.tickDebt = 0;
    this.logEvent(paused ? 'host.paused' : 'host.resumed', 'info', `${who} ${paused ? 'paused' : 'resumed'} time.`);
    this.hooks.broadcast({ type: 'sim', sim: this.status() });
  }

  edit(strokeId: string, cmd: EditCommand): void {
    let rec = this.strokes.get(strokeId);
    if (!rec) {
      rec = new UndoRecord(cmd.tool === 'paint' ? `paint ${cmd.biome}` : cmd.tool);
      this.strokes.set(strokeId, rec);
      if (this.strokes.size > 32) this.strokes.delete(this.strokes.keys().next().value!);
    }
    const { changed } = applyEdit(this.grid, this.reg, cmd, rec);
    for (const i of changed) this.touch(i);
  }

  endStroke(strokeId: string, who = 'A god'): { canUndo: boolean; canRedo: boolean } {
    const rec = this.strokes.get(strokeId);
    this.strokes.delete(strokeId);
    if (rec && rec.size > 0) {
      this.undoStack.push(rec);
      if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
      this.redoStack = [];
      if (rec.size >= 400) this.logEvent('god.terrain', 'info', `${who} reshaped the land (${rec.label}, ${rec.size} tiles).`, { tool: rec.label, tiles: rec.size });
    }
    return this.undoState();
  }

  undoState(): { canUndo: boolean; canRedo: boolean } {
    return { canUndo: this.undoStack.length > 0, canRedo: this.redoStack.length > 0 };
  }

  undo(): boolean {
    const rec = this.undoStack.pop();
    if (!rec) return false;
    for (const i of applyUndo(this.grid, rec, 'undo')) this.touch(i);
    this.redoStack.push(rec);
    return true;
  }

  redo(): boolean {
    const rec = this.redoStack.pop();
    if (!rec) return false;
    for (const i of applyUndo(this.grid, rec, 'redo')) this.touch(i);
    this.undoStack.push(rec);
    return true;
  }

  inspect(x: number, y: number, fx?: number, fy?: number): TileInfo | null {
    const info = inspectTile(this.grid, this.reg, this.meta, x, y);
    if (info) {
      const a = this.animals.nearestTo(fx ?? x + 0.5, fy ?? y + 0.5, 1.2);
      info.animal = a >= 0 ? this.animals.info(a) : null;
    }
    return info;
  }

  spawnAnimals(species: string, x: number, y: number, count: number, who = 'A god'): number {
    const s = this.reg.speciesIdx(species);
    if (s === undefined) throw new Error(`Unknown species "${species}"`);
    const ids = this.animals.spawnNear(this.grid, s, x, y, count, this.meta.tick * 7 + x * 31 + y);
    if (ids.length) this.logEvent('god.spawn', 'info', `${who} brought ${ids.length} ${ids.length > 1 ? (this.reg.species[s]!.plural ?? this.reg.species[s]!.name + 's').toLowerCase() : this.reg.species[s]!.name.toLowerCase()} into the world.`, { species, count: ids.length });
    return ids.length;
  }

  // ------------------------------------------------------------- events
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

  // -------------------------------------------------------- persistence
  save(reason: 'autosave' | 'manual' | 'shutdown' | 'switch' | 'snapshot'): number {
    if (!this.meta) return 0;
    const t0 = performance.now();
    const n = this.store.saveWorld(this.meta, this.grid, this.palette, this.sim, this.dirtySave);
    this.store.saveEntities(this.meta.id, this.animals.serialize());
    this.dirtySave.clear();
    this.lastSave = Date.now();
    this.lastSaveAt = new Date().toISOString();
    if (reason !== 'autosave' || n > 0) {
      try {
        this.store.setThumbnail(this.meta.id, this.thumbnail(this.grid));
      } catch {
        /* thumbnails are best-effort */
      }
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
    await this.sendWorldToAll();
  }

  thumbnail(grid: WorldGrid): Uint8Array {
    // Downsample to at most 256px wide by sampling a smaller grid view.
    const step = Math.max(1, Math.ceil(Math.max(grid.width, grid.height) / 256));
    const w = Math.floor(grid.width / step);
    const h = Math.floor(grid.height / step);
    const small = new WorldGrid(Math.ceil(w / 32) * 32, Math.ceil(h / 32) * 32);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const si = y * step * grid.width + x * step;
      const di = y * small.width + x;
      for (const l of LAYERS) small.layers[l][di] = grid.layers[l][si]!;
    }
    const rgba = renderOverview(small, this.reg);
    const crop = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) crop.set(rgba.subarray(y * small.width * 4, (y * small.width + w) * 4), y * w * 4);
    return encodePng(w, h, crop);
  }

  // ------------------------------------------------------------ network
  async worldFrame(): Promise<Uint8Array> {
    const n = this.grid.size;
    const raw = new Uint8Array(n * CLIENT_LAYERS.length);
    CLIENT_LAYERS.forEach((l, k) => raw.set(this.grid.layers[l], k * n));
    const header: WorldFrameHeader = { worldId: this.meta.id, width: this.grid.width, height: this.grid.height, layers: [...CLIENT_LAYERS], compressed: 'deflate-raw' };
    return encodeBinary(BIN_WORLD, header, await deflateRawAsync(raw, { level: 3 }));
  }

  async entityFrame(): Promise<Uint8Array | null> {
    if (!this.meta) return null;
    const raw = this.animals.netSnapshot();
    return encodeBinary(BIN_ENTITIES, { worldId: this.meta.id, count: this.animals.count, tick: this.meta.tick, compressed: 'deflate-raw' }, await deflateRawAsync(raw, { level: 1 }));
  }

  private async sendWorldToAll(): Promise<void> {
    this.hooks.broadcast({ type: 'world', meta: this.meta, content: this.reg.toDTO() });
    this.hooks.broadcastBinary(await this.worldFrame());
    this.hooks.broadcast({ type: 'events', events: this.store.listEvents(this.meta.id, { limit: 60 }) });
    this.hooks.broadcast({ type: 'undoState', ...this.undoState() });
    this.hooks.broadcast({ type: 'sim', sim: this.status() });
  }

  private async flushNet(): Promise<void> {
    if (!this.dirtyNet.size || !this.meta) return;
    const chunks = [...this.dirtyNet];
    this.dirtyNet.clear();
    const per = 32 * 32 * CLIENT_LAYERS.length;
    const raw = new Uint8Array(chunks.length * per);
    chunks.forEach((c, k) => raw.set(this.grid.packChunk(c % this.grid.chunksX, Math.floor(c / this.grid.chunksX), CLIENT_LAYERS), k * per));
    const header: ChunksFrameHeader = { worldId: this.meta.id, chunks, layers: [...CLIENT_LAYERS], compressed: 'deflate-raw' };
    this.hooks.broadcastBinary(encodeBinary(BIN_CHUNKS, header, await deflateRawAsync(raw, { level: 1 })));
  }
}
