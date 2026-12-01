// Wildlife simulation (Layer 2 behaviour AI). Struct-of-arrays storage, a
// spatial hash for neighbour queries, and simple utility-style decisions:
// flee predators → hunt (carnivores) → graze (herbivores) → breed → herd/wander.
// Hunger, ageing, starvation and predation drive population dynamics; grazing
// consumes vegetation, which regrows via the vegetation system. Deterministic:
// all randomness comes from (seed, tick, animal id).
import type { ContentRegistry } from '../content/registry.ts';
import type { SpeciesDef } from '../content/schemas.ts';
import { hash3 } from '../rng.ts';
import { effectiveTemperature, type WorldGrid } from '../world.ts';
import { TICKS_PER_DAY } from './clock.ts';

export const STATE = { idle: 0, wander: 1, graze: 2, flee: 3, hunt: 4, rest: 5, eat: 6 } as const;
export const STATE_NAMES = ['idle', 'wandering', 'grazing', 'fleeing', 'hunting', 'resting', 'eating'];

const DECIDE_EVERY = 8; // ticks between decisions per animal (staggered)
const CELL = 8; // spatial hash cell size (tiles)
export const MAX_ANIMALS = 12000;

export interface AnimalInfo {
  id: number;
  species: string;
  name: string;
  ageDays: number;
  hunger: number;
  state: string;
  adult: boolean;
  x: number;
  y: number;
}

export interface AnimalEvents {
  emit(type: string, severity: 'info' | 'important' | 'critical', message: string, data?: Record<string, unknown>): void;
  touch(tileIndex: number): void;
}

export class AnimalSystem {
  count = 0;
  nextId = 1;
  cap = 256;
  id = new Int32Array(this.cap);
  sp = new Uint8Array(this.cap);
  state = new Uint8Array(this.cap);
  facing = new Int8Array(this.cap);
  x = new Float32Array(this.cap);
  y = new Float32Array(this.cap);
  tx = new Float32Array(this.cap);
  ty = new Float32Array(this.cap);
  age = new Uint32Array(this.cap);
  hunger = new Float32Array(this.cap);
  cooldown = new Uint32Array(this.cap);
  target = new Int32Array(this.cap); // index of hunted/fled animal or -1
  timer = new Uint16Array(this.cap);
  /** population per species index */
  pop: number[] = [];
  everSeen: boolean[] = [];
  /** cumulative deaths per species: [starved, old age, eaten] */
  deaths: [number, number, number][] = [];
  births: number[] = [];
  /** Allow migrants to re-colonise near-extinct species (on by default). */
  migration = true;
  private cells = new Map<number, number[]>();
  private cellsW = 1;

  readonly reg: ContentRegistry;
  private preyOf: Set<number>[];

  constructor(reg: ContentRegistry) {
    this.reg = reg;
    this.preyOf = reg.species.map((s) => new Set(s.prey.map((p) => reg.speciesIdx(p)).filter((v): v is number => v !== undefined)));
    this.pop = reg.species.map(() => 0);
    this.everSeen = reg.species.map(() => false);
    this.deaths = reg.species.map(() => [0, 0, 0]);
    this.births = reg.species.map(() => 0);
  }

  private grow(): void {
    const n = this.cap * 2;
    const g = <T extends Int32Array | Uint8Array | Int8Array | Float32Array | Uint32Array | Uint16Array>(a: T): T => {
      const b = new (a.constructor as new (n: number) => T)(n);
      b.set(a);
      return b;
    };
    this.id = g(this.id);
    this.sp = g(this.sp);
    this.state = g(this.state);
    this.facing = g(this.facing);
    this.x = g(this.x);
    this.y = g(this.y);
    this.tx = g(this.tx);
    this.ty = g(this.ty);
    this.age = g(this.age);
    this.hunger = g(this.hunger);
    this.cooldown = g(this.cooldown);
    this.target = g(this.target);
    this.timer = g(this.timer);
    this.cap = n;
  }

