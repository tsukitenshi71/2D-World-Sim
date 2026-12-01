// Authoritative game rules for the layered top-down world. Runs headless on
// the host (and in-page for the offline demo). Clients only send intents
// (movement input and actions); everything is validated here.
import type { ContentRegistry } from '../content/registry.ts';
import { Rng, hashString } from '../rng.ts';
import { carveLanding } from './gen.ts';
import {
  DEFAULT_APPEARANCE, HOTBAR_SIZE, INVENTORY_SIZE, PHYS_DT, addItem, canFit, countItem, findFreeSpot, moveBody, removeItem,
  type Appearance, type Body, type MoveInput, type Slot,
} from './player.ts';
import type { TileWorld } from './world.ts';

export type GameMode = 'adventure' | 'observer';

export interface Player extends Body {
  id: string;
  key: string;
  name: string;
  appearance: Appearance;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  hunger: number;
  inventory: (Slot | null)[];
  selected: number;
  input: MoveInput;
  lastSeq: number;
  nextSwing: number;
  swingUntil: number;
  dead: boolean;
  respawnAt: number;
  mode: GameMode;
  spawn: { x: number; y: number; z: number };
  stats: { mined: number; placed: number; crafted: number; deaths: number; playMs: number };
  /** monotonically increasing; bump when the private state changes */
  rev: number;
}

/** What other clients see of a player. */
export interface PlayerView {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  facing: number;
  moving: boolean;
  swimming: boolean;
  swinging: boolean;
  held: string | null;
  appearance: Appearance;
  hp: number;
  maxHp: number;
  dead: boolean;
  mode: GameMode;
  seq: number;
}

/** What the owning client sees. */
export interface PlayerPrivate {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  hunger: number;
  inventory: ({ item: string; count: number } | null)[];
  selected: number;
  dead: boolean;
  respawnIn: number;
  mode: GameMode;
}

export interface PlayerSave {
  key: string;
  name: string;
  appearance: Appearance;
  x: number;
  y: number;
  z: number;
  hp: number;
  stamina: number;
  hunger: number;
  inventory: ({ item: string; count: number } | null)[];
  selected: number;
  mode: GameMode;
  spawn: { x: number; y: number; z: number };
  stats: Player['stats'];
}

export type Action =
  | { type: 'use'; x: number; y: number; alt?: boolean }
  | { type: 'interact'; x: number; y: number }
  | { type: 'select'; slot: number }
  | { type: 'swap'; a: number; b: number }
  | { type: 'craft'; recipe: string; times?: number }
  | { type: 'eat' }
  | { type: 'mode'; mode: GameMode }
  | { type: 'respawn' };

export interface ActionResult {
  ok: boolean;
  error?: string;
}

export interface GameHooks {
  /** a tile changed (for saving + streaming) */
  touch(x: number, y: number, z: number): void;
  event(type: string, severity: 'info' | 'important' | 'critical', message: string, data?: Record<string, unknown>): void;
}

interface Damage {
  dmg: number;
  t: number;
}

export class Game {
  readonly world: TileWorld;
  readonly reg: ContentRegistry;
  readonly hooks: GameHooks;
  readonly players = new Map<string, Player>();
  spawn: { x: number; y: number; z: number };
  /** wall-clock ms used for cooldowns (injected so tests can control time) */
  now = 0;
  private damage = new Map<number, Damage>();
  private rng: Rng;
  private nextId = 1;
  private stationCache = new Map<string, number[]>();

  constructor(world: TileWorld, reg: ContentRegistry, spawn: { x: number; y: number; z: number }, seed: string, hooks: GameHooks) {
    this.world = world;
    this.reg = reg;
    this.spawn = spawn;
    this.hooks = hooks;
    this.rng = new Rng(hashString(seed) ^ 0x5bd1e995);
    reg.blocks.forEach((b, k) => {
      if (!b.station) return;
      const list = this.stationCache.get(b.station) ?? [];
      list.push(k);
      this.stationCache.set(b.station, list);
    });
  }

