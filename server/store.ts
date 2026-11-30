// SQLite persistence: worlds, chunk blobs, snapshots (timeline checkpoints),
// event history and host settings. Uses Node's built-in node:sqlite so there
// is nothing native to compile on Windows.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { LAYERS, WorldGrid } from '../shared/world.ts';
import type { EventSeverity, WorldEvent, WorldMeta } from '../shared/protocol.ts';

export const STORE_SCHEMA_VERSION = 2;
export const SAVE_FORMAT = 'ai-world-save';
export const SAVE_FORMAT_VERSION = 1;

export interface Palette {
  biomes: string[];
  resources: string[];
}

export interface SimState {
  speed: number;
  paused: boolean;
}

export interface StoredWorld {
  meta: WorldMeta;
  grid: WorldGrid;
  palette: Palette;
  sim: SimState;
}

export interface SnapshotInfo {
  id: number;
  worldId: string;
  label: string;
  tick: number;
  auto: boolean;
  createdAt: string;
}

export interface WorldListItem extends WorldMeta {
  sim: SimState;
  snapshotCount: number;
}

interface WorldRow {
  id: string;
  name: string;
  meta: string;
  palette: string;
  sim: string;
  tick: number;
}

export interface SaveFile {
  format: typeof SAVE_FORMAT;
  formatVersion: number;
  exportedAt: string;
  meta: WorldMeta;
  palette: Palette;
  sim: SimState;
  layers: string[];
  chunks: { cx: number; cy: number; data: string }[];
  /** deflated AnimalSystem snapshot, base64 (optional for older saves) */
  entities?: string;
  events: Omit<WorldEvent, 'id' | 'worldId'>[];
}

const now = () => new Date().toISOString();

export class WorldStore {
  readonly db: DatabaseSync;
  readonly file: string;

  constructor(file: string) {
    this.file = file;
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    const v = Number(this.getSetting('schema_version') ?? 0);
    if (v < 1) {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS worlds (
          id TEXT PRIMARY KEY, name TEXT NOT NULL, meta TEXT NOT NULL, palette TEXT NOT NULL,
          sim TEXT NOT NULL, tick INTEGER NOT NULL DEFAULT 0, thumbnail BLOB,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS chunks (
          world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
          cx INTEGER NOT NULL, cy INTEGER NOT NULL, data BLOB NOT NULL,
          PRIMARY KEY (world_id, cx, cy));
        CREATE TABLE IF NOT EXISTS snapshots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
          label TEXT NOT NULL, tick INTEGER NOT NULL, auto INTEGER NOT NULL DEFAULT 0,
          meta TEXT NOT NULL, palette TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS snapshot_chunks (
          snapshot_id INTEGER NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
          cx INTEGER NOT NULL, cy INTEGER NOT NULL, data BLOB NOT NULL,
          PRIMARY KEY (snapshot_id, cx, cy));
        CREATE TABLE IF NOT EXISTS events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
          tick INTEGER NOT NULL, type TEXT NOT NULL, severity TEXT NOT NULL,
          message TEXT NOT NULL, data TEXT, created_at TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS events_world ON events(world_id, id);
        CREATE INDEX IF NOT EXISTS snapshots_world ON snapshots(world_id, id);
      `);
      this.setSetting('schema_version', '1');
    }
    if (Number(this.getSetting('schema_version') ?? 0) < 2) {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS world_entities (
          world_id TEXT PRIMARY KEY REFERENCES worlds(id) ON DELETE CASCADE, data BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS snapshot_entities (
          snapshot_id INTEGER PRIMARY KEY REFERENCES snapshots(id) ON DELETE CASCADE, data BLOB NOT NULL);
      `);
      this.setSetting('schema_version', String(STORE_SCHEMA_VERSION));
    }
  }

  // --------------------------------------------------------------- entities
  saveEntities(worldId: string, data: Uint8Array): void {
    this.db
      .prepare('INSERT INTO world_entities(world_id, data) VALUES(?, ?) ON CONFLICT(world_id) DO UPDATE SET data = excluded.data')
      .run(worldId, deflateRawSync(data));
  }

  loadEntities(worldId: string): Uint8Array | null {
    const row = this.db.prepare('SELECT data FROM world_entities WHERE world_id = ?').get(worldId) as { data: Uint8Array } | undefined;
    return row ? new Uint8Array(inflateRawSync(row.data)) : null;
  }

