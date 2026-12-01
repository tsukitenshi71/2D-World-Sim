// Living creatures: spawning, behaviour and combat. Conventional game AI only:
// each creature runs a small utility-scored state machine (sleep, graze/wander,
// herd, flee, hunt, attack, return home) driven by its species' role, temper,
// diet and prey list. Creatures near players are simulated at full rate; far
// ones are frozen (simulation LOD) or despawned (wildlife; bosses never are).
import type { ContentRegistry } from '../content/registry.ts';
import type { SpeciesDef } from '../content/schemas.ts';
import { Rng } from '../rng.ts';
import type { TileWorld } from './world.ts';

export type CreatureState = 'idle' | 'wander' | 'flee' | 'hunt' | 'sleep' | 'return';
const STATE_CODE: Record<CreatureState, number> = { idle: 0, wander: 1, flee: 2, hunt: 3, sleep: 4, return: 5 };
export const STATE_NAMES: CreatureState[] = ['idle', 'wander', 'flee', 'hunt', 'sleep', 'return'];

/** 0 adult, 1 juvenile, 2 alpha */
export type Stage = 0 | 1 | 2;

export interface Creature {
  id: number;
  sp: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  state: CreatureState;
  tx: number;
  ty: number;
  targetPlayer: string | null;
  targetCreature: number;
  group: number;
  hunger: number;
  nextThink: number;
  nextAttack: number;
  homeX: number;
  homeY: number;
  stage: Stage;
  /** -1 wild; >= 0 a rival faction's war beast */
  faction: number;
  provokedUntil: number;
  attackedAt: number;
}

/** Minimal view of a player the creature system needs. */
export interface CreaturePlayer {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  dead: boolean;
  mode: string;
}

export interface CreatureHost {
  players(): Iterable<CreaturePlayer>;
  hurtPlayer(id: string, amount: number, cause: string): void;
  event(type: string, severity: 'info' | 'important' | 'critical', message: string, data?: Record<string, unknown>): void;
}

export interface CreatureSave {
  v: 1;
  nextId: number;
  nextGroup: number;
  list: Omit<Creature, 'nextThink' | 'nextAttack' | 'provokedUntil' | 'attackedAt' | 'targetPlayer' | 'targetCreature'>[];
  bossRespawn: { sp: string; atDay: number }[];
  bossesPlaced: boolean;
}

const ACTIVE_RADIUS = 72;
const DESPAWN_RADIUS = 80;
const SPAWN_MIN = 20;
const SPAWN_MAX = 44;
const CAP_NEAR_SURFACE = 30;
const CAP_NEAR_CAVE = 16;
const GLOBAL_CAP = 900;
const BOSS_RESPAWN_DAYS = 120;

export function creatureMaxHp(s: SpeciesDef, stage: Stage): number {
  const base = 8 + s.size * s.size * 15;
  return Math.round(base * (s.boss ? 2 : 1) * (stage === 2 ? 2 : stage === 1 ? 0.5 : 1));
}

export function creatureDamage(s: SpeciesDef, stage: Stage): number {
  return Math.round((2 + s.size * 6) * (s.boss ? 1.3 : 1) * (stage === 2 ? 1.4 : stage === 1 ? 0.5 : 1));
}

/** tiles per second */
export function creatureSpeed(s: SpeciesDef): number {
  return Math.max(0.4, Math.min(6.2, s.speed * 40));
}

function temperOf(s: SpeciesDef): NonNullable<SpeciesDef['temper']> {
  if (s.temper) return s.temper;
  return s.diet === 'carnivore' ? 'aggressive' : 'passive';
}

export class CreatureSystem {
  readonly list = new Map<number, Creature>();
  private reg: ContentRegistry;
  private world: TileWorld;
  private host: CreatureHost;
  private rng: Rng;
  private nextId = 1;
  private nextGroup = 1;
  private lastSpawn = 0;
  private bySpecies = new Map<number, number>();
  /** species indices eligible per level for the current era */
  private eligible = new Map<number, number[]>();
  private waterIdx: number;
  private eligibleEra = -1;
  private bossRespawn: { sp: string; atDay: number }[] = [];
  bossesPlaced = false;
  /** the world spawn / Alliance Hearth: bosses keep away, hunters don't spawn right next to it */
  safe: { x: number; y: number } | null = null;
  /** set by the owner every world tick */
  era = 1;
  timeOfDay = 0.3;
  day = 0;