  // ----------------------------------------------------------------- players
  join(key: string, name: string, appearance?: Partial<Appearance>, save?: PlayerSave | null): Player {
    for (const p of this.players.values()) if (p.key === key) return p; // already connected (second tab)
    const id = `p${this.nextId++}`;
    const inv: (Slot | null)[] = new Array(INVENTORY_SIZE).fill(null);
    const p: Player = {
      id, key, name: name || save?.name || 'Wanderer', appearance: { ...DEFAULT_APPEARANCE, ...(save?.appearance ?? {}), ...(appearance ?? {}) },
      x: this.spawn.x, y: this.spawn.y, z: this.spawn.z, vx: 0, vy: 0, facing: 0, swimming: false, moving: false,
      hp: 100, maxHp: 100, stamina: 100, maxStamina: 100, hunger: 100, inventory: inv, selected: 0,
      input: { mx: 0, my: 0, run: false, seq: 0 }, lastSeq: 0, nextSwing: 0, swingUntil: 0, dead: false, respawnAt: 0,
      mode: 'adventure', spawn: { ...this.spawn }, stats: { mined: 0, placed: 0, crafted: 0, deaths: 0, playMs: 0 }, rev: 1,
    };
    if (save) {
      Object.assign(p, { x: save.x, y: save.y, z: save.z, hp: save.hp, stamina: save.stamina, hunger: save.hunger, selected: save.selected, mode: save.mode, spawn: save.spawn, stats: { ...p.stats, ...save.stats } });
      if (name) p.name = name;
      save.inventory.forEach((s, k) => {
        const it = s ? this.reg.itemIdx(s.item) : undefined;
        if (s && it !== undefined && k < INVENTORY_SIZE) inv[k] = { item: it, count: s.count };
      });
      if (!this.world.inBounds(Math.floor(p.x), Math.floor(p.y), p.z)) Object.assign(p, this.spawn);
    } else {
      for (const k of this.reg.starterKit) addItem(inv, this.reg.itemIdx(k.item)!, k.count, this.reg.items[this.reg.itemIdx(k.item)!]!.maxStack);
    }
    // never start inside a wall
    const free = findFreeSpot(this.world, this.reg, p.x, p.y, p.z);
    p.x = free.x;
    p.y = free.y;
    this.players.set(id, p);
    this.hooks.event('player.joined', 'info', `${p.name} ${save ? 'returned to' : 'arrived in'} the world.`, { player: p.name });
    return p;
  }

  leave(id: string): PlayerSave | null {
    const p = this.players.get(id);
    if (!p) return null;
    this.players.delete(id);
    return this.save(p);
  }

  save(p: Player): PlayerSave {
    return {
      key: p.key, name: p.name, appearance: p.appearance, x: p.x, y: p.y, z: p.z, hp: p.hp, stamina: p.stamina, hunger: p.hunger,
      inventory: p.inventory.map((s) => (s ? { item: this.reg.items[s.item]!.id, count: s.count } : null)),
      selected: p.selected, mode: p.mode, spawn: p.spawn, stats: p.stats,
    };
  }

  setInput(id: string, input: MoveInput): void {
    const p = this.players.get(id);
    if (!p || input.seq < p.lastSeq) return;
    p.input = input;
  }

