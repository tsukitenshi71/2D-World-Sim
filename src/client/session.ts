// Sessions: Local (the simulation runs in this tab, saved to IndexedDB) and Remote (a host runs it;
// this tab mirrors snapshots and predicts its own movement). Both expose the same `game` shape.
import { Game, type Intent, DEFAULT_CONFIG, type GameConfig } from '../sim/game.ts';
import { generateWorld, type GenOptions } from '../sim/worldgen.ts';
import { Realm, flushLater } from '../sim/realm.ts';
import { spawnBosses, populate } from '../sim/creatures.ts';
import { serializeGame, deserializeGame } from '../sim/save.ts';
import { Progression } from '../sim/progression.ts';
import { speciesById } from '../sim/species.ts';

export interface Session {
  kind: 'local' | 'remote'; game: Game; me: string; ready: boolean;
  send(it: Intent): void; update(dt: number): void; save(): Promise<void>; close(): void; status(): string;
}

// ------------------------------------------------------------------ IndexedDB
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => { const r = indexedDB.open('seventh-sun', 1); r.onupgradeneeded = () => r.result.createObjectStore('saves'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
export async function idbPut(key: string, val: unknown) { const db = await idb(); await new Promise((res, rej) => { const tx = db.transaction('saves', 'readwrite'); tx.objectStore('saves').put(val, key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); }
export async function idbGet<T>(key: string): Promise<T | undefined> { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('saves', 'readonly'); const r = tx.objectStore('saves').get(key); r.onsuccess = () => res(r.result as T); r.onerror = () => rej(r.error); }); }
export async function listSaves(): Promise<{ slot: string; name: string; when: number; era: number; day: number }[]> {
  try { return (await idbGet<{ slot: string; name: string; when: number; era: number; day: number }[]>('index')) ?? []; } catch { return []; }
}

export interface NewWorldOpts { name: string; seed: number; size: number; cfg: Partial<GameConfig>; gen?: Partial<GenOptions>; playerName: string; look: { skin: number; hair: number; outfit: number; body: number } }

export class LocalSession implements Session {
  kind = 'local' as const; game: Game; me = 'local'; ready = true; slot: string; name: string;
  private acc = 0; private lastSave = 0;
  constructor(g: Game, slot: string, name: string) { this.game = g; this.slot = slot; this.name = name; }
  static create(o: NewWorldOpts): LocalSession {
    const w = generateWorld({ seed: o.seed, size: o.size, ...o.gen });
    const g = new Game(w, { ...DEFAULT_CONFIG, ...o.cfg });
    g.realm = new Realm(o.seed); g.realm.found(g); spawnBosses(g); populate(g, w.meta.spawn[0], w.meta.spawn[1]);
    g.addPlayer('local', o.playerName || 'Survivor', o.look);
    const s = new LocalSession(g, 'slot-' + Date.now().toString(36), o.name);
    return s;
  }
  static async load(slot: string): Promise<LocalSession | null> {
    const d = await idbGet<{ world: Uint8Array; state: string; name: string }>(slot);
    if (!d) return null;
    const g = deserializeGame(d.world, d.state);
    const p = g.players.get('local'); if (p) p.online = true;
    return new LocalSession(g, slot, d.name);
  }
  send(it: Intent) { this.game.intent(this.me, it); }
  update(dt: number) {
    const g = this.game;
    this.acc += Math.min(dt, 0.25);
    const step = 1 / 60;
    while (this.acc >= step) {
      g.step(step); this.acc -= step;
      if (g.realm?.needsReset) this.resetWorld();
    }
    flushLater();
    if (g.t - this.lastSave > 90) { this.lastSave = g.t; void this.save(); }
  }
  /** The Great War was lost: regenerate the land, keep legacy (traits, heirlooms, history). */
  resetWorld() {
    const g = this.game;
    const seed = (g.world.meta.seed * 31 + 7) | 0;
    const w = generateWorld({ seed, size: g.world.W });
    g.world = w; g.creatures = []; g.drops = []; g.projectiles = []; g.growth.clear();
    for (const p of g.players.values()) {
      const keep = p.prog; const legacyHeirloomsOnly = true;
      Object.assign(p, { inv: Array.from({ length: 36 }, () => null), equip: { head: null, body: null, legs: null, shield: null, trinket: null }, mount: null, hp: 100, hunger: 100, thirst: 100 });
      p.prog = Progression.from({ feats: keep.feats, titles: keep.titles }); void legacyHeirloomsOnly;
      const [x, y, z] = w.meta.spawn; p.x = x + 0.5; p.y = y + 0.5; p.z = z; p.spawn = [p.x, p.y, z];
      for (const [it, n] of [['stone_axe', 1], ['stone_pick', 1], ['flint_spear', 1], ['torch', 6], ['berries', 10], ['campfire', 1], ['seed_grain', 4], ['water_skin', 1]] as [string, number][]) { const k = p.inv.findIndex((s) => !s); if (k >= 0) p.inv[k] = { id: it, n }; }
    }
    g.realm!.rebirth(g); spawnBosses(g); populate(g, w.meta.spawn[0], w.meta.spawn[1]);
    void speciesById;
  }
  async save() {
    const { world, state } = serializeGame(this.game);
    await idbPut(this.slot, { world, state, name: this.name });
    const idx = (await listSaves()).filter((s) => s.slot !== this.slot);
    idx.unshift({ slot: this.slot, name: this.name, when: Date.now(), era: this.game.realm?.era ?? 1, day: Math.floor(this.game.day) });
    await idbPut('index', idx.slice(0, 12));
  }
  close() { void this.save(); }
  status() { return 'Single player — saved locally'; }
}

// ------------------------------------------------------------------ remote (host-authoritative)
export class RemoteSession implements Session {
  kind = 'remote' as const; game!: Game; me = ''; ready = false; ws: WebSocket; private msgs = 0; private st = 'connecting…';
  constructor(url: string, name: string, invite: string, token: string, viewer = false) {
    this.ws = new WebSocket(url);
    this.ws.binaryType = 'arraybuffer';
    this.ws.onopen = () => { this.st = 'joining…'; this.ws.send(JSON.stringify({ t: 'hello', name, invite, token, viewer })); };
    this.ws.onclose = () => { this.st = 'disconnected — reconnecting'; setTimeout(() => location.reload(), 4000); };
    let pendingWorld: Uint8Array | null = null;
    this.ws.onmessage = (ev) => {
      this.msgs++;
      if (ev.data instanceof ArrayBuffer) { pendingWorld = new Uint8Array(ev.data); return; }
      const m = JSON.parse(ev.data as string);
      if (m.t === 'welcome' && pendingWorld) { this.game = deserializeGame(pendingWorld, m.state); this.me = m.you; if (m.token) localStorage.setItem('ss-token', m.token); this.ready = true; this.st = `Online — ${m.server}`; }
      else if (m.t === 'snap' && this.ready) applySnapshot(this.game, m, this.me);
      else if (m.t === 'denied') { this.st = 'Denied: ' + m.reason; }
    };
  }
  send(it: Intent) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify({ t: 'intent', it })); if (this.ready) this.game.intent(this.me, it); }
  update(dt: number) {
    if (!this.ready) return;
    // client prediction: move our own player locally; the snapshot corrects drift
    const p = this.game.players.get(this.me);
    if (p) { this.game.movePlayer(p, Math.min(dt, 0.05)); p.swing = Math.max(0, p.swing - dt); }
    for (const c of this.game.creatures) { c.x += c.vx * dt; c.y += c.vy * dt; }
  }
  async save() { /* the host saves */ }
  close() { this.ws.close(); }
  status() { return this.st; }
}

