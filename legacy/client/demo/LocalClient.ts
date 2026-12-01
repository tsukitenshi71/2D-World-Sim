// Offline "host in the page" used by the phone/browser demo build. It runs the
// same shared simulation, generation and edit code as the real host, but keeps
// the world in memory instead of SQLite and needs no server.
import { ContentRegistry } from '../../../shared/content/registry.ts';
import { applyEdit, applyUndo, UndoRecord } from '../../../shared/edits.ts';
import { inspectTile } from '../../../shared/inspect.ts';
import type { ClientMessage, SimStatus, WorldEvent, WorldMeta } from '../../../shared/protocol.ts';
import { BASE_TICKS_PER_SECOND } from '../../../shared/sim/clock.ts';
import { DEFAULT_SYSTEMS, seedHashOf, type SimContext } from '../../../shared/sim/systems.ts';
import { defaultGenParams, type WorldGenParams } from '../../../shared/world.ts';
import { generateWorld } from '../../../shared/worldgen.ts';
import corePack from '../../../content/packs/core/pack.json';
import { WorldClient, decodeFauna } from '../net/client.ts';
import { AnimalSystem } from '../../../shared/sim/animals.ts';
import { dateFromTick, daylight } from '../../../shared/sim/clock.ts';

export class LocalClient extends WorldClient {
  private sim = { speed: 1, paused: false };
  private debt = 0;
  private last = performance.now();
  private lastFlush = 0;
  private dirty = new Set<number>();
  private strokes = new Map<string, UndoRecord>();
  private undoStack: UndoRecord[] = [];
  private redoStack: UndoRecord[] = [];
  private eventId = 0;
  private stats = { tps: 0, tickMs: 0, ticks: 0, ms: 0, since: performance.now() };
  private seedHash = 0;
  animals: AnimalSystem | null = null;
  private lastFauna = 0;

  constructor() {
    super('game', { offline: true });
    this.registry = ContentRegistry.fromPacks([corePack]);
    this.set({ conn: 'online', clientId: 'you', role: 'god', appVersion: 'demo', clients: [{ id: 'you', name: 'You', view: 'game', role: 'god' }] });
    setInterval(() => this.loop(), 50);
  }

  /** Generate a fresh world (runs on the main thread; 256² takes well under a second on phones). */
  newWorld(name: string, params: Partial<WorldGenParams>): void {
    this.set({ loading: `Shaping "${name}"…` });
    setTimeout(() => {
      const p = defaultGenParams(params);
      const { grid, report } = generateWorld(p, this.registry!);
      const ts = new Date().toISOString();
      const meta: WorldMeta = {
        id: `demo_${p.seed}`, name, width: p.width, height: p.height, params: p, calendar: { daysPerSeason: 10 }, tick: 0,
        createdAt: ts, updatedAt: ts, parentWorldId: null, parentSnapshotId: null, origin: 'generated',
      };
      this.grid = grid;
      this.seedHash = seedHashOf(p.seed);
      this.animals = new AnimalSystem(this.registry!);
      const spawned = this.animals.populate(grid, this.seedHash);
      this.undoStack = [];
      this.redoStack = [];
      this.dirty.clear();
      this.set({ meta, content: this.registry!.toDTO(), events: [], worldVersion: this.state.worldVersion + 1, loading: null, canUndo: false, canRedo: false, tileInfo: null });
      if (spawned) this.emit('fauna.populated', 'info', `${spawned} wild animals of ${this.registry!.species.length} species roam the land.`);
      this.emit('world.created', 'important', `The world "${name}" was shaped from seed "${p.seed}" with ${report.rivers} river${report.rivers === 1 ? "" : "s"} and ${report.volcanoes} volcano${report.volcanoes === 1 ? "" : "es"}.`);
    }, 30);
  }

  private emit(type: string, severity: WorldEvent['severity'], message: string): void {
    const meta = this.state.meta;
    if (!meta) return;
    const event: WorldEvent = { id: ++this.eventId, worldId: meta.id, tick: meta.tick, type, severity, message, createdAt: new Date().toISOString() };
    this.set({ events: [event, ...this.state.events].slice(0, 200) });
    for (const l of this.eventListeners) l(event);
  }

  private status(): SimStatus {
    return { tick: this.state.meta?.tick ?? 0, speed: this.sim.speed, paused: this.sim.paused, tps: Math.round(this.stats.tps), tickMs: this.stats.tickMs, lagging: false, population: 0, civilizations: 0, fauna: this.animals?.count ?? 0 };
  }