  // ------------------------------------------------------------------ physics
  /** One fixed physics step for all players (PHYS_DT seconds). */
  step(): void {
    const dt = PHYS_DT;
    this.now += dt * 1000;
    for (const p of this.players.values()) {
      p.stats.playMs += dt * 1000;
      if (p.dead) {
        if (this.now >= p.respawnAt) this.respawn(p);
        continue;
      }
      if (p.mode === 'observer') {
        p.lastSeq = p.input.seq;
        continue;
      }
      const spent = moveBody(this.world, this.reg, p, p.input, dt, p.stamina > 5);
      p.lastSeq = p.input.seq;
      // needs
      const before = Math.round(p.hp) + Math.round(p.stamina) * 1000 + Math.round(p.hunger) * 1000000;
      if (spent > 0) p.stamina = Math.max(0, p.stamina - spent);
      else if (this.now > p.swingUntil + 600) p.stamina = Math.min(p.maxStamina, p.stamina + 12 * dt);
      p.hunger = Math.max(0, p.hunger - dt * (p.input.run ? 0.09 : 0.05)); // ~33 real minutes from full to empty
      if (p.hunger <= 0) this.hurt(p, 1.5 * dt, 'starved');
      else if (p.hunger > 60 && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + 0.6 * dt);
      const ti = this.world.idx(Math.floor(p.x), Math.floor(p.y), p.z);
      if (this.world.liquid[ti]! > 128) {
        const dmg = this.reg.liquids[this.world.liquidType[ti]!]?.damage ?? 0;
        if (dmg > 0) this.hurt(p, dmg * dt, 'burned in lava');
      }
      const after = Math.round(p.hp) + Math.round(p.stamina) * 1000 + Math.round(p.hunger) * 1000000;
      if (after !== before) p.rev++;
    }
    // forget partial mining damage after a while
    if (this.damage.size) for (const [k, d] of this.damage) if (this.now - d.t > 4000) this.damage.delete(k);
  }

  private hurt(p: Player, amount: number, cause: string): void {
    p.hp -= amount;
    p.rev++;
    if (p.hp <= 0 && !p.dead) {
      p.hp = 0;
      p.dead = true;
      p.respawnAt = this.now + 4000;
      p.stats.deaths++;
      p.vx = p.vy = 0;
      this.hooks.event('player.died', 'important', `${p.name} ${cause}.`, { player: p.name });
    }
  }

  private respawn(p: Player): void {
    p.dead = false;
    p.hp = p.maxHp * 0.75;
    p.hunger = Math.max(p.hunger, 50);
    p.stamina = p.maxStamina;
    const s = findFreeSpot(this.world, this.reg, p.spawn.x, p.spawn.y, p.spawn.z);
    p.x = s.x;
    p.y = s.y;
    p.z = p.spawn.z;
    p.rev++;
  }

  // ------------------------------------------------------------------ actions
  act(id: string, a: Action): ActionResult {
    const p = this.players.get(id);
    if (!p) return { ok: false, error: 'Not in the world' };
    if (a.type === 'respawn') {
      if (p.dead) this.respawn(p);
      return { ok: true };
    }
    if (a.type === 'mode') {
      p.mode = a.mode;
      p.rev++;
      return { ok: true };
    }
    if (p.dead) return { ok: false, error: 'You are dead' };
    switch (a.type) {
      case 'select':
        if (a.slot < 0 || a.slot >= HOTBAR_SIZE) return { ok: false, error: 'Bad slot' };
        p.selected = a.slot;
        p.rev++;
        return { ok: true };
      case 'swap': {
        if ([a.a, a.b].some((s) => s < 0 || s >= INVENTORY_SIZE)) return { ok: false, error: 'Bad slot' };
        const inv = p.inventory;
        const A = inv[a.a] ?? null;
        const Bs = inv[a.b] ?? null;
        if (A && Bs && A.item === Bs.item) {
          const max = this.reg.items[A.item]!.maxStack;
          const n = Math.min(A.count, max - Bs.count);
          Bs.count += n;
          A.count -= n;
          if (!A.count) inv[a.a] = null;
        } else {
          inv[a.a] = Bs;
          inv[a.b] = A;
        }
        p.rev++;
        return { ok: true };
      }
      case 'eat':
        return this.eat(p);
      case 'craft':
        return this.craft(p, a.recipe, Math.max(1, Math.min(50, a.times ?? 1)));
      case 'interact':
        return this.interact(p, a.x, a.y);
      case 'use':
        return this.use(p, a.x, a.y, !!a.alt);
    }
  }

  private inReach(p: Player, x: number, y: number, reach: number): boolean {
    return Math.hypot(x + 0.5 - p.x, y + 0.5 - (p.y - 0.2)) <= reach + 0.75;
  }