type Snap = { t: 'snap'; time: number; players: any[]; creatures: any[]; drops: any[]; projectiles: any[]; cols: [number, number, number[], [number, number][]][]; realm: any; fx: any[]; weather: any; events: any[] };
function applySnapshot(g: Game, m: Snap, me: string) {
  g.t = m.time; g.weather = m.weather;
  for (const sp of m.players) {
    const cur = g.players.get(sp.id);
    if (cur && sp.id === me) {
      const err = Math.hypot(cur.x - sp.x, cur.y - sp.y);
      const keepPos = err < 1.2 ? { x: cur.x + (sp.x - cur.x) * 0.2, y: cur.y + (sp.y - cur.y) * 0.2, z: cur.z + (sp.z - cur.z) * 0.3 } : { x: sp.x, y: sp.y, z: sp.z };
      Object.assign(cur, sp, keepPos, { prog: Progression.from(sp.prog), input: cur.input });
    } else g.players.set(sp.id, { ...sp, prog: Progression.from(sp.prog) });
  }
  for (const id of [...g.players.keys()]) if (!m.players.some((p) => p.id === id)) g.players.delete(id);
  g.creatures = m.creatures.map((c) => ({ ...c, sp: speciesById.get(c.sp)! }));
  g.drops = m.drops; g.projectiles = m.projectiles;
  for (const [k, v] of (m as unknown as { containers?: [number, never][] }).containers ?? []) g.containers.set(k, v);
  for (const [x, y, colBlocks, dec] of m.cols) {
    const base = (y * g.world.W + x) * g.world.H;
    for (let z = 0; z < g.world.H; z++) g.world.blocks[base + z] = colBlocks[z] ?? 0;
    for (let z = 0; z < g.world.H; z++) g.world.decor.delete(base + z);
    for (const [z, v] of dec) g.world.decor.set(base + z, v);
    g.world.recalcTop(x, y);
  }
  if (m.realm && g.realm) {
    const { npcs, bodies, ...rest } = m.realm;
    Object.assign(g.realm, rest);
    if (npcs) g.realm.npcs = npcs;
    if (bodies) { const map = new Map(bodies as [number, unknown][]); for (const n of g.realm.npcs) n.body = (map.get(n.id) as typeof n.body) ?? null; }
  }
  g.fx.push(...m.fx);
  if (m.events?.length) g.events.push(...m.events);
}