  private loop(): void {
    const now = performance.now();
    const dt = Math.min(500, now - this.last);
    this.last = now;
    const meta = this.state.meta;
    if (!meta || !this.grid || this.state.loading) return;
    if (!this.sim.paused) {
      this.debt = Math.min(this.debt + (dt / 1000) * BASE_TICKS_PER_SECOND * this.sim.speed, BASE_TICKS_PER_SECOND * this.sim.speed);
      const start = performance.now();
      const ctx: SimContext = {
        grid: this.grid, reg: this.registry!, tick: 0, seedHash: this.seedHash, calendar: meta.calendar,
        touch: (i) => this.dirty.add(this.grid!.chunkOf(i)),
        emit: (type, sev, msg) => this.emit(type, sev, msg),
      };
      while (this.debt >= 1 && performance.now() - start < 12) {
        meta.tick++;
        ctx.tick = meta.tick;
        for (const s of DEFAULT_SYSTEMS) if (meta.tick % s.interval === 0) s.run(ctx);
        this.animals?.step(this.grid, meta.tick, this.seedHash, daylight(dateFromTick(meta.tick, meta.calendar).timeOfDay), { emit: ctx.emit, touch: ctx.touch });
        this.debt--;
        this.stats.ticks++;
      }
      this.stats.ms += performance.now() - start;
    }
    if (now - this.stats.since > 1000) {
      this.stats.tps = (this.stats.ticks * 1000) / (now - this.stats.since);
      this.stats.tickMs = this.stats.ticks ? this.stats.ms / this.stats.ticks : 0;
      this.stats.ticks = 0;
      this.stats.ms = 0;
      this.stats.since = now;
    }
    if (this.animals && now - this.lastFauna > 150) {
      this.lastFauna = now;
      this.emitFauna(decodeFauna(this.animals.netSnapshot()));
    }
    if (now - this.lastFlush > 120) {
      this.lastFlush = now;
      if (this.dirty.size) {
        const chunks = [...this.dirty];
        this.dirty.clear();
        for (const l of this.chunkListeners) l(chunks);
      }
      this.set({ sim: this.status(), simAt: now });
    }
  }

  override send(msg: ClientMessage): void {
    const grid = this.grid;
    const reg = this.registry!;
    switch (msg.type) {
      case 'setSpeed':
        this.sim.speed = msg.speed;
        break;
      case 'setPaused':
        if (this.sim.paused !== msg.paused) this.emit(msg.paused ? 'host.paused' : 'host.resumed', 'info', `You ${msg.paused ? 'paused' : 'resumed'} time.`);
        this.sim.paused = msg.paused;
        break;
      case 'edit': {
        if (!grid) return;
        let rec = this.strokes.get(msg.strokeId);
        if (!rec) this.strokes.set(msg.strokeId, (rec = new UndoRecord(msg.cmd.tool)));
        try {
          for (const i of applyEdit(grid, reg, msg.cmd, rec).changed) this.dirty.add(grid.chunkOf(i));
        } catch (e) {
          this.set({ lastNotice: { level: 'error', message: String(e), at: Date.now() } });
        }
        break;
      }
      case 'endStroke': {
        const rec = this.strokes.get(msg.strokeId);
        this.strokes.delete(msg.strokeId);
        if (rec?.size) {
          this.undoStack.push(rec);
          if (this.undoStack.length > 60) this.undoStack.shift();
          this.redoStack = [];
        }
        break;
      }
      case 'undo':
      case 'redo': {
        if (!grid) return;
        const from = msg.type === 'undo' ? this.undoStack : this.redoStack;
        const to = msg.type === 'undo' ? this.redoStack : this.undoStack;
        const rec = from.pop();
        if (!rec) return;
        for (const i of applyUndo(grid, rec, msg.type)) this.dirty.add(grid.chunkOf(i));
        to.push(rec);
        break;
      }
      case 'inspect': {
        if (!grid || !this.state.meta) return;
        const info = inspectTile(grid, reg, this.state.meta, msg.x, msg.y);
        if (info && this.animals) {
          const a = this.animals.nearestTo(msg.fx ?? msg.x + 0.5, msg.fy ?? msg.y + 0.5, 1.2);
          info.animal = a >= 0 ? this.animals.info(a) : null;
        }
        if (info) this.set({ tileInfo: info });
        return;
      }
      case 'spawn': {
        if (!grid || !this.animals) return;
        const sIdx = reg.speciesIdx(msg.species);
        if (sIdx === undefined) return;
        const n = this.animals.spawnNear(grid, sIdx, msg.x, msg.y, msg.count, (this.state.meta?.tick ?? 0) * 7 + msg.x);
        const def = reg.species[sIdx]!;
        if (n.length) this.emit('god.spawn', 'info', `You released ${n.length} ${n.length > 1 ? (def.plural ?? def.name + 's').toLowerCase() : def.name.toLowerCase()}.`);
        return;
      }
      default:
        return;
    }
    this.set({ canUndo: this.undoStack.length > 0, canRedo: this.redoStack.length > 0, sim: this.status(), simAt: performance.now() });
  }
}