  close(): void {
    this.db.close();
  }

  // ------------------------------------------------------------- settings
  getSetting(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value;
  }

  setSetting(key: string, value: string): void {
    this.db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  // --------------------------------------------------------------- worlds
  createWorld(meta: WorldMeta, grid: WorldGrid, palette: Palette, sim: SimState): void {
    this.tx(() => {
      this.db
        .prepare('INSERT INTO worlds(id, name, meta, palette, sim, tick, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)')
        .run(meta.id, meta.name, JSON.stringify(meta), JSON.stringify(palette), JSON.stringify(sim), meta.tick, meta.createdAt, meta.updatedAt);
      this.writeChunks(meta.id, grid, null);
    });
  }

  private writeChunks(worldId: string, grid: WorldGrid, chunkIds: Iterable<number> | null): number {
    const stmt = this.db.prepare(
      'INSERT INTO chunks(world_id, cx, cy, data) VALUES(?,?,?,?) ON CONFLICT(world_id, cx, cy) DO UPDATE SET data = excluded.data',
    );
    let n = 0;
    const write = (cx: number, cy: number) => {
      stmt.run(worldId, cx, cy, deflateRawSync(grid.packChunk(cx, cy)));
      n++;
    };
    if (chunkIds === null) {
      for (let cy = 0; cy < grid.chunksY; cy++) for (let cx = 0; cx < grid.chunksX; cx++) write(cx, cy);
    } else {
      const total = grid.chunksX * grid.chunksY;
      for (const c of chunkIds) {
        if (!Number.isInteger(c) || c < 0 || c >= total) throw new Error(`Invalid chunk id ${c}`);
        write(c % grid.chunksX, Math.floor(c / grid.chunksX));
      }
    }
    return n;
  }

  /** Persist world metadata and the given dirty chunks (or all when null) atomically. */
  saveWorld(meta: WorldMeta, grid: WorldGrid, palette: Palette, sim: SimState, dirty: Iterable<number> | null): number {
    return this.tx(() => {
      meta.updatedAt = now();
      this.db
        .prepare('UPDATE worlds SET name = ?, meta = ?, palette = ?, sim = ?, tick = ?, updated_at = ? WHERE id = ?')
        .run(meta.name, JSON.stringify(meta), JSON.stringify(palette), JSON.stringify(sim), meta.tick, meta.updatedAt, meta.id);
      return this.writeChunks(meta.id, grid, dirty);
    });
  }

  setThumbnail(worldId: string, png: Uint8Array): void {
    this.db.prepare('UPDATE worlds SET thumbnail = ? WHERE id = ?').run(png, worldId);
  }

  getThumbnail(worldId: string): Uint8Array | undefined {
    const row = this.db.prepare('SELECT thumbnail FROM worlds WHERE id = ?').get(worldId) as { thumbnail: Uint8Array | null } | undefined;
    return row?.thumbnail ?? undefined;
  }

  hasWorld(id: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM worlds WHERE id = ?').get(id);
  }

  listWorlds(): WorldListItem[] {
    const rows = this.db
      .prepare('SELECT w.meta, w.sim, w.tick, (SELECT COUNT(*) FROM snapshots s WHERE s.world_id = w.id) AS snaps FROM worlds w ORDER BY w.updated_at DESC')
      .all() as unknown as { meta: string; sim: string; tick: number; snaps: number }[];
    return rows.map((r) => ({ ...(JSON.parse(r.meta) as WorldMeta), tick: r.tick, sim: JSON.parse(r.sim), snapshotCount: r.snaps }));
  }

  loadWorld(id: string): StoredWorld {
    const row = this.db.prepare('SELECT * FROM worlds WHERE id = ?').get(id) as WorldRow | undefined;
    if (!row) throw new Error(`World ${id} not found`);
    const meta = JSON.parse(row.meta) as WorldMeta;
    meta.tick = row.tick;
    const grid = new WorldGrid(meta.width, meta.height);
    const chunks = this.db.prepare('SELECT cx, cy, data FROM chunks WHERE world_id = ?').all(id) as unknown as {
      cx: number; cy: number; data: Uint8Array;
    }[];
    if (chunks.length !== grid.chunksX * grid.chunksY) throw new Error(`World ${id} is missing chunks (${chunks.length})`);
    for (const c of chunks) grid.unpackChunk(c.cx, c.cy, inflateRawSync(c.data));
    return { meta, grid, palette: JSON.parse(row.palette), sim: JSON.parse(row.sim) };
  }

  renameWorld(id: string, name: string): void {
    const row = this.db.prepare('SELECT meta FROM worlds WHERE id = ?').get(id) as { meta: string } | undefined;
    if (!row) throw new Error('World not found');
    const meta = { ...JSON.parse(row.meta), name };
    this.db.prepare('UPDATE worlds SET name = ?, meta = ? WHERE id = ?').run(name, JSON.stringify(meta), id);
  }

  deleteWorld(id: string): void {
    this.db.prepare('DELETE FROM worlds WHERE id = ?').run(id);
  }

  /** Copy a stored world (call saveWorld first so the copy is current). */
  duplicateWorld(srcId: string, newId: string, name: string, origin: WorldMeta['origin'] = 'duplicate'): WorldMeta {
    return this.tx(() => {
      const row = this.db.prepare('SELECT * FROM worlds WHERE id = ?').get(srcId) as (WorldRow & { thumbnail: Uint8Array | null }) | undefined;
      if (!row) throw new Error('World not found');
      const meta: WorldMeta = { ...JSON.parse(row.meta), id: newId, name, tick: row.tick, createdAt: now(), updatedAt: now(), parentWorldId: srcId, parentSnapshotId: null, origin };
      const sim = { ...JSON.parse(row.sim), paused: true };
      this.db
        .prepare('INSERT INTO worlds(id, name, meta, palette, sim, tick, thumbnail, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(newId, name, JSON.stringify(meta), row.palette, JSON.stringify(sim), row.tick, row.thumbnail, meta.createdAt, meta.updatedAt);
      this.db.prepare('INSERT INTO chunks(world_id, cx, cy, data) SELECT ?, cx, cy, data FROM chunks WHERE world_id = ?').run(newId, srcId);
      this.db.prepare('INSERT INTO world_entities(world_id, data) SELECT ?, data FROM world_entities WHERE world_id = ?').run(newId, srcId);
      this.db
        .prepare('INSERT INTO events(world_id, tick, type, severity, message, data, created_at) SELECT ?, tick, type, severity, message, data, created_at FROM events WHERE world_id = ? ORDER BY id')
        .run(newId, srcId);
      return meta;
    });
  }

  // ------------------------------------------------------------ snapshots
  createSnapshot(worldId: string, label: string, auto: boolean): SnapshotInfo {
    return this.tx(() => {
      const row = this.db.prepare('SELECT meta, palette, tick FROM worlds WHERE id = ?').get(worldId) as
        | { meta: string; palette: string; tick: number } | undefined;
      if (!row) throw new Error('World not found');
      const createdAt = now();
      const res = this.db
        .prepare('INSERT INTO snapshots(world_id, label, tick, auto, meta, palette, created_at) VALUES(?,?,?,?,?,?,?)')
        .run(worldId, label, row.tick, auto ? 1 : 0, row.meta, row.palette, createdAt);
      const id = Number(res.lastInsertRowid);
      this.db.prepare('INSERT INTO snapshot_chunks(snapshot_id, cx, cy, data) SELECT ?, cx, cy, data FROM chunks WHERE world_id = ?').run(id, worldId);
      this.db.prepare('INSERT INTO snapshot_entities(snapshot_id, data) SELECT ?, data FROM world_entities WHERE world_id = ?').run(id, worldId);
      return { id, worldId, label, tick: row.tick, auto, createdAt };
    });
  }

  listSnapshots(worldId: string): SnapshotInfo[] {
    const rows = this.db
      .prepare('SELECT id, world_id, label, tick, auto, created_at FROM snapshots WHERE world_id = ? ORDER BY id DESC')
      .all(worldId) as unknown as { id: number; world_id: string; label: string; tick: number; auto: number; created_at: string }[];
    return rows.map((r) => ({ id: r.id, worldId: r.world_id, label: r.label, tick: r.tick, auto: !!r.auto, createdAt: r.created_at }));
  }

  getSnapshot(id: number): SnapshotInfo | undefined {
    const r = this.db.prepare('SELECT id, world_id, label, tick, auto, created_at FROM snapshots WHERE id = ?').get(id) as
      | { id: number; world_id: string; label: string; tick: number; auto: number; created_at: string } | undefined;
    return r && { id: r.id, worldId: r.world_id, label: r.label, tick: r.tick, auto: !!r.auto, createdAt: r.created_at };
  }

  deleteSnapshot(id: number): void {
    this.db.prepare('DELETE FROM snapshots WHERE id = ?').run(id);
  }

  pruneAutoSnapshots(worldId: string, keep: number): number {
    const rows = this.db.prepare('SELECT id FROM snapshots WHERE world_id = ? AND auto = 1 ORDER BY id DESC').all(worldId) as unknown as { id: number }[];
    const doomed = rows.slice(keep);
    for (const r of doomed) this.deleteSnapshot(r.id);
    return doomed.length;
  }

  /** Overwrite a world's chunks and tick with a snapshot's (rewind in place). */
  restoreSnapshot(snapshotId: number): void {
    this.tx(() => {
      const snap = this.db.prepare('SELECT world_id, meta, palette, tick FROM snapshots WHERE id = ?').get(snapshotId) as
        | { world_id: string; meta: string; palette: string; tick: number } | undefined;
      if (!snap) throw new Error('Snapshot not found');
      const cur = this.db.prepare('SELECT meta FROM worlds WHERE id = ?').get(snap.world_id) as { meta: string };
      const meta = { ...JSON.parse(snap.meta), name: JSON.parse(cur.meta).name, tick: snap.tick };
      this.db.prepare('DELETE FROM chunks WHERE world_id = ?').run(snap.world_id);
      this.db.prepare('INSERT INTO chunks(world_id, cx, cy, data) SELECT ?, cx, cy, data FROM snapshot_chunks WHERE snapshot_id = ?').run(snap.world_id, snapshotId);
      this.db.prepare('DELETE FROM world_entities WHERE world_id = ?').run(snap.world_id);
      this.db.prepare('INSERT INTO world_entities(world_id, data) SELECT ?, data FROM snapshot_entities WHERE snapshot_id = ?').run(snap.world_id, snapshotId);
      this.db.prepare('UPDATE worlds SET meta = ?, palette = ?, tick = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(meta), snap.palette, snap.tick, now(), snap.world_id);
      // History after the restore point no longer happened on this timeline.
      this.db.prepare('DELETE FROM events WHERE world_id = ? AND tick > ?').run(snap.world_id, snap.tick);
    });
  }

  /** Create a new world (alternate timeline) starting from a snapshot. */
  branchFromSnapshot(snapshotId: number, newId: string, name: string): WorldMeta {
    return this.tx(() => {
      const snap = this.db.prepare('SELECT * FROM snapshots WHERE id = ?').get(snapshotId) as
        | { world_id: string; meta: string; palette: string; tick: number } | undefined;
      if (!snap) throw new Error('Snapshot not found');
      const meta: WorldMeta = { ...JSON.parse(snap.meta), id: newId, name, tick: snap.tick, createdAt: now(), updatedAt: now(), parentWorldId: snap.world_id, parentSnapshotId: snapshotId, origin: 'branch' };
      this.db
        .prepare('INSERT INTO worlds(id, name, meta, palette, sim, tick, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)')
        .run(newId, name, JSON.stringify(meta), snap.palette, JSON.stringify({ speed: 1, paused: true }), snap.tick, meta.createdAt, meta.updatedAt);
      this.db.prepare('INSERT INTO chunks(world_id, cx, cy, data) SELECT ?, cx, cy, data FROM snapshot_chunks WHERE snapshot_id = ?').run(newId, snapshotId);
      this.db.prepare('INSERT INTO world_entities(world_id, data) SELECT ?, data FROM snapshot_entities WHERE snapshot_id = ?').run(newId, snapshotId);
      this.db
        .prepare('INSERT INTO events(world_id, tick, type, severity, message, data, created_at) SELECT ?, tick, type, severity, message, data, created_at FROM events WHERE world_id = ? AND tick <= ? ORDER BY id')
        .run(newId, snap.world_id, snap.tick);
      return meta;
    });
  }

  // --------------------------------------------------------------- events
  addEvent(worldId: string, tick: number, type: string, severity: EventSeverity, message: string, data?: Record<string, unknown>): WorldEvent {
    const createdAt = now();
    const res = this.db
      .prepare('INSERT INTO events(world_id, tick, type, severity, message, data, created_at) VALUES(?,?,?,?,?,?,?)')
      .run(worldId, tick, type, severity, message, data ? JSON.stringify(data) : null, createdAt);
    return { id: Number(res.lastInsertRowid), worldId, tick, type, severity, message, data, createdAt };
  }

  listEvents(worldId: string, opts: { limit?: number; beforeId?: number; q?: string; type?: string; severity?: EventSeverity } = {}): WorldEvent[] {
    const where = ['world_id = ?'];
    const args: SQLInputValue[] = [worldId];
    if (opts.beforeId) {
      where.push('id < ?');
      args.push(opts.beforeId);
    }
    if (opts.q) {
      where.push('message LIKE ?');
      args.push(`%${opts.q.replace(/[%_]/g, '')}%`);
    }
    if (opts.type) {
      where.push('type = ?');
      args.push(opts.type);
    }
    if (opts.severity === 'important') where.push("severity IN ('important','critical')");
    if (opts.severity === 'critical') where.push("severity = 'critical'");
    const limit = Math.min(500, Math.max(1, opts.limit ?? 100));
    const rows = this.db
      .prepare(`SELECT * FROM events WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ${limit}`)
      .all(...args) as unknown as { id: number; world_id: string; tick: number; type: string; severity: EventSeverity; message: string; data: string | null; created_at: string }[];
    return rows.map((r) => ({
      id: r.id, worldId: r.world_id, tick: r.tick, type: r.type, severity: r.severity, message: r.message,
      data: r.data ? JSON.parse(r.data) : undefined, createdAt: r.created_at,
    }));
  }

  // ------------------------------------------------------- import / export
  exportWorld(id: string): SaveFile {
    const row = this.db.prepare('SELECT * FROM worlds WHERE id = ?').get(id) as WorldRow | undefined;
    if (!row) throw new Error('World not found');
    const chunks = this.db.prepare('SELECT cx, cy, data FROM chunks WHERE world_id = ? ORDER BY cy, cx').all(id) as unknown as {
      cx: number; cy: number; data: Uint8Array;
    }[];
    const events = this.listEvents(id, { limit: 500 }).reverse().map(({ id: _i, worldId: _w, ...e }) => e);
    return {
      format: SAVE_FORMAT,
      formatVersion: SAVE_FORMAT_VERSION,
      exportedAt: now(),
      meta: { ...JSON.parse(row.meta), tick: row.tick },
      palette: JSON.parse(row.palette),
      sim: JSON.parse(row.sim),
      layers: [...LAYERS],
      chunks: chunks.map((c) => ({ cx: c.cx, cy: c.cy, data: Buffer.from(c.data).toString('base64') })),
      entities: (() => {
        const e = this.loadEntities(id);
        return e ? Buffer.from(deflateRawSync(e)).toString('base64') : undefined;
      })(),
      events,
    };
  }

  importWorld(save: SaveFile, newId: string): WorldMeta {
    if (save.format !== SAVE_FORMAT) throw new Error('Not an AI World save file');
    if (save.formatVersion > SAVE_FORMAT_VERSION) throw new Error('Save was made by a newer version of AI World Simulator');
    if (save.layers.join() !== LAYERS.join()) throw new Error('Save uses an unsupported tile layout');
    const { width, height } = save.meta;
    const grid = new WorldGrid(width, height);
    if (save.chunks.length !== grid.chunksX * grid.chunksY) throw new Error('Save is missing chunks');
    for (const c of save.chunks) grid.unpackChunk(c.cx, c.cy, inflateRawSync(Buffer.from(c.data, 'base64')));
    const meta: WorldMeta = { ...save.meta, id: newId, createdAt: now(), updatedAt: now(), origin: 'imported-save', parentWorldId: null, parentSnapshotId: null };
    this.createWorld(meta, grid, save.palette, { ...save.sim, paused: true });
    if (save.entities) this.saveEntities(newId, new Uint8Array(inflateRawSync(Buffer.from(save.entities, 'base64'))));
    this.tx(() => {
      for (const e of save.events ?? []) {
        this.db
          .prepare('INSERT INTO events(world_id, tick, type, severity, message, data, created_at) VALUES(?,?,?,?,?,?,?)')
          .run(newId, e.tick, e.type, e.severity, e.message, e.data ? JSON.stringify(e.data) : null, e.createdAt);
      }
    });
    return meta;
  }
}