  spawn(spIdx: number, x: number, y: number, adult = true, seed = 0): number {
    if (this.count >= MAX_ANIMALS) return -1;
    const def = this.reg.species[spIdx];
    if (!def || this.pop[spIdx]! >= def.maxPopulation) return -1;
    if (this.count >= this.cap) this.grow();
    const i = this.count++;
    const id = this.nextId++;
    this.id[i] = id;
    this.sp[i] = spIdx;
    this.state[i] = STATE.idle;
    this.facing[i] = (hash3(id, seed, 1) & 1) ? 1 : -1;
    this.x[i] = x;
    this.y[i] = y;
    this.tx[i] = x;
    this.ty[i] = y;
    const r = (hash3(id, seed, 2) & 1023) / 1023;
    this.age[i] = Math.round((adult ? def.maturityDays + r * (def.lifespanDays - def.maturityDays) * 0.5 : 0) * TICKS_PER_DAY);
    this.hunger[i] = def.diet === 'carnivore' ? 0.02 + r * 0.1 : 0.15 + r * 0.2;
    this.cooldown[i] = Math.round(def.breedCooldownDays * TICKS_PER_DAY * r);
    this.target[i] = -1;
    this.timer[i] = 0;
    this.pop[spIdx]!++;
    this.everSeen[spIdx] = true;
    return id;
  }

  private remove(i: number): void {
    const last = this.count - 1;
    this.pop[this.sp[i]!]!--;
    if (i !== last) {
      this.id[i] = this.id[last]!;
      this.sp[i] = this.sp[last]!;
      this.state[i] = this.state[last]!;
      this.facing[i] = this.facing[last]!;
      this.x[i] = this.x[last]!;
      this.y[i] = this.y[last]!;
      this.tx[i] = this.tx[last]!;
      this.ty[i] = this.ty[last]!;
      this.age[i] = this.age[last]!;
      this.hunger[i] = this.hunger[last]!;
      this.cooldown[i] = this.cooldown[last]!;
      this.target[i] = this.target[last]!;
      this.timer[i] = this.timer[last]!;
    }
    this.count--;
  }

  // ------------------------------------------------------------- spatial hash
  private rebuildCells(grid: WorldGrid): void {
    this.cells.clear();
    this.cellsW = Math.ceil(grid.width / CELL);
    for (let i = 0; i < this.count; i++) {
      const k = Math.floor(this.y[i]! / CELL) * this.cellsW + Math.floor(this.x[i]! / CELL);
      let arr = this.cells.get(k);
      if (!arr) this.cells.set(k, (arr = []));
      arr.push(i);
    }
  }