  constructor(world: TileWorld, reg: ContentRegistry, seed: number, host: CreatureHost) {
    this.world = world;
    this.reg = reg;
    this.host = host;
    this.rng = new Rng(seed ^ 0x2c1b3c6d);
    this.waterIdx = reg.liquidIdx(reg.worldgen.water) ?? 1;
  }

  private def(c: Creature): SpeciesDef {
    return this.reg.species[c.sp]!;
  }

  get isNight(): boolean {
    return this.timeOfDay < 0.22 || this.timeOfDay > 0.82;
  }

  // ------------------------------------------------------------------ terrain
  private isWater(x: number, y: number, z: number): boolean {
    const w = this.world;
    if (!w.inBounds(x, y, z)) return false;
    const i = w.idx(x, y, z);
    return w.liquid[i]! > 128 && w.liquidType[i] === this.waterIdx;
  }

  /** Can this species stand on tile (x, y, z)? */
  canStand(s: SpeciesDef, x: number, y: number, z: number): boolean {
    const w = this.world;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 1 || ty < 1 || tx >= w.width - 1 || ty >= w.height - 1) return false;
    const i = w.idx(tx, ty, z);
    if (this.reg.solid[w.block[i]!]) return false;
    const liq = w.liquid[i]!;
    const water = liq > 128 && w.liquidType[i] === this.waterIdx;
    if (liq > 128 && !water) return false; // lava
    if (s.aquatic) return water;
    if (s.flying) return true;
    return liq <= 200 || s.nearWater; // waders and crocs may enter deep water
  }

  private nearWater(x: number, y: number, z: number, r: number): boolean {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (this.isWater(x + dx, y + dy, z)) return true;
    return false;
  }

  // ------------------------------------------------------------------ spawning
  private refreshEligible(): void {
    if (this.eligibleEra === this.era) return;
    this.eligibleEra = this.era;
    this.eligible.clear();
    this.reg.species.forEach((s, k) => {
      if (s.boss || s.density <= 0) return;
      if (s.eras && !s.eras.includes(this.era)) return;
      for (const z of s.levels) {
        const l = this.eligible.get(z) ?? [];
        l.push(k);
        this.eligible.set(z, l);
      }
    });
  }

  spawn(sp: number, x: number, y: number, z: number, opts: { group?: number; stage?: Stage; faction?: number } = {}): Creature {
    const s = this.reg.species[sp]!;
    const stage: Stage = opts.stage ?? (s.boss ? 0 : this.rng.chance(0.05) ? 2 : this.rng.chance(0.2) ? 1 : 0);
    const c: Creature = {
      id: this.nextId++, sp, x, y, z, vx: 0, vy: 0, facing: this.rng.chance(0.5) ? 1 : -1, hp: 0, maxHp: creatureMaxHp(s, stage),
      state: 'wander', tx: x, ty: y, targetPlayer: null, targetCreature: 0, group: opts.group ?? 0, hunger: this.rng.next() * 0.5,
      nextThink: 0, nextAttack: 0, homeX: x, homeY: y, stage, faction: opts.faction ?? -1, provokedUntil: 0, attackedAt: 0,
    };
    c.hp = c.maxHp;
    this.list.set(c.id, c);
    this.bySpecies.set(sp, (this.bySpecies.get(sp) ?? 0) + 1);
    return c;
  }

  remove(c: Creature): void {
    if (!this.list.delete(c.id)) return;
    this.bySpecies.set(c.sp, Math.max(0, (this.bySpecies.get(c.sp) ?? 1) - 1));
  }

  private surfaceBiome(x: number, y: number): string | null {
    const b = this.world.biome[y * this.world.width + x]!;
    return b === 255 ? null : this.reg.biomes[b]?.id ?? null;
  }

  private trySpawnNear(px: number, py: number, z: number, now: number): void {
    const pool = this.eligible.get(z);
    if (!pool?.length) return;
    const a = this.rng.next() * Math.PI * 2;
    const d = SPAWN_MIN + this.rng.next() * (SPAWN_MAX - SPAWN_MIN);
    const x = Math.floor(px + Math.cos(a) * d);
    const y = Math.floor(py + Math.sin(a) * d);
    if (!this.world.inBounds(x, y, z)) return;
    const biome = this.surfaceBiome(x, y);
    const water = this.isWater(x, y, z);
    const night = this.isNight;
    let total = 0;
    const weights: number[] = [];
    for (const k of pool) {
      const s = this.reg.species[k]!;
      let w = 0;
      if ((this.bySpecies.get(k) ?? 0) < s.maxPopulation && (z > 0 || (biome && s.habitats.includes(biome))) && s.aquatic === water) {
        w = s.density;
        if (s.nocturnal) w *= night ? 3 : 0.15;
        else if (night) w *= 0.6;
        if (s.nearWater && !s.aquatic && !this.nearWater(x, y, z, 3)) w = 0;
      }
      weights.push(w);
      total += w;
    }
    if (total <= 0) return;
    let r = this.rng.next() * total;
    let pick = pool[0]!;
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i]!;
      if (r <= 0) {
        pick = pool[i]!;
        break;
      }
    }
    const s = this.reg.species[pick]!;
    if (!this.canStand(s, x + 0.5, y + 0.5, z)) return;
    if (this.safe && z === 0 && temperOf(s) === 'aggressive' && Math.hypot(x - this.safe.x, y - this.safe.y) < 22) return;
    const n = this.rng.int(s.group[0], s.group[1]);
    const group = n > 1 ? this.nextGroup++ : 0;
    for (let k = 0; k < n; k++) {
      const gx = x + 0.5 + (k ? this.rng.range(-2, 2) : 0);
      const gy = y + 0.5 + (k ? this.rng.range(-2, 2) : 0);
      if (!this.canStand(s, gx, gy, z)) continue;
      const c = this.spawn(pick, gx, gy, z, { group });
      c.nextThink = now + this.rng.range(0, 600);
    }
  }

  /** Place each era boss at a fitting lair once per world. */
  placeBosses(): void {
    if (this.bossesPlaced) return;
    this.bossesPlaced = true;
    this.reg.species.forEach((s, k) => {
      if (!s.boss || (s.eras && !s.eras.includes(this.era))) return;
      for (let n = 0; n < s.maxPopulation; n++) this.placeBoss(k);
    });
  }

  private placeBoss(k: number): boolean {
    const s = this.reg.species[k]!;
    const w = this.world;
    for (let attempt = 0; attempt < 4000; attempt++) {
      const x = this.rng.int(8, w.width - 9);
      const y = this.rng.int(8, w.height - 9);
      const z = s.levels[this.rng.int(0, s.levels.length - 1)]!;
      if (z >= w.levels) continue;
      const biome = this.surfaceBiome(x, y);
      if (z === 0 && (!biome || !s.habitats.includes(biome))) continue;
      if (!this.canStand(s, x + 0.5, y + 0.5, z)) continue;
      if (s.nearWater && !this.nearWater(x, y, z, 4)) continue;
      if (this.safe && attempt < 3500 && Math.hypot(x - this.safe.x, y - this.safe.y) < Math.min(45, w.width * 0.25)) continue;
      this.spawn(k, x + 0.5, y + 0.5, z, { stage: 0 });
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ main step
  step(dt: number, now: number): void {
    this.refreshEligible();
    const players = [...this.host.players()].filter((p) => !p.dead && p.mode !== 'observer');
    // spawn / despawn around players
    if (now - this.lastSpawn > 1200) {
      this.lastSpawn = now;
      if (!this.bossesPlaced) this.placeBosses();
      for (const due of this.bossRespawn.filter((b) => b.atDay <= this.day)) {
        const k = this.reg.speciesIdx(due.sp);
        if (k !== undefined) this.placeBoss(k);
      }
      this.bossRespawn = this.bossRespawn.filter((b) => b.atDay > this.day);
      for (const p of players) {
        let near = 0;
        for (const c of this.list.values()) if (c.z === p.z && Math.abs(c.x - p.x) < SPAWN_MAX && Math.abs(c.y - p.y) < SPAWN_MAX) near++;
        const cap = p.z === 0 ? CAP_NEAR_SURFACE : CAP_NEAR_CAVE;
        for (let t = 0; t < 3 && near < cap && this.list.size < GLOBAL_CAP; t++) this.trySpawnNear(p.x, p.y, p.z, now);
      }
      for (const c of this.list.values()) {
        const s = this.def(c);
        if (s.boss || c.faction >= 0) continue;
        if (!players.some((p) => p.z === c.z && Math.abs(p.x - c.x) < DESPAWN_RADIUS && Math.abs(p.y - c.y) < DESPAWN_RADIUS)) this.remove(c);
      }
    }
    if (!players.length) return;
    for (const c of this.list.values()) {
      if (!players.some((p) => p.z === c.z && Math.abs(p.x - c.x) < ACTIVE_RADIUS && Math.abs(p.y - c.y) < ACTIVE_RADIUS)) continue;
      if (now >= c.nextThink) {
        this.think(c, players, now);
        c.nextThink = now + 280 + this.rng.next() * 320;
      }
      this.move(c, dt, now, players);
    }
  }

  private nearestPlayer(c: Creature, players: CreaturePlayer[]): { p: CreaturePlayer; d: number } | null {
    let best: CreaturePlayer | null = null;
    let bd = Infinity;
    for (const p of players) {
      if (p.z !== c.z) continue;
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best ? { p: best, d: bd } : null;
  }

  private think(c: Creature, players: CreaturePlayer[], now: number): void {
    const s = this.def(c);
    const temper = temperOf(s);
    const sense = s.senseRange * (this.isNight && !s.nocturnal ? 0.7 : 1);
    const np = this.nearestPlayer(c, players);
    if (s.diet !== 'herbivore') c.hunger = Math.min(1, c.hunger + 0.004);
    const provoked = now < c.provokedUntil;

    // war beasts march on the players and attack anyone they meet
    if (c.faction >= 0) {
      if (np && np.d < sense * 1.6) return this.setHunt(c, np.p.id);
      c.state = 'return';
      c.tx = c.homeX;
      c.ty = c.homeY;
      return;
    }

    // sleeping: diurnal creatures in deep night, nocturnal ones by day
    const sleepy = !s.boss && (s.nocturnal ? !this.isNight && this.timeOfDay > 0.3 && this.timeOfDay < 0.7 : this.timeOfDay < 0.12 || this.timeOfDay > 0.93);
    if (sleepy && !provoked && !(np && np.d < 2.5)) {
      c.state = 'sleep';
      c.vx = c.vy = 0;
      return;
    }

    // stay with the target while hunting
    if (c.state === 'hunt' && c.targetPlayer) {
      const t = players.find((p) => p.id === c.targetPlayer);
      if (t && t.z === c.z && Math.hypot(t.x - c.x, t.y - c.y) < sense * (provoked ? 2.5 : 1.6)) return;
      c.targetPlayer = null;
    }

    if (np) {
      const attack = provoked || temper === 'aggressive' ? np.d < sense : temper === 'territorial' ? np.d < sense * 0.45 : false;
      if (attack && (temper !== 'passive' || provoked)) {
        this.setHunt(c, np.p.id);
        this.alertGroup(c, np.p.id, now);
        return;
      }
      const shy = temper === 'passive' ? sense * 0.75 : temper === 'defensive' ? 2.2 : 0;
      if (np.d < shy || (temper === 'passive' && provoked)) return this.setFlee(c, np.p.x, np.p.y);
    }

    // predators nearby?
    for (const o of this.list.values()) {
      if (o === c || o.z !== c.z || Math.abs(o.x - c.x) > sense || Math.abs(o.y - c.y) > sense) continue;
      const os = this.def(o);
      if (os.prey.includes(s.id) && Math.hypot(o.x - c.x, o.y - c.y) < sense * 0.8 && o.state !== 'sleep') return this.setFlee(c, o.x, o.y);
    }

    // hungry carnivores hunt prey
    if (c.hunger > 0.55 && s.prey.length) {
      let best: Creature | null = null;
      let bd = sense;
      for (const o of this.list.values()) {
        if (o.z !== c.z || o === c || o.faction >= 0) continue;
        if (!s.prey.includes(this.def(o).id)) continue;
        const d = Math.hypot(o.x - c.x, o.y - c.y);
        if (d < bd) {
          bd = d;
          best = o;
        }
      }
      if (best) {
        c.state = 'hunt';
        c.targetPlayer = null;
        c.targetCreature = best.id;
        return;
      }
    }
    if (c.state === 'hunt' && c.targetCreature && this.list.has(c.targetCreature)) return;
    c.targetCreature = 0;

    // herd: keep near the group
    if (c.group && s.herd > 0.3) {
      let gx = 0;
      let gy = 0;
      let n = 0;
      for (const o of this.list.values()) if (o.group === c.group && o !== c) {
        gx += o.x;
        gy += o.y;
        n++;
      }
      if (n && Math.hypot(gx / n - c.x, gy / n - c.y) > 4 + s.size) {
        c.state = 'return';
        c.tx = gx / n;
        c.ty = gy / n;
        return;
      }
    }
    // wander around home
    if (Math.hypot(c.x - c.homeX, c.y - c.homeY) > 18) {
      c.state = 'return';
      c.tx = c.homeX;
      c.ty = c.homeY;
      return;
    }
    if (c.state !== 'wander' || Math.hypot(c.tx - c.x, c.ty - c.y) < 0.5 || this.rng.chance(0.08)) {
      if (this.rng.chance(0.35)) {
        c.state = 'idle';
        c.vx = c.vy = 0;
        return;
      }
      c.state = 'wander';
      c.tx = c.x + this.rng.range(-6, 6);
      c.ty = c.y + this.rng.range(-6, 6);
    }
  }

  private setHunt(c: Creature, player: string): void {
    c.state = 'hunt';
    c.targetPlayer = player;
    c.targetCreature = 0;
  }

  private setFlee(c: Creature, fx: number, fy: number): void {
    const dx = c.x - fx;
    const dy = c.y - fy;
    const d = Math.hypot(dx, dy) || 1;
    c.state = 'flee';
    c.tx = c.x + (dx / d) * 8;
    c.ty = c.y + (dy / d) * 8;
  }

  /** Pack members (and herd defenders) join a fight. */
  private alertGroup(c: Creature, player: string, now: number): void {
    if (!c.group) return;
    for (const o of this.list.values()) {
      if (o.group !== c.group || o === c || Math.hypot(o.x - c.x, o.y - c.y) > 12) continue;
      const t = temperOf(this.def(o));
      if (t === 'passive') continue;
      o.provokedUntil = Math.max(o.provokedUntil, now + 8000);
      this.setHunt(o, player);
    }
  }

  private reach(s: SpeciesDef): number {
    return 0.7 + s.size * 0.3;
  }

  private move(c: Creature, dt: number, now: number, players: CreaturePlayer[]): void {
    const s = this.def(c);
    if (c.state === 'sleep' || c.state === 'idle') {
      c.vx *= 0.8;
      c.vy *= 0.8;
      return;
    }
    let tx = c.tx;
    let ty = c.ty;
    let mult = c.state === 'flee' ? 1.35 : c.state === 'return' ? 0.8 : 0.45;
    if (c.state === 'hunt') {
      mult = 1.2;
      if (c.targetPlayer) {
        const p = players.find((q) => q.id === c.targetPlayer);
        if (!p || p.z !== c.z) {
          c.state = 'wander';
          c.targetPlayer = null;
          return;
        }
        tx = p.x;
        ty = p.y;
        if (Math.hypot(p.x - c.x, p.y - c.y) <= this.reach(s)) {
          c.vx = c.vy = 0;
          c.facing = p.x < c.x ? -1 : 1;
          if (now >= c.nextAttack) {
            c.nextAttack = now + 1100 + s.size * 120;
            c.attackedAt = now;
            this.host.hurtPlayer(p.id, creatureDamage(s, c.stage), `was killed by ${s.boss ? s.name : `a ${s.name.toLowerCase()}`}`);
          }
          return;
        }
      } else {
        const prey = this.list.get(c.targetCreature);
        if (!prey) {
          c.state = 'wander';
          return;
        }
        tx = prey.x;
        ty = prey.y;
        if (Math.hypot(prey.x - c.x, prey.y - c.y) <= this.reach(s)) {
          c.vx = c.vy = 0;
          if (now >= c.nextAttack) {
            c.nextAttack = now + 1100;
            c.attackedAt = now;
            prey.hp -= creatureDamage(s, c.stage);
            prey.provokedUntil = now + 5000;
            if (prey.hp <= 0) {
              this.remove(prey);
              c.hunger = 0;
              c.state = 'idle';
            }
          }
          return;
        }
      }
    }
    const dx = tx - c.x;
    const dy = ty - c.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.2) {
      c.vx = c.vy = 0;
      if (c.state !== 'hunt') c.state = 'idle';
      return;
    }
    const v = creatureSpeed(s) * mult * (c.stage === 1 ? 0.85 : 1);
    c.vx = (dx / d) * v;
    c.vy = (dy / d) * v;
    if (Math.abs(c.vx) > 0.05) c.facing = c.vx < 0 ? -1 : 1;
    const nx = c.x + c.vx * dt;
    const ny = c.y + c.vy * dt;
    let blocked = false;
    if (this.canStand(s, nx, c.y, c.z)) c.x = nx;
    else blocked = true;
    if (this.canStand(s, c.x, ny, c.z)) c.y = ny;
    else blocked = true;
    if (blocked && c.state !== 'hunt') {
      c.tx = c.x + this.rng.range(-5, 5);
      c.ty = c.y + this.rng.range(-5, 5);
    }
  }

  // ------------------------------------------------------------------ combat
  /** Creature closest to a world point within `radius` (+ body size) on level z. */
  at(x: number, y: number, z: number, radius: number): Creature | null {
    let best: Creature | null = null;
    let bd = Infinity;
    for (const c of this.list.values()) {
      if (c.z !== z) continue;
      const s = this.def(c);
      const d = Math.hypot(c.x - x, c.y - 0.3 * s.size - y);
      if (d < radius + s.size * 0.35 && d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  }

  /** A player hit a creature. Returns loot if it died. */
  hit(c: Creature, dmg: number, by: { id: string; name: string }, now: number): { killed: boolean; drops: { item: string; count: number }[] } {
    const s = this.def(c);
    c.hp -= dmg;
    c.provokedUntil = now + 12000;
    const temper = temperOf(s);
    if (temper === 'passive') this.setFlee(c, c.x - c.facing, c.y);
    else {
      this.setHunt(c, by.id);
      this.alertGroup(c, by.id, now);
    }
    if (c.hp > 0) return { killed: false, drops: [] };
    this.remove(c);
    const drops: { item: string; count: number }[] = [];
    const mult = c.stage === 2 ? 2 : c.stage === 1 ? 0.5 : 1;
    for (const d of s.drops) {
      if (this.rng.next() > d.chance) continue;
      const n = Math.round(this.rng.int(d.count[0], d.count[1]) * mult);
      if (n > 0) drops.push({ item: d.item, count: n });
    }
    if (s.boss) {
      this.bossRespawn.push({ sp: s.id, atDay: this.day + BOSS_RESPAWN_DAYS });
      this.host.event('boss.slain', 'critical', `${by.name} has slain ${s.name}!`, { boss: s.id, player: by.name });
    } else if (c.stage === 2) this.host.event('creature.alpha_slain', 'important', `${by.name} killed an alpha ${s.name.toLowerCase()}.`, { species: s.id });
    return { killed: true, drops };
  }

  // ------------------------------------------------------------------ views & saves
  /** Flat array for the wire: [id, species, x*16, y*16, flags, hp 0..255] per creature. */
  encode(filter: (c: Creature) => boolean, now: number): number[] {
    const out: number[] = [];
    for (const c of this.list.values()) {
      if (!filter(c)) continue;
      const flags = (c.facing < 0 ? 1 : 0) | (STATE_CODE[c.state] << 1) | (c.stage << 4) | ((c.faction + 1) << 6) | (now - c.attackedAt < 300 ? 1 << 10 : 0);
      out.push(c.id, c.sp, Math.round(c.x * 16), Math.round(c.y * 16), flags, Math.max(0, Math.min(255, Math.round((c.hp / c.maxHp) * 255))));
    }
    return out;
  }

  counts(): { total: number; bosses: number } {
    let bosses = 0;
    for (const c of this.list.values()) if (this.def(c).boss) bosses++;
    return { total: this.list.size, bosses };
  }

  save(): CreatureSave {
    const list = [...this.list.values()]
      .filter((c) => this.def(c).boss || c.faction >= 0)
      .map(({ nextThink: _a, nextAttack: _b, provokedUntil: _c, attackedAt: _d, targetPlayer: _e, targetCreature: _f, ...rest }) => ({ ...rest, sp: rest.sp }));
    return {
      v: 1, nextId: this.nextId, nextGroup: this.nextGroup, bossRespawn: this.bossRespawn, bossesPlaced: this.bossesPlaced,
      list: list.map((c) => ({ ...c, sp: this.reg.species[c.sp]!.id as unknown as number })),
    };
  }

  load(data: CreatureSave | null | undefined): void {
    this.list.clear();
    this.bySpecies.clear();
    if (!data || data.v !== 1) return;
    this.nextId = data.nextId;
    this.nextGroup = data.nextGroup;
    this.bossRespawn = data.bossRespawn ?? [];
    this.bossesPlaced = !!data.bossesPlaced;
    for (const raw of data.list) {
      const sp = this.reg.speciesIdx(raw.sp as unknown as string);
      if (sp === undefined) continue;
      const c: Creature = { ...raw, sp, nextThink: 0, nextAttack: 0, provokedUntil: 0, attackedAt: 0, targetPlayer: null, targetCreature: 0 };
      this.list.set(c.id, c);
      this.bySpecies.set(sp, (this.bySpecies.get(sp) ?? 0) + 1);
    }
  }
}