  private bodyOverlaps(x: number, y: number, z: number): boolean {
    for (const o of this.players.values()) {
      if (o.z !== z || o.dead || o.mode === 'observer') continue;
      if (o.x + 0.3 > x && o.x - 0.3 < x + 1 && o.y + 0.22 > y && o.y - 0.22 < y + 1) return true;
    }
    return false;
  }

  private eat(p: Player): ActionResult {
    const s = p.inventory[p.selected];
    const def = s ? this.reg.items[s.item] : undefined;
    if (!s || !def?.food) return { ok: false, error: 'Nothing to eat' };
    if (p.hunger >= 99 && p.hp >= p.maxHp) return { ok: false, error: "You're full" };
    p.hunger = Math.min(100, p.hunger + def.food.hunger);
    p.hp = Math.min(p.maxHp, p.hp + def.food.health);
    removeItem(p.inventory, s.item, 1);
    p.rev++;
    return { ok: true };
  }

  private use(p: Player, x: number, y: number, alt: boolean): ActionResult {
    if (p.mode === 'observer') return { ok: false, error: 'Observers cannot touch the world' };
    const w = this.world;
    x = Math.floor(x);
    y = Math.floor(y);
    if (!w.inBounds(x, y, p.z)) return { ok: false, error: 'Out of the world' };
    const s = p.inventory[p.selected];
    const item = s ? this.reg.items[s.item] : undefined;
    if (item?.food && !alt) return this.eat(p);
    if (this.now < p.nextSwing) return { ok: false, error: 'cooldown' };
    const tool = item?.tool;
    const reach = tool?.reach ?? 2.2;
    if (!this.inReach(p, x, y, reach)) return { ok: false, error: 'Too far away' };
    const i = w.idx(x, y, p.z);
    const blk = w.block[i]!;
    const bdef = this.reg.blocks[blk]!;

    // placing
    if (item && (item.places || item.placesFloor || item.id === 'ladder') && !alt) {
      p.nextSwing = this.now + 220;
      if (item.id === 'ladder') return this.placeLadder(p, x, y, s!);
      if (item.places) {
        if (blk) return { ok: false, error: 'Something is already there' };
        if (w.liquid[i]! > 128) return { ok: false, error: 'Cannot build in water' };
        const nb = this.reg.blockIdx(item.places)!;
        if (this.reg.solid[nb] && this.bodyOverlaps(x, y, p.z)) return { ok: false, error: 'Someone is standing there' };
        w.block[i] = nb;
      } else {
        if (blk && this.reg.solid[blk]) return { ok: false, error: 'Clear the tile first' };
        if (w.liquid[i]! > 128) return { ok: false, error: 'Cannot build in water' };
        const nf = this.reg.floorIdx(item.placesFloor!)!;
        if (w.floor[i] === nf) return { ok: false, error: 'Already that floor' };
        w.floor[i] = nf;
      }
      removeItem(p.inventory, s!.item, 1);
      p.stats.placed++;
      p.rev++;
      this.hooks.touch(x, y, p.z);
      return { ok: true };
    }

    // mining / chopping / hammering
    const swingMs = 1000 / (tool?.speed ?? 2.2);
    p.nextSwing = this.now + swingMs * 0.85;
    p.swingUntil = this.now + swingMs * 0.6;
    p.stamina = Math.max(0, p.stamina - (p.stamina > 5 ? 1.2 : 0));
    p.rev++;
    // face the target
    const dx = x + 0.5 - p.x;
    const dy = y + 0.5 - p.y;
    p.facing = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 2) : dy < 0 ? 3 : 0;
    if (blk) {
      if (bdef.unbreakable) return { ok: false, error: `${bdef.name} cannot be broken` };
      const kind = tool?.type;
      const fits = bdef.tool === 'any' || kind === bdef.tool || (kind === 'hammer' && !this.reg.solid[blk]);
      if (!fits) return { ok: false, error: `Needs ${bdef.tool === 'axe' ? 'an axe' : `a ${bdef.tool}`}` };
      if ((tool?.tier ?? 0) < bdef.minTier) return { ok: false, error: `Needs a stronger ${bdef.tool} (tier ${bdef.minTier})` };
      const power = bdef.tool === 'any' && !tool ? 25 : (tool?.power ?? 10);
      const d = this.damage.get(i) ?? { dmg: 0, t: this.now };
      d.dmg += power;
      d.t = this.now;
      this.damage.set(i, d);
      if (d.dmg < bdef.durability) return { ok: true };
      const drops = this.reg.dropsOf(blk, () => this.rng.next());
      for (const dr of drops) {
        const max = this.reg.items[dr.item]!.maxStack;
        if (!canFit(p.inventory, dr.item, dr.count, max)) return { ok: false, error: 'Inventory full' };
      }
      for (const dr of drops) addItem(p.inventory, dr.item, dr.count, this.reg.items[dr.item]!.maxStack);
      w.block[i] = 0;
      this.damage.delete(i);
      p.stats.mined++;
      this.hooks.touch(x, y, p.z);
      return { ok: true };
    }
    // empty tile: hammer lifts built floors
    if (tool?.type === 'hammer') {
      const f = w.floor[i]!;
      const fdef = this.reg.floors[f]!;
      if (fdef.natural) return { ok: false, error: 'Natural ground' };
      const drops = this.reg.dropsOf(f, () => this.rng.next(), true);
      for (const dr of drops) addItem(p.inventory, dr.item, dr.count, this.reg.items[dr.item]!.maxStack);
      w.floor[i] = this.naturalFloor(p.z);
      this.hooks.touch(x, y, p.z);
      return { ok: true };
    }
    return { ok: false, error: 'Nothing here' };
  }

  private naturalFloor(z: number): number {
    if (z === 0) return this.reg.floorIdx('dirt') ?? 1;
    const cave = this.reg.worldgen.caves[z - 1];
    return cave ? this.reg.floorIdx(cave.floor)! : 1;
  }

  private placeLadder(p: Player, x: number, y: number, s: Slot): ActionResult {
    const w = this.world;
    if (p.z >= w.levels - 1) return { ok: false, error: 'There is nothing below this level' };
    const i = w.idx(x, y, p.z);
    if (w.block[i]) return { ok: false, error: 'Clear the tile first' };
    if (w.liquid[i]! > 128) return { ok: false, error: 'Cannot dig down in water' };
    if (x <= 1 || y <= 1 || x >= w.width - 2 || y >= w.height - 2) return { ok: false, error: 'Too close to the edge of the world' };
    const down = this.reg.blockIdx(this.reg.worldgen.stairsDown)!;
    const up = this.reg.blockIdx(this.reg.worldgen.stairsUp)!;
    w.block[i] = down;
    carveLanding(w, x, y, p.z + 1, up, this.reg.solid);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) this.hooks.touch(x + dx, y + dy, p.z + 1);
    this.hooks.touch(x, y, p.z);
    removeItem(p.inventory, s.item, 1);
    p.rev++;
    this.hooks.event('player.dug_down', 'info', `${p.name} dug a way down to level ${p.z + 1}.`, { level: p.z + 1 });
    return { ok: true };
  }

  private interact(p: Player, x: number, y: number): ActionResult {
    const w = this.world;
    x = Math.floor(x);
    y = Math.floor(y);
    if (!w.inBounds(x, y, p.z) || !this.inReach(p, x, y, 1.8)) return { ok: false, error: 'Too far away' };
    const def = this.reg.blocks[w.block[w.idx(x, y, p.z)]!]!;
    if (def.stairs) {
      const nz = p.z + def.stairs;
      if (nz < 0 || nz >= w.levels) return { ok: false, error: 'Leads nowhere' };
      // make sure the matching stairs exist on the other side
      const other = this.reg.blockIdx(def.stairs > 0 ? this.reg.worldgen.stairsUp : this.reg.worldgen.stairsDown)!;
      const oi = w.idx(x, y, nz);
      if (w.block[oi] !== other) {
        if (def.stairs > 0) carveLanding(w, x, y, nz, other, this.reg.solid);
        else w.block[oi] = other;
        this.hooks.touch(x, y, nz);
      }
      const spot = findFreeSpot(w, this.reg, x + 0.5, y + 1.5, nz);
      p.z = nz;
      p.x = spot.x;
      p.y = spot.y;
      p.vx = p.vy = 0;
      p.rev++;
      return { ok: true };
    }
    if (def.station) return { ok: true }; // opens the crafting panel client-side
    return { ok: false, error: 'Nothing to do here' };
  }

  /** Stations within 4 tiles of the player. */
  nearbyStations(p: Player): Set<string> {
    const out = new Set<string>();
    const w = this.world;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = Math.floor(p.x) + dx;
      const y = Math.floor(p.y) + dy;
      if (!w.inBounds(x, y, p.z)) continue;
      const st = this.reg.blocks[w.block[w.idx(x, y, p.z)]!]?.station;
      if (st) out.add(st);
    }
    return out;
  }

  private craft(p: Player, recipeId: string, times: number): ActionResult {
    const ri = this.reg.recipeIdx(recipeId);
    if (ri === undefined) return { ok: false, error: 'Unknown recipe' };
    const r = this.reg.recipes[ri]!;
    if (r.station && !this.nearbyStations(p).has(r.station)) return { ok: false, error: `Needs a ${r.station} nearby` };
    let made = 0;
    for (let t = 0; t < times; t++) {
      const ok = r.inputs.every((inp) => countItem(p.inventory, this.reg.itemIdx(inp.item)!) >= inp.count);
      const out = this.reg.itemIdx(r.output.item)!;
      if (!ok) break;
      // check output space assuming inputs are consumed
      const trial = p.inventory.map((s) => (s ? { ...s } : null));
      for (const inp of r.inputs) removeItem(trial, this.reg.itemIdx(inp.item)!, inp.count);
      if (!canFit(trial, out, r.output.count, this.reg.items[out]!.maxStack)) {
        if (!made) return { ok: false, error: 'Inventory full' };
        break;
      }
      for (const inp of r.inputs) removeItem(p.inventory, this.reg.itemIdx(inp.item)!, inp.count);
      addItem(p.inventory, out, r.output.count, this.reg.items[out]!.maxStack);
      made++;
    }
    if (!made) return { ok: false, error: 'Missing ingredients' };
    p.stats.crafted += made;
    p.rev++;
    return { ok: true };
  }

  // ------------------------------------------------------------------ views
  view(p: Player): PlayerView {
    const s = p.inventory[p.selected];
    return {
      id: p.id, name: p.name, x: p.x, y: p.y, z: p.z, facing: p.facing, moving: p.moving, swimming: p.swimming,
      swinging: this.now < p.swingUntil, held: s ? this.reg.items[s.item]!.id : null, appearance: p.appearance, hp: p.hp,
      maxHp: p.maxHp, dead: p.dead, mode: p.mode, seq: p.lastSeq,
    };
  }

  private(p: Player): PlayerPrivate {
    return {
      hp: Math.round(p.hp), maxHp: p.maxHp, stamina: Math.round(p.stamina), maxStamina: p.maxStamina, hunger: Math.round(p.hunger),
      inventory: p.inventory.map((s) => (s ? { item: this.reg.items[s.item]!.id, count: s.count } : null)),
      selected: p.selected, dead: p.dead, respawnIn: p.dead ? Math.max(0, Math.ceil((p.respawnAt - this.now) / 1000)) : 0, mode: p.mode,
    };
  }

  /** Mining progress 0..1 for a tile (for crack overlays). */
  damageAt(x: number, y: number, z: number): number {
    const i = this.world.idx(x, y, z);
    const d = this.damage.get(i);
    const blk = this.world.block[i]!;
    return d && blk ? Math.min(1, d.dmg / this.reg.blocks[blk]!.durability) : 0;
  }

  /** Damage list for streaming crack overlays (tile index → progress). */
  damageList(): [number, number][] {
    const out: [number, number][] = [];
    for (const [i, d] of this.damage) {
      const blk = this.world.block[i]!;
      if (blk) out.push([i, Math.min(1, d.dmg / this.reg.blocks[blk]!.durability)]);
    }
    return out;
  }
}