  private nearest(i: number, range: number, pred: (j: number) => boolean): number {
    const x = this.x[i]!;
    const y = this.y[i]!;
    let best = -1;
    let bd = range * range;
    const c0x = Math.floor((x - range) / CELL);
    const c1x = Math.floor((x + range) / CELL);
    const c0y = Math.floor((y - range) / CELL);
    const c1y = Math.floor((y + range) / CELL);
    for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
      const arr = this.cells.get(cy * this.cellsW + cx);
      if (!arr) continue;
      for (const j of arr) {
        if (j === i || j >= this.count) continue;
        const dx = this.x[j]! - x;
        const dy = this.y[j]! - y;
        const d = dx * dx + dy * dy;
        if (d < bd && pred(j)) {
          bd = d;
          best = j;
        }
      }
    }
    return best;
  }

  // ------------------------------------------------------------------- tick
  step(grid: WorldGrid, tick: number, seed: number, daylight: number, ev: AnimalEvents): void {
    if (this.count === 0) return;
    if (tick % DECIDE_EVERY === 0) this.rebuildCells(grid);
    const reg = this.reg;
    const species = reg.species;
    const preyOf = this.preyOf;
    const W = grid.width;
    const isWaterTile = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return true;
      return reg.isWater(grid.layers.biome[(y | 0) * W + (x | 0)]!);
    };
    const deaths: number[] = [];

    for (let i = 0; i < this.count; i++) {
      const s = this.sp[i]!;
      const def = species[s]!;
      this.age[i]!++;
      this.hunger[i]! += 1 / (def.starveDays * TICKS_PER_DAY);
      if (this.cooldown[i]! > 0) this.cooldown[i]!--;
      if (this.hunger[i]! >= 1 || this.age[i]! >= def.lifespanDays * TICKS_PER_DAY) {
        deaths.push(i);
        continue;
      }
      if (this.timer[i]! > 0) this.timer[i]!--;
      const id = this.id[i]!;
      if ((tick + id) % DECIDE_EVERY === 0) {
        const st0 = this.state[i]!;
        // Committed activities (journeys, grazing, resting, eating) can still be interrupted by danger or prey.
        if (this.timer[i] === 0 || st0 === STATE.idle) this.decide(i, def, preyOf, grid, tick, seed, daylight, ev, false);
        else if (st0 !== STATE.eat && st0 !== STATE.hunt && st0 !== STATE.flee) this.decide(i, def, preyOf, grid, tick, seed, daylight, ev, true);
      }
      // movement
      const st = this.state[i]!;
      if (st === STATE.wander || st === STATE.flee || st === STATE.hunt) {
        let tx = this.tx[i]!;
        let ty = this.ty[i]!;
        if (st === STATE.hunt) {
          const t = this.target[i]!;
          if (t < 0 || t >= this.count || !preyOf[s]!.has(this.sp[t]!) || this.hunger[t]! >= 1) {
            this.state[i] = STATE.idle;
            continue;
          }
          tx = this.x[t]!;
          ty = this.y[t]!;
        }
        const dx = tx - this.x[i]!;
        const dy = ty - this.y[i]!;
        const d = Math.hypot(dx, dy);
        const v = def.speed * (st === STATE.wander ? 1 : st === STATE.hunt ? 1.95 : 1.55);
        if (d < v) {
          if (st === STATE.wander) {
            this.state[i] = STATE.idle;
            this.timer[i] = 0;
          }
        } else {
          const nx = this.x[i]! + (dx / d) * v;
          const ny = this.y[i]! + (dy / d) * v;
          if (isWaterTile(nx, ny)) {
            this.state[i] = STATE.idle;
            this.timer[i] = 0;
          } else {
            this.x[i] = nx;
            this.y[i] = ny;
            if (Math.abs(dx) > 0.05) this.facing[i] = dx > 0 ? 1 : -1;
          }
        }
        if (st === STATE.hunt) {
          const t = this.target[i]!;
          if (t >= 0 && t < this.count && Math.hypot(this.x[t]! - this.x[i]!, this.y[t]! - this.y[i]!) < 0.8) {
            // catch: prey dies, predator eats
            const meal = Math.min(0.95, 0.45 + 0.5 * (species[this.sp[t]!]!.size / def.size));
            this.hunger[i] = Math.max(0, this.hunger[i]! - meal);
            this.state[i] = STATE.eat;
            this.timer[i] = 40;
            this.target[i] = -1;
            this.hunger[t] = 3; // dies at the death sweep below (3 = eaten)
          }
        }
      }
    }
    // remove the dead (from the end so indices stay valid) — includes animals marked as caught
    for (let i = this.count - 1; i >= 0; i--) {
      if (this.hunger[i]! >= 1 || this.age[i]! >= species[this.sp[i]!]!.lifespanDays * TICKS_PER_DAY) {
        const s = this.sp[i]!;
        this.deaths[s]![this.hunger[i]! >= 3 ? 2 : this.hunger[i]! >= 1 ? 0 : 1]!++;
        this.remove(i);
        if (this.pop[s] === 0 && this.everSeen[s]) {
          this.everSeen[s] = false;
          ev.emit('species.extinct', 'important', `The ${(species[s]!.plural ?? species[s]!.name + 's').toLowerCase()} have died out in this world.`, { species: species[s]!.id });
        }
      }
    }
    void deaths;
    if (this.migration && tick % (TICKS_PER_DAY * 5) === 0) this.migrate(grid, tick, seed, ev);
  }

  /** Recovery: nearly vanished species occasionally receive a few migrants from beyond the map. */
  private migrate(grid: WorldGrid, tick: number, seed: number, ev: AnimalEvents): void {
    this.reg.species.forEach((def, s) => {
      const viable = def.herd > 0.5 ? 6 : 3;
      if (this.pop[s]! >= viable || def.density <= 0) return;
      if ((hash3(tick, s, seed + 99) & 1023) / 1023 > 0.25) return;
      const before = this.pop[s]!;
      for (let attempt = 0; attempt < 400; attempt++) {
        const ti = hash3(tick + attempt, s, seed + 7) % grid.size;
        if (this.reg.isWater(grid.layers.biome[ti]!) || !this.habitatScore(def, grid, ti)) continue;
        const t = effectiveTemperature(grid.layers.temperature[ti]!, grid.layers.height[ti]!);
        if (t < def.temperature[0] || t > def.temperature[1]) continue;
        const x = (ti % grid.width) + 0.5;
        const y = Math.floor(ti / grid.width) + 0.5;
        this.spawnNear(grid, s, x, y, def.herd > 0.5 ? 5 : 2, tick + s);
        break;
      }
      const n = this.pop[s]! - before;
      if (n > 0) ev.emit('migration.arrived', 'info', `${n} ${n > 1 ? (def.plural ?? def.name + 's').toLowerCase() : def.name.toLowerCase()} migrated into the land from afar.`, { species: def.id, count: n });
    });
  }

  private decide(
    i: number, def: SpeciesDef, preyOf: Set<number>[], grid: WorldGrid, tick: number, seed: number, daylight: number, ev: AnimalEvents,
    interruptOnly: boolean,
  ): void {
    const s = this.sp[i]!;
    const id = this.id[i]!;
    const rnd = (k: number) => (hash3(id, tick, seed + k) & 0xffff) / 0xffff;
    const x = this.x[i]!;
    const y = this.y[i]!;
    const W = grid.width;
    const reg = this.reg;
    const hunger = this.hunger[i]!;
    const adult = this.age[i]! >= def.maturityDays * TICKS_PER_DAY;

    // 1. flee from predators
    if (def.diet !== 'carnivore' || def.size < 1) {
      const near = this.nearest(i, def.senseRange * 0.8, (j) => preyOf[this.sp[j]!]!.has(s) && this.state[j] === STATE.hunt);
      if (near >= 0) {
        const dx = x - this.x[near]!;
        const dy = y - this.y[near]!;
        const d = Math.hypot(dx, dy) || 1;
        this.setTarget(i, x + (dx / d) * 8 + (rnd(1) - 0.5) * 3, y + (dy / d) * 8 + (rnd(2) - 0.5) * 3, grid);
        this.state[i] = STATE.flee;
        this.timer[i] = 0;
        return;
      }
    }
    const hungry = def.prey.length > 0 && this.hunger[i]! > (def.diet === 'omnivore' ? 0.7 : 0.3);
    if (interruptOnly && !hungry) return;
    // 2. hunt
    if (def.prey.length && hunger > (def.diet === 'omnivore' ? 0.7 : 0.3)) {
      const prey = this.nearest(i, def.senseRange, (j) => preyOf[s]!.has(this.sp[j]!));
      if (prey >= 0) {
        this.target[i] = prey;
        this.state[i] = STATE.hunt;
        this.timer[i] = 0;
        return;
      }
      if (interruptOnly) return;
      if (def.diet === 'carnivore') {
        // roam widely while searching for prey
        const a = rnd(5) * Math.PI * 2;
        this.setTarget(i, x + Math.cos(a) * 22, y + Math.sin(a) * 22, grid);
        this.state[i] = STATE.wander;
        this.commit(i, def);
        return;
      }
    }
    // 3. graze
    const ti = (y | 0) * W + (x | 0);
    if (def.diet !== 'carnivore' && hunger > 0.25) {
      const veg = grid.layers.vegetation[ti]!;
      if (veg > 25) {
        const bite = Math.min(veg - 10, Math.round(10 * def.size + 4));
        grid.layers.vegetation[ti] = veg - bite;
        ev.touch(ti);
        this.hunger[i] = Math.max(0, hunger - 0.16 * (def.diet === 'omnivore' ? 0.8 : 1));
        this.state[i] = STATE.graze;
        this.timer[i] = 16;
        return;
      }
      // look around for greener pasture in preferred habitat
      let bx = -1;
      let by = -1;
      let bv = -1;
      for (let k = 0; k < 6; k++) {
        const cx = Math.floor(x + (rnd(10 + k) - 0.5) * 12);
        const cy = Math.floor(y + (rnd(20 + k) - 0.5) * 12);
        if (!grid.inBounds(cx, cy)) continue;
        const ci = cy * W + cx;
        if (reg.isWater(grid.layers.biome[ci]!)) continue;
        const v = grid.layers.vegetation[ci]! + (this.habitatScore(def, grid, ci) ? 40 : 0);
        if (v > bv) {
          bv = v;
          bx = cx + 0.5;
          by = cy + 0.5;
        }
      }
      if (bx >= 0) {
        this.setTarget(i, bx, by, grid);
        this.state[i] = STATE.wander;
        this.commit(i, def);
        return;
      }
    }
    // 4. breed
    if (adult && hunger < 0.35 && this.cooldown[i] === 0 && this.pop[s]! < def.maxPopulation) {
      const mateRange = def.herd < 0.3 ? Math.max(6, def.senseRange * 1.5) : 5;
      const mate = this.nearest(i, mateRange, (j) => this.sp[j] === s && this.age[j]! >= def.maturityDays * TICKS_PER_DAY);
      // crowding: fewer births where the species is already dense
      let crowd = 0;
      if (mate >= 0) {
        const arr = this.cells.get(Math.floor(y / CELL) * this.cellsW + Math.floor(x / CELL));
        if (arr) for (const j of arr) if (j < this.count && this.sp[j] === s) crowd++;
      }
      if (mate >= 0 && crowd > (def.size < 0.6 ? 10 : 14)) {
        this.cooldown[i] = Math.round(def.breedCooldownDays * TICKS_PER_DAY * 0.5);
      } else if (mate < 0 && def.herd < 0.3 && rnd(80) < 0.5) {
        // solitary animals go looking for a partner
        const far = this.nearest(i, 40, (j) => this.sp[j] === s);
        if (far >= 0) {
          this.setTarget(i, this.x[far]!, this.y[far]!, grid);
          this.state[i] = STATE.wander;
          this.commit(i, def);
          return;
        }
      } else if (mate >= 0) {
        const n = def.litter[0] + Math.floor(rnd(30) * (def.litter[1] - def.litter[0] + 1));
        for (let k = 0; k < n; k++) if (this.spawn(s, x + (rnd(40 + k) - 0.5), y + (rnd(50 + k) - 0.5), false, tick + k) >= 0) this.births[s]!++;
        this.cooldown[i] = Math.round(def.breedCooldownDays * TICKS_PER_DAY);
        this.cooldown[mate] = Math.round(def.breedCooldownDays * TICKS_PER_DAY * 0.5);
        this.hunger[i] = Math.min(0.9, hunger + 0.15);
        this.state[i] = STATE.idle;
        return;
      }
    }
    // 5. rest at night, herd or wander by day
    if (daylight < 0.15 && def.diet === 'herbivore') {
      this.state[i] = STATE.rest;
      this.timer[i] = 40;
      return;
    }
    if (rnd(60) < 0.35) {
      this.state[i] = STATE.idle;
      this.timer[i] = Math.round(10 + rnd(61) * 30);
      return;
    }
    let gx = x + (rnd(70) - 0.5) * 10;
    let gy = y + (rnd(71) - 0.5) * 10;
    if (def.herd > 0 && rnd(72) < def.herd) {
      const kin = this.nearest(i, 12, (j) => this.sp[j] === s);
      if (kin >= 0) {
        gx = this.x[kin]! + (rnd(73) - 0.5) * 3;
        gy = this.y[kin]! + (rnd(74) - 0.5) * 3;
      }
    }
    // dislike unsuitable climate: drift toward warmer/colder latitude
    const t = effectiveTemperature(grid.layers.temperature[ti]!, grid.layers.height[ti]!);
    if (t < def.temperature[0]) gy += grid.height / 2 > y ? 4 : -4;
    if (t > def.temperature[1]) gy += grid.height / 2 > y ? -4 : 4;
    this.setTarget(i, gx, gy, grid);
    this.state[i] = STATE.wander;
    this.commit(i, def);
  }

  /** Commit to the current journey for roughly the time it takes to arrive. */
  private commit(i: number, def: SpeciesDef): void {
    const d = Math.hypot(this.tx[i]! - this.x[i]!, this.ty[i]! - this.y[i]!);
    this.timer[i] = Math.min(400, Math.round(d / def.speed) + 4);
  }

  private habitatScore(def: SpeciesDef, grid: WorldGrid, ti: number): boolean {
    const tags = this.reg.biomes[grid.layers.biome[ti]!]!.tags;
    return def.habitats.some((h) => tags.includes(h));
  }

  private setTarget(i: number, x: number, y: number, grid: WorldGrid): void {
    this.tx[i] = Math.max(0.5, Math.min(grid.width - 0.5, x));
    this.ty[i] = Math.max(0.5, Math.min(grid.height - 0.5, y));
    this.target[i] = -1;
  }

  // -------------------------------------------------------------- populate
  /** Seed a freshly generated (or pre-wildlife) world with animals in suitable habitat. */
  populate(grid: WorldGrid, seed: number): number {
    const reg = this.reg;
    const W = grid.width;
    let land = 0;
    for (let i = 0; i < grid.size; i++) if (!reg.isWater(grid.layers.biome[i]!)) land++;
    let spawned = 0;
    reg.species.forEach((def, s) => {
      const target = Math.round((def.density * land) / 1000);
      let placed = 0;
      for (let attempt = 0; attempt < target * 40 && placed < target; attempt++) {
        const ti = hash3(seed, s, attempt) % grid.size;
        const b = grid.layers.biome[ti]!;
        if (reg.isWater(b) || !this.habitatScore(def, grid, ti)) continue;
        const t = effectiveTemperature(grid.layers.temperature[ti]!, grid.layers.height[ti]!);
        if (t < def.temperature[0] || t > def.temperature[1]) continue;
        const group = def.herd > 0.5 ? 2 + (hash3(seed, s, attempt + 7) % 4) : 1;
        for (let k = 0; k < group && placed < target; k++) {
          const ox = ((hash3(seed, ti, k) & 255) / 255 - 0.5) * 3;
          const oy = ((hash3(seed, ti, k + 9) & 255) / 255 - 0.5) * 3;
          const x = (ti % W) + 0.5 + ox;
          const y = Math.floor(ti / W) + 0.5 + oy;
          if (!grid.inBounds(x | 0, y | 0) || reg.isWater(grid.layers.biome[(y | 0) * W + (x | 0)]!)) continue;
          if (this.spawn(s, x, y, true, attempt * 31 + k) >= 0) {
            placed++;
            spawned++;
          }
        }
      }
    });
    return spawned;
  }

  /** Spawn up to n animals of a species near a point (god tool). Returns ids. */
  spawnNear(grid: WorldGrid, spIdx: number, x: number, y: number, n: number, seed: number): number[] {
    const ids: number[] = [];
    for (let k = 0; k < n * 6 && ids.length < n; k++) {
      const px = x + 0.5 + ((hash3(seed, k, 1) & 1023) / 1023 - 0.5) * Math.min(8, 1 + n * 0.6);
      const py = y + 0.5 + ((hash3(seed, k, 2) & 1023) / 1023 - 0.5) * Math.min(8, 1 + n * 0.6);
      if (!grid.inBounds(px | 0, py | 0) || this.reg.isWater(grid.layers.biome[(py | 0) * grid.width + (px | 0)]!)) continue;
      const id = this.spawn(spIdx, px, py, true, seed + k);
      if (id >= 0) ids.push(id);
    }
    return ids;
  }

  nearestTo(x: number, y: number, maxDist: number): number {
    let best = -1;
    let bd = maxDist * maxDist;
    for (let i = 0; i < this.count; i++) {
      const d = (this.x[i]! - x) ** 2 + (this.y[i]! - y) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  info(i: number): AnimalInfo {
    const def = this.reg.species[this.sp[i]!]!;
    return {
      id: this.id[i]!, species: def.id, name: def.name, ageDays: Math.floor(this.age[i]! / TICKS_PER_DAY),
      hunger: Math.round(this.hunger[i]! * 100), state: STATE_NAMES[this.state[i]!]!,
      adult: this.age[i]! >= def.maturityDays * TICKS_PER_DAY, x: this.x[i]!, y: this.y[i]!,
    };
  }

  populations(): Record<string, number> {
    return Object.fromEntries(this.reg.species.map((s, k) => [s.id, this.pop[k]!]));
  }

  // ------------------------------------------------------------ persistence
  static readonly FIELDS = 10;
  /** Binary snapshot (species stored by id string table so packs can change). */
  serialize(): Uint8Array {
    const n = this.count;
    const header = JSON.stringify({ v: 1, n, nextId: this.nextId, species: this.reg.species.map((s) => s.id) });
    const hb = new TextEncoder().encode(header);
    const body = new ArrayBuffer(n * 40);
    const dv = new DataView(body);
    for (let i = 0; i < n; i++) {
      const o = i * 40;
      dv.setInt32(o, this.id[i]!, true);
      dv.setUint8(o + 4, this.sp[i]!);
      dv.setUint8(o + 5, this.state[i]!);
      dv.setInt8(o + 6, this.facing[i]!);
      dv.setFloat32(o + 8, this.x[i]!, true);
      dv.setFloat32(o + 12, this.y[i]!, true);
      dv.setFloat32(o + 16, this.tx[i]!, true);
      dv.setFloat32(o + 20, this.ty[i]!, true);
      dv.setUint32(o + 24, this.age[i]!, true);
      dv.setFloat32(o + 28, this.hunger[i]!, true);
      dv.setUint32(o + 32, this.cooldown[i]!, true);
      dv.setUint16(o + 36, this.timer[i]!, true);
    }
    const out = new Uint8Array(4 + hb.length + body.byteLength);
    new DataView(out.buffer).setUint32(0, hb.length, true);
    out.set(hb, 4);
    out.set(new Uint8Array(body), 4 + hb.length);
    return out;
  }

  load(data: Uint8Array): void {
    this.count = 0;
    this.pop = this.reg.species.map(() => 0);
    const dv0 = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const hl = dv0.getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + hl))) as { n: number; nextId: number; species: string[] };
    const map = header.species.map((id) => this.reg.speciesIdx(id) ?? -1);
    const dv = new DataView(data.buffer, data.byteOffset + 4 + hl, header.n * 40);
    for (let k = 0; k < header.n; k++) {
      const o = k * 40;
      const s = map[dv.getUint8(o + 4)]!;
      if (s < 0) continue; // species removed from content packs
      if (this.count >= this.cap) this.grow();
      const i = this.count++;
      this.id[i] = dv.getInt32(o, true);
      this.sp[i] = s;
      this.state[i] = dv.getUint8(o + 5);
      this.facing[i] = dv.getInt8(o + 6);
      this.x[i] = dv.getFloat32(o + 8, true);
      this.y[i] = dv.getFloat32(o + 12, true);
      this.tx[i] = dv.getFloat32(o + 16, true);
      this.ty[i] = dv.getFloat32(o + 20, true);
      this.age[i] = dv.getUint32(o + 24, true);
      this.hunger[i] = dv.getFloat32(o + 28, true);
      this.cooldown[i] = dv.getUint32(o + 32, true);
      this.timer[i] = dv.getUint16(o + 36, true);
      this.target[i] = -1;
      this.pop[s]!++;
      this.everSeen[s] = true;
    }
    this.nextId = header.nextId;
  }

  /** Compact network snapshot: per animal 12 bytes (id u32, x u16, y u16 in 1/32 tiles, species u8, state u8, facing i8, age bucket u8). */
  netSnapshot(): Uint8Array {
    const out = new Uint8Array(this.count * 12);
    const dv = new DataView(out.buffer);
    for (let i = 0; i < this.count; i++) {
      const o = i * 12;
      dv.setUint32(o, this.id[i]!, true);
      dv.setUint16(o + 4, Math.max(0, Math.min(65535, Math.round(this.x[i]! * 32))), true);
      dv.setUint16(o + 6, Math.max(0, Math.min(65535, Math.round(this.y[i]! * 32))), true);
      dv.setUint8(o + 8, this.sp[i]!);
      dv.setUint8(o + 9, this.state[i]!);
      dv.setInt8(o + 10, this.facing[i]!);
      const def = this.reg.species[this.sp[i]!]!;
      dv.setUint8(o + 11, Math.min(255, Math.round((this.age[i]! / (def.maturityDays * TICKS_PER_DAY)) * 100)));
    }
    return out;
  }
}
