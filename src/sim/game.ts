// Authoritative game simulation. Clients send intents; everything is validated here.
// Runs identically in the browser (single player / offline) and on the Node host (multiplayer).
import { World } from './world.ts';
import { BLOCKS, DECOR, ITEMS, RECIPES, AIR, bid, did, decorByName, item, blockByName, type Drop, type ToolType } from './content.ts';
import { makeInv, add, remove, count, has, HOTBAR, type Stack, type Slots } from './inventory.ts';
import { Rng } from './rng.ts';
import { stepCreatures, spawnAround, type Creature } from './creatures.ts';
import { Progression, nodeById, type SkillId } from './progression.ts';
import type { Realm } from './realm.ts';

export interface GameConfig {
  dayLengthSec: number;     // real seconds per in-game day
  daysPerSeason: number;    // 4 seasons per year
  warEveryYears: number;    // the great war interval
  maxCreatures: number;
  creativeAllowed: boolean; // god tools allowed (sandbox worlds only)
  legacyTraitSlots: number; legacyHeirlooms: number;
}
export const DEFAULT_CONFIG: GameConfig = { dayLengthSec: 600, daysPerSeason: 7, warEveryYears: 7, maxCreatures: 160, creativeAllowed: false, legacyTraitSlots: 3, legacyHeirlooms: 1 };

export interface Player {
  id: string; name: string; civ: number;
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  face: number; moving: boolean; running: boolean; onGround: boolean; swimming: boolean;
  hp: number; maxHp: number; stamina: number; hunger: number; thirst: number; warmth: number;
  inv: Slots; equip: Record<'head' | 'body' | 'legs' | 'shield' | 'trinket', Stack | null>; sel: number;
  prog: Progression;
  input: { dx: number; dy: number; run: boolean; jump: boolean };
  swing: number; swingKind: string; hurt: number; dodge: number; block: boolean;
  mine: { key: string; dmg: number } | null; lastAct: number;
  mount: number | null; online: boolean; deaths: number; look: Appearance; title?: string;
  buffs: Record<string, number>; spawn: [number, number, number]; respawnAt?: number;
  blueprint?: { dx: number; dy: number; dz: number; b: string }[];
  lastEat?: number;
}
export interface Appearance { skin: number; hair: number; outfit: number; body: number }
export interface Drop3 { id: number; item: string; n: number; x: number; y: number; z: number; t: number }
export interface GameEvent { t: number; day: number; kind: string; text: string; x?: number; y?: number; who?: string; important?: boolean }
export interface Projectile { id: number; owner: string; x: number; y: number; z: number; vx: number; vy: number; vz: number; dmg: number; life: number; kind: string }

export type Intent =
  | { t: 'input'; dx: number; dy: number; run: boolean; jump: boolean; face?: number }
  | { t: 'hit'; x: number; y: number; z: number }               // mine block / harvest decor
  | { t: 'place'; x: number; y: number; z: number; slot: number } // place into cell
  | { t: 'use'; slot: number }                                  // eat / drink / equip
  | { t: 'attack'; face: number }
  | { t: 'dodge'; face: number }
  | { t: 'block'; on: boolean }
  | { t: 'interact'; x: number; y: number; z: number }
  | { t: 'craft'; recipe: string; n: number }
  | { t: 'select'; slot: number }
  | { t: 'swap'; a: number; b: number }                          // inventory slots (equip slots are 100..104)
  | { t: 'drop'; slot: number }
  | { t: 'tame'; target: number }
  | { t: 'mount'; target: number | null }
  | { t: 'command'; target: number; cmd: 'follow' | 'stay' | 'guard' | 'work' | 'release' }
  | { t: 'learn'; skill: string }
  | { t: 'give'; civ: number; item: string; n: number }          // contribute to civilisation stockpile
  | { t: 'ability'; id: string; face?: number }
  | { t: 'store'; x: number; y: number; z: number; slot: number; dir: 'put' | 'take' }
  | { t: 'chat'; text: string };

const EQUIP_SLOTS = ['head', 'body', 'legs', 'shield', 'trinket'] as const;
export const REACH = 4.6;

export class Game {
  world: World; cfg: GameConfig; rng: Rng;
  t = 0; tick = 0;
  players = new Map<string, Player>();
  creatures: Creature[] = [];
  drops: Drop3[] = [];
  projectiles: Projectile[] = [];
  events: GameEvent[] = [];
  nextId = 1;
  weather = { kind: 'clear' as 'clear' | 'rain' | 'storm' | 'fog' | 'snow', until: 0, rain: 0, fog: 0, storm: 0, snow: 0 };
  realm: Realm | null = null;
  containers = new Map<number, Slots>(); // decor cell -> stored stacks (chests, crates)
  growth = new Map<number, number>(); // decor cell -> planted day (crops/regrowth)
  fx: { kind: string; x: number; y: number; z: number; t: number; data?: unknown }[] = []; // transient effects for clients

  constructor(world: World, cfg: Partial<GameConfig> = {}) {
    this.world = world; this.cfg = { ...DEFAULT_CONFIG, ...cfg };
    this.rng = new Rng(world.meta.seed ^ 0x9a3e);
    this.t = this.cfg.dayLengthSec * 0.29; // first morning, 7am
    this.weather.until = this.t + this.cfg.dayLengthSec * 0.6;
  }

  // ------------------------------------------------------------------ calendar
  get day() { return this.t / this.cfg.dayLengthSec; }
  get daysPerYear() { return this.cfg.daysPerSeason * 4; }
  calendar() {
    const d = this.day, dpy = this.daysPerYear;
    const year = Math.floor(d / dpy), doy = d - year * dpy;
    const season = Math.floor(doy / this.cfg.daysPerSeason);
    const tod = d - Math.floor(d); // 0 = midnight
    return { day: Math.floor(d), year, dayOfYear: Math.floor(doy), season, seasonName: ['Spring', 'Summer', 'Autumn', 'Winter'][season], tod, hour: tod * 24 };
  }
  /** 0 at night .. 1 at noon, smooth dawn/dusk. */
  daylight() { const h = this.calendar().hour; return Math.max(0, Math.min(1, (h < 12 ? (h - 5) / 2.5 : (19.5 - h) / 2.5))); }
  sunset() { const h = this.calendar().hour; const a = Math.max(0, 1 - Math.abs(h - 18.3) / 1.6), b = Math.max(0, 1 - Math.abs(h - 6.2) / 1.3) * 0.6; return Math.max(a, b); }

  log(kind: string, text: string, o: Partial<GameEvent> = {}) {
    const e = { t: this.t, day: Math.floor(this.day), kind, text, ...o };
    this.events.push(e);
    if (this.events.length > 400) this.events.splice(0, this.events.length - 400);
    if (this.realm && (o.important || kind === 'history')) this.realm.history.record(this, kind, text, o);
    return e;
  }

  // ------------------------------------------------------------------ players
  addPlayer(id: string, name: string, look: Appearance = { skin: 0, hair: 0, outfit: 0, body: 0 }): Player {
    const ex = this.players.get(id);
    if (ex) { ex.online = true; return ex; }
    const [sx, sy, sz] = this.world.meta.spawn;
    const p: Player = {
      id, name, civ: 0, x: sx + 0.5 + (this.players.size % 3) * 0.6, y: sy + 0.5, z: sz, vx: 0, vy: 0, vz: 0, face: Math.PI / 4, moving: false, running: false, onGround: true, swimming: false,
      hp: 100, maxHp: 100, stamina: 100, hunger: 100, thirst: 100, warmth: 100, inv: makeInv(), equip: { head: null, body: null, legs: null, shield: null, trinket: null }, sel: 0,
      prog: new Progression(), input: { dx: 0, dy: 0, run: false, jump: false }, swing: 0, swingKind: '', hurt: 0, dodge: 0, block: false, mine: null, lastAct: 0,
      mount: null, online: true, deaths: 0, look, buffs: {}, spawn: [sx + 0.5, sy + 0.5, sz],
    };
    for (const [it, n] of [['stone_axe', 1], ['stone_pick', 1], ['flint_spear', 1], ['torch', 6], ['berries', 10], ['campfire', 1], ['seed_grain', 4], ['water_skin', 1]] as [string, number][]) add(p.inv, it, n);
    this.players.set(id, p);
    this.log('join', `${name} joined the clan.`, { who: name });
    this.realm?.onPlayerJoin(this, p);
    return p;
  }

  heldItem(p: Player) { const s = p.inv[p.sel]; return s ? ITEMS.get(s.id) : undefined; }
  defense(p: Player) { let d = 0; for (const k of EQUIP_SLOTS) { const s = p.equip[k]; if (s) d += ITEMS.get(s.id)?.armor?.def ?? 0; } return d + p.prog.bonus('defense'); }
  hasSpecial(p: Player, sp: string) { return EQUIP_SLOTS.some((k) => { const s = p.equip[k]; return s && ITEMS.get(s.id)?.armor?.special === sp; }) || this.heldItem(p)?.weapon?.special === sp; }

  intent(pid: string, it: Intent) {
    const p = this.players.get(pid);
    if (!p || p.hp <= 0 && it.t !== 'input') return;
    switch (it.t) {
      case 'input': {
        const l = Math.hypot(it.dx, it.dy);
        p.input = { dx: l > 1 ? it.dx / l : it.dx || 0, dy: l > 1 ? it.dy / l : it.dy || 0, run: !!it.run, jump: !!it.jump };
        if (typeof it.face === 'number' && isFinite(it.face)) p.face = it.face;
        break;
      }
      case 'select': if (it.slot >= 0 && it.slot < HOTBAR) p.sel = it.slot | 0; break;
      case 'hit': this.hit(p, it.x | 0, it.y | 0, it.z | 0); break;
      case 'place': this.place(p, it.x | 0, it.y | 0, it.z | 0, it.slot | 0); break;
      case 'use': this.use(p, it.slot | 0); break;
      case 'attack': this.attack(p, it.face); break;
      case 'dodge': if (p.stamina >= 20 && p.dodge <= 0) { p.dodge = 0.35; p.stamina -= 20; p.face = it.face; } break;
      case 'block': p.block = !!it.on && !!p.equip.shield; break;
      case 'interact': this.interact(p, it.x | 0, it.y | 0, it.z | 0); break;
      case 'craft': this.craft(p, String(it.recipe), Math.max(1, Math.min(20, it.n | 0))); break;
      case 'swap': this.swap(p, it.a | 0, it.b | 0); break;
      case 'drop': { const s = p.inv[it.slot | 0]; if (s) { this.spawnDrop(s.id, s.n, p.x + Math.cos(p.face) * 0.8, p.y + Math.sin(p.face) * 0.8, p.z); p.inv[it.slot | 0] = null; } break; }
      case 'tame': this.tameAttempt(p, it.target); break;
      case 'mount': this.mountReq(p, it.target); break;
      case 'command': this.command(p, it.target, it.cmd); break;
      case 'learn': p.prog.learn(it.skill); break;
      case 'give': if (this.realm && remove(p.inv, it.item, Math.max(1, it.n | 0))) this.realm.contribute(this, p, it.item, Math.max(1, it.n | 0)); break;
      case 'store': this.store(p, it.x | 0, it.y | 0, it.z | 0, it.slot | 0, it.dir); break;
      case 'ability': this.ability(p, String(it.id), typeof it.face === 'number' ? it.face : p.face); break;
      case 'chat': this.log('chat', `${p.name}: ${String(it.text).slice(0, 200)}`, { who: p.name }); break;
    }
  }

  // ------------------------------------------------------------------ physics
  movePlayer(p: Player, dt: number) {
    const w = this.world;
    if (p.mount !== null) {
      const c = this.creatures.find((k) => k.id === p.mount);
      if (!c || c.hp <= 0) { p.mount = null; } else {
        c.rider = p.id;
        const sp = (c.sp.rideSpeed ?? c.sp.speed) * (p.input.run ? 1.35 : 1) * (1 + p.prog.bonus('ride'));
        c.vx = p.input.dx * sp; c.vy = p.input.dy * sp;
        if (p.input.dx || p.input.dy) c.face = Math.atan2(p.input.dy, p.input.dx);
        p.x = c.x; p.y = c.y; p.z = c.z + 0.8; p.face = c.face; p.moving = !!(p.input.dx || p.input.dy);
        return;
      }
    }
    const inWater = !!w.liquid(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z + 0.3));
    p.swimming = inWater && w.liquid(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)) === 'water';
    const lava = w.liquid(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z + 0.1)) === 'lava';
    if (lava) this.damagePlayer(p, 30 * dt, 'lava');
    let speed = 3.2 * (1 + p.prog.bonus('speed')) * (p.buffs.swift ? 1.2 : 1);
    const ground = BLOCKS[w.get(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z - 0.05))];
    if (ground.walkSpeed) speed *= ground.walkSpeed;
    p.running = p.input.run && p.stamina > 5 && !p.swimming;
    if (p.running) speed *= 1.6;
    if (p.swimming) speed *= 0.6;
    if (p.dodge > 0) { speed = 9; p.dodge -= dt; }
    const dx = p.dodge > 0 ? Math.cos(p.face) : p.input.dx, dy = p.dodge > 0 ? Math.sin(p.face) : p.input.dy;
    p.moving = Math.hypot(dx, dy) > 0.05;
    if (p.moving && p.dodge <= 0) p.face = Math.atan2(dy, dx);
    p.vx = dx * speed; p.vy = dy * speed;
    if (p.running && p.moving) p.stamina = Math.max(0, p.stamina - dt * 9);
    // gravity / buoyancy / jumping
    if (p.swimming) { p.vz = p.input.jump ? 2.5 : Math.max(p.vz - 6 * dt, -1.2); }
    else {
      if (p.input.jump && p.onGround && p.stamina > 4) { p.vz = 6.2; p.onGround = false; p.stamina -= 4; }
      p.vz -= 18 * dt;
      if (p.vz < -14) p.vz = -14;
      // glide with a feather cloak
      if (p.vz < -2.5 && this.hasSpecial(p, 'glide') && p.input.jump) p.vz = -2.5;
    }
    this.moveBody(p, p.vx * dt, p.vy * dt, 0.28, true);
    // bodies don't overlap: slide out of creatures (and they nudge you a little)
    for (const c of this.creatures) {
      if (c.hp <= 0 || c.sp.flying || c.id === p.mount || Math.abs(c.z - p.z) > 1.5) continue;
      const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy), min = c.sp.size * 0.8 + 0.25;
      if (d < min && d > 0.001) { const push = (min - d); const nx = dx / d * push, ny = dy / d * push; this.moveBody(p, nx * 0.8, ny * 0.8, 0.28, false); c.x -= nx * 0.2; c.y -= ny * 0.2; }
    }
    // vertical
    const nz = p.z + p.vz * dt;
    const fx = Math.floor(p.x), fy = Math.floor(p.y);
    if (p.vz <= 0) {
      const g = this.floorUnder(p.x, p.y, p.z, 0.28);
      if (nz <= g) {
        if (p.vz < -11 && !p.swimming) this.damagePlayer(p, (-p.vz - 11) * 6, 'fall');
        p.z = g; p.vz = 0; p.onGround = true;
      } else { p.z = nz; p.onGround = false; }
    } else {
      if (w.solid(fx, fy, Math.floor(nz + 1.7))) p.vz = 0; else p.z = nz;
      p.onGround = false;
    }
    // ladders: climbing when pushing into a wall next to a ladder
    if (w.decorAt(fx, fy, Math.floor(p.z)) === LADDER && (p.input.dx || p.input.dy)) { p.vz = 3; p.z += 3 * dt; }
    if (p.z < 0) { p.z = this.world.groundAt(fx, fy) + 1; }
  }

  /** Highest standing surface under a circle. */
  floorUnder(x: number, y: number, z: number, r: number): number {
    let best = -99;
    for (const [ox, oy] of [[-r, -r], [r, -r], [-r, r], [r, r], [0, 0]]) {
      const cx = Math.floor(x + ox * 0.8), cy = Math.floor(y + oy * 0.8);
      const g = this.world.groundAt(cx, cy, Math.floor(z + 0.5));
      if (g + 1 > best) best = g + 1;
    }
    return best;
  }

  /** Axis-separated movement with auto step-up of one block. */
  moveBody(e: { x: number; y: number; z: number; onGround?: boolean }, dx: number, dy: number, r: number, canStep: boolean) {
    const w = this.world;
    const blockedAt = (x: number, y: number, z: number) => {
      for (const [ox, oy] of [[-r, -r], [r, -r], [-r, r], [r, r]]) {
        const cx = Math.floor(x + ox), cy = Math.floor(y + oy), zi = Math.floor(z + 0.02);
        if (!w.inside(cx, cy)) return true;
        if (w.solid(cx, cy, zi) || w.solid(cx, cy, zi + 1)) return true;
        const d = w.decorAt(cx, cy, zi);
        if (d && DECOR[d].solid) return true;
      }
      return false;
    };
    for (const [ax, ay] of [[dx, 0], [0, dy]]) {
      if (!ax && !ay) continue;
      const nx = e.x + ax, ny = e.y + ay;
      if (!blockedAt(nx, ny, e.z)) { e.x = nx; e.y = ny; continue; }
      if (canStep && (e.onGround ?? true) && !blockedAt(nx, ny, Math.floor(e.z + 0.02) + 1) && !w.solid(Math.floor(e.x), Math.floor(e.y), Math.floor(e.z) + 2)) {
        e.x = nx; e.y = ny; e.z = Math.floor(e.z + 0.02) + 1;
      }
    }
  }

  // ------------------------------------------------------------------ actions
  inReach(p: Player, x: number, y: number, z: number, extra = 0) {
    return Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y, (z + 0.5 - (p.z + 1)) * 0.8) <= REACH + extra + p.prog.bonus('reach');
  }

  toolPower(p: Player, need: ToolType, tier: number) {
    const it = this.heldItem(p);
    const t = it?.tool;
    if (need === 'hand') return t ? 1.2 : 1;
    if (t && t.type === need) return t.tier >= tier ? t.power * (1 + p.prog.bonus('gather')) : 0;
    if (tier > 0) return 0;
    return need === 'shovel' ? 0.7 : 0.35; // bare hands on soft / hard things
  }

  hit(p: Player, x: number, y: number, z: number) {
    const w = this.world;
    if (this.t - p.lastAct < 0.22 || !this.inReach(p, x, y, z)) return;
    p.lastAct = this.t; p.swing = 0.3; p.swingKind = 'work';
    p.face = Math.atan2(y + 0.5 - p.y, x + 0.5 - p.x);
    // decor first (the cell itself or the cell above a block)
    for (const zz of [z, z + 1]) {
      const d = w.decorAt(x, y, zz);
      if (!d) continue;
      const def = DECOR[d];
      if (!def.harvest) continue;
      if (zz === z + 1 && def.solid === false && w.solid(x, y, z) && def.harvest.tool !== 'hand' && !def.tall) continue;
      const owner = this.realm ? this.realm.ownerAt(x, y, zz) : -1;
      if (owner === p.civ) { this.toast(p, `The ${def.label.toLowerCase()} belongs to the clan.`); this.fx.push({ kind: 'clink', x, y, z: zz, t: this.t }); return; }
      const pw = this.toolPower(p, def.harvest.tool, 0);
      if (pw <= 0) { this.fx.push({ kind: 'clink', x, y, z: zz, t: this.t }); return; }
      const key = `d${x},${y},${zz}`;
      if (!p.mine || p.mine.key !== key) p.mine = { key, dmg: 0 };
      p.mine.dmg += pw;
      this.fx.push({ kind: def.tall ? 'chop' : 'leaf', x, y, z: zz, t: this.t });
      if (p.mine.dmg >= def.harvest.hits) {
        p.mine = null;
        this.giveDrops(p, def.harvest.drops, x + 0.5, y + 0.5, zz);
        if (def.harvest.xp) p.prog.gain(def.harvest.xp[0] as SkillId, def.harvest.xp[1], this, p);
        else p.prog.gain('gathering', 1, this, p);
        const box = this.containers.get(w.cell(x, y, zz));
        if (box) { for (const st of box) if (st) this.spawnDrop(st.id, st.n, x + 0.5, y + 0.5, zz); this.containers.delete(w.cell(x, y, zz)); }
        if (owner >= 0 && this.realm) { const civ = this.realm.civs[owner]; civ.buildings = civ.buildings.filter((b) => !(b.x === x && b.y === y && b.z === zz)); civ.relations[p.civ] -= 15; civ.morale = Math.max(0, civ.morale - 5); this.log('raid', `${p.name} tore down a ${def.label.toLowerCase()} of the ${civ.name}.`, { who: p.name, important: true }); }
        const becomes = def.harvest.becomes ? did(def.harvest.becomes) : 0;
        w.setDecor(x, y, zz, becomes);
        if (becomes && DECOR[becomes].growth) this.growth.set(w.cell(x, y, zz), this.day);
        this.fx.push({ kind: def.tall ? 'fell' : 'pop', x, y, z: zz, t: this.t });
        this.realm?.onWorldEdit(this, x, y);
      }
      return;
    }
    const b = BLOCKS[w.get(x, y, z)];
    if (!b || !b.solid || b.hardness >= 9999) return;
    const pw = this.toolPower(p, b.tool, b.tier);
    if (pw <= 0) { this.fx.push({ kind: 'clink', x, y, z, t: this.t }); this.toast(p, `Needs a ${b.tool} (tier ${b.tier})`); return; }
    const key = `${x},${y},${z}`;
    if (!p.mine || p.mine.key !== key) p.mine = { key, dmg: 0 };
    p.mine.dmg += pw;
    this.fx.push({ kind: 'dig', x, y, z, t: this.t, data: b.map });
    this.wearTool(p);
    if (p.buffs.breach) { p.mine.dmg = 1e9; delete p.buffs.breach; }
    if (p.mine.dmg >= b.hardness * 2.2) {
      p.mine = null;
      w.set(x, y, z, AIR);
      // decor standing on top falls off
      const top = w.decorAt(x, y, z + 1);
      if (top) { const dd = DECOR[top]; if (dd.harvest) this.giveDrops(p, dd.harvest.drops, x + 0.5, y + 0.5, z + 1); w.setDecor(x, y, z + 1, 0); }
      this.giveDrops(p, b.drops, x + 0.5, y + 0.5, z);
      p.prog.gain(b.name.startsWith('ore_') ? 'mining' : 'gathering', b.name.startsWith('ore_') ? 6 : 1, this, p);
      this.fx.push({ kind: 'break', x, y, z, t: this.t, data: b.map });
      this.flowLiquids(x, y, z);
      this.realm?.onWorldEdit(this, x, y);
    }
  }

  /** Very small liquid flow: water/lava next to an opened cell spreads into it (and down). */
  flowLiquids(x: number, y: number, z: number) {
    const w = this.world;
    const q: [number, number, number, number][] = [[x, y, z, 0]];
    let n = 0;
    while (q.length && n < 64) {
      const [cx, cy, cz, depth] = q.shift()!;
      if (w.get(cx, cy, cz) !== AIR) continue;
      let src = 0;
      for (const [ox, oy, oz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1]]) {
        const b = w.get(cx + ox, cy + oy, cz + oz);
        if (BLOCKS[b].liquid) { src = b; break; }
      }
      if (!src || depth > 6) continue;
      w.set(cx, cy, cz, src); n++;
      if (BLOCKS[src].liquid === 'lava') { for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (BLOCKS[w.get(cx + ox, cy + oy, cz)].liquid === 'water') w.set(cx, cy, cz, bid('obsidian')); }
      q.push([cx, cy, cz - 1, depth], [cx + 1, cy, cz, depth + 1], [cx - 1, cy, cz, depth + 1], [cx, cy + 1, cz, depth + 1], [cx, cy - 1, cz, depth + 1]);
    }
  }

  wearTool(p: Player) {
    const s = p.inv[p.sel];
    if (s && s.dur !== undefined) { s.dur -= 1; if (s.dur <= 0) { this.toast(p, `${item(s.id).name} broke!`); p.inv[p.sel] = null; } }
  }

  giveDrops(p: Player | null, drops: Drop[], x: number, y: number, z: number) {
    for (const [id, a, b, ch] of drops) {
      if (ch !== undefined && this.rng.next() > ch * (p ? 1 + p.prog.bonus('luck') : 1)) continue;
      const n = a + this.rng.int(b - a + 1);
      if (n <= 0 || !ITEMS.has(id)) continue;
      const left = p ? add(p.inv, id, n) : n;
      if (p && left < n) this.fx.push({ kind: 'pickup', x, y, z, t: this.t, data: { item: id, n: n - left, to: p.id } });
      if (left > 0) this.spawnDrop(id, left, x, y, z);
    }
  }

  spawnDrop(itemId: string, n: number, x: number, y: number, z: number) {
    this.drops.push({ id: this.nextId++, item: itemId, n, x, y, z, t: this.t });
  }

  place(p: Player, x: number, y: number, z: number, slot: number) {
    const w = this.world;
    const s = p.inv[slot]; if (!s || !this.inReach(p, x, y, z)) return;
    const def = ITEMS.get(s.id); if (!def?.places) return;
    if (!w.inside(x, y) || z < 1 || z >= w.H - 1) return;
    const cur = w.get(x, y, z);
    if (cur !== AIR && !BLOCKS[cur].liquid) return;
    const existing = w.decorAt(x, y, z);
    if (existing) {
      const ed = DECOR[existing];
      if (ed.solid || ed.tall || ed.tags || ed.crop || ed.station || ed.storage) return;
      w.setDecor(x, y, z, 0); // build over grass, ferns, flowers, pebbles
    }
    if (this.t - p.lastAct < 0.15) return;
    if (def.places.block) {
      // don't build inside creatures or players
      for (const o of this.players.values()) if (Math.floor(o.x) === x && Math.floor(o.y) === y && z >= Math.floor(o.z) && z <= Math.floor(o.z) + 1) return;
      if (!this.supported(x, y, z)) return;
      w.set(x, y, z, bid(def.places.block));
      p.prog.gain('building', 1, this, p);
    } else if (def.places.decor) {
      const dd = decorByName.get(def.places.decor)!;
      if (!w.solid(x, y, z - 1)) return;
      if (dd.crop && w.get(x, y, z - 1) !== bid('farmland')) { this.toast(p, 'Seeds need farmland — use a hoe on soil.'); return; }
      w.setDecor(x, y, z, dd.id, this.rng.int(dd.variants));
      if (dd.growth) this.growth.set(w.cell(x, y, z), this.day);
      if (dd.crop) p.prog.gain('farming', 2, this, p); else p.prog.gain('building', 3, this, p);
      if (dd.tags?.includes('home') || dd.tags?.includes('totem')) this.realm?.onStructure(this, p, dd.name, x, y, z);
    } else return;
    p.lastAct = this.t; p.swing = 0.25; p.swingKind = 'work';
    s.n -= 1; if (s.n <= 0) p.inv[slot] = null;
    this.fx.push({ kind: 'place', x, y, z, t: this.t });
    this.realm?.onWorldEdit(this, x, y);
  }

  supported(x: number, y: number, z: number) {
    const w = this.world;
    return [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].some(([a, b, c]) => w.solid(x + a, y + b, z + c));
  }

  use(p: Player, slot: number) {
    const s = p.inv[slot]; if (!s) return;
    const def = ITEMS.get(s.id); if (!def) return;
    if (def.food) {
      if (this.t - (p.lastEat ?? -9) < 0.5) return;
      p.lastEat = this.t;
      const k = 1 + p.prog.bonus('food');
      p.hunger = Math.min(100, p.hunger + def.food.hunger * k);
      p.thirst = Math.min(100, p.thirst + (def.food.thirst ?? 0) * k);
      p.hp = Math.max(1, Math.min(p.maxHp, p.hp + (def.food.hp ?? 0) * k));
      if (def.food.buff) p.buffs[def.food.buff] = this.t + 240;
      if (s.id === 'water_skin') { this.toast(p, 'Refreshing.'); return; } // reusable skin; refill at water
      s.n -= 1; if (s.n <= 0) p.inv[slot] = null;
      this.fx.push({ kind: 'eat', x: p.x, y: p.y, z: p.z + 1.2, t: this.t, data: s.id });
      p.prog.gain('survival', 1, this, p);
      return;
    }
    if (def.armor) { this.swap(p, slot, 100 + EQUIP_SLOTS.indexOf(def.armor.slot)); return; }
    if (def.kind === 'egg') { this.hatchEgg(p, slot); return; }
    if (def.id === 'treasure_map') { const poi = this.world.meta.pois.find((q) => q.kind === 'ruin' || q.kind === 'dungeon'); if (poi) this.toast(p, `The map points to ${poi.name} (${poi.x}, ${poi.y}).`); }
  }

  swap(p: Player, a: number, b: number) {
    const get = (i: number) => (i >= 100 ? p.equip[EQUIP_SLOTS[i - 100]] : p.inv[i]) ?? null;
    const set = (i: number, v: Stack | null) => { if (i >= 100) p.equip[EQUIP_SLOTS[i - 100]] = v; else p.inv[i] = v; };
    const valid = (i: number) => (i >= 0 && i < p.inv.length) || (i >= 100 && i < 105);
    if (!valid(a) || !valid(b) || a === b) return;
    const A = get(a), B = get(b);
    const fitsSlot = (s: Stack | null, i: number) => i < 100 || !s || ITEMS.get(s.id)?.armor?.slot === EQUIP_SLOTS[i - 100];
    if (!fitsSlot(A, b) || !fitsSlot(B, a)) return;
    if (A && B && A.id === B.id && b < 100) { const max = item(A.id).stack; const k = Math.min(max - B.n, A.n); B.n += k; A.n -= k; set(a, A.n > 0 ? A : null); return; }
    set(a, B); set(b, A);
  }

  craft(p: Player, rid: string, n: number) {
    const r = RECIPES.find((q) => q.id === rid); if (!r) return;
    if (r.station && !this.nearStation(p, r.station)) { this.toast(p, `Needs a ${r.station} nearby.`); return; }
    if (r.skill && !p.prog.knows(r.skill)) { this.toast(p, `Requires the ${r.skill.replace('_', ' ')} specialization.`); return; }
    if (r.era && (this.realm?.era ?? 1) < r.era) { this.toast(p, 'Your people have not reached that era.'); return; }
    let made = 0;
    for (let i = 0; i < n; i++) {
      if (!has(p.inv, r.ins)) break;
      for (const [id, k] of r.ins) remove(p.inv, id, k);
      const left = add(p.inv, r.out[0], r.out[1], { q: p.prog.craftQuality(this.rng) });
      if (left) this.spawnDrop(r.out[0], left, p.x, p.y, p.z);
      made++;
    }
    if (made) {
      p.prog.feats['made_' + r.out[0]] = (p.prog.feats['made_' + r.out[0]] ?? 0) + made;
      if (r.station) p.prog.feats.made_at_station = 1;
      p.prog.gain(r.station === 'campfire' ? 'cooking' : 'crafting', (2 + r.ins.length) * made, this, p);
      this.fx.push({ kind: 'craft', x: p.x, y: p.y, z: p.z + 1.5, t: this.t, data: r.out[0] });
      this.realm?.onCraft(this, p, r.out[0], made);
    }
  }

  nearStation(p: Player, st: string) {
    const w = this.world;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) for (let dz = -2; dz <= 3; dz++) {
      const d = w.decorAt(Math.floor(p.x) + dx, Math.floor(p.y) + dy, Math.floor(p.z) + dz);
      if (d && DECOR[d].station === st) return true;
    }
    return false;
  }

  interact(p: Player, x: number, y: number, z: number) {
    const w = this.world;
    if (!this.inReach(p, x, y, z, 0.5)) return;
    const blk = w.get(x, y, z);
    const held = p.inv[p.sel];
    // drink / refill at water
    if (BLOCKS[blk].liquid === 'water' || BLOCKS[w.get(x, y, z - 1)].liquid === 'water') {
      p.thirst = Math.min(100, p.thirst + 30); this.fx.push({ kind: 'splash', x: x + 0.5, y: y + 0.5, z, t: this.t });
      if (held?.id === 'fishing_rod') this.fish(p, x, y, z);
      return;
    }
    // hoe soil into farmland
    if (held && ITEMS.get(held.id)?.tool?.type === 'hoe' && BLOCKS[blk].fertile && !w.solid(x, y, z + 1) && !w.decorAt(x, y, z + 1)) {
      w.set(x, y, z, bid('farmland')); this.fx.push({ kind: 'dig', x, y, z, t: this.t, data: '#5c3622' }); p.prog.gain('farming', 1, this, p); this.wearTool(p); return;
    }
    const d = w.decorAt(x, y, z) || w.decorAt(x, y, z + 1);
    if (d) {
      const def = DECOR[d];
      if (def.bed && this.daylight() < 0.3) { p.spawn = [x + 0.5, y + 0.5, z + 1]; this.toast(p, 'You rest. Your spawn point is set here.'); this.realm?.requestSleep(this, p); return; }
      if (def.crop || def.harvest?.tool === 'hand') { this.hit(p, x, y, w.decorAt(x, y, z) ? z : z + 1); return; }
      if (def.tags?.includes('dungeon')) { this.realm?.enterDungeon(this, p, x, y, z); return; }
      if (def.tags?.includes('shrine')) { this.realm?.shrine(this, p, x, y, z); return; }
    }
  }

  fish(p: Player, x: number, y: number, z: number) {
    if (this.rng.chance(0.35 + p.prog.bonus('luck'))) {
      const id = this.rng.chance(0.05) ? 'amber' : this.rng.chance(0.03) ? 'treasure_map' : 'raw_fish';
      add(p.inv, id, 1); p.prog.gain('fishing', 5, this, p);
      this.fx.push({ kind: 'pickup', x: x + 0.5, y: y + 0.5, z, t: this.t, data: { item: id, n: 1, to: p.id } });
    }
  }

  toast(p: Player, text: string) { this.fx.push({ kind: 'toast', x: p.x, y: p.y, z: p.z, t: this.t, data: { to: p.id, text } }); }

  // ------------------------------------------------------------------ combat
  attack(p: Player, face: number) {
    const held = this.heldItem(p);
    const wpn = held?.weapon ?? { dmg: 3, speed: 1.2, reach: 1.3 };
    const cd = 0.55 / (wpn.speed * (1 + p.prog.bonus('attackSpeed')));
    if (this.t - p.lastAct < cd || p.stamina < 3) return;
    p.lastAct = this.t; p.swing = 0.35; p.swingKind = 'attack'; p.face = face; p.stamina -= 3;
    if (wpn.ranged) {
      const ammo = wpn.ammo ?? 'stone';
      if (!remove(p.inv, ammo, 1)) { this.toast(p, `No ${item(ammo).name} left.`); return; }
      const sp = 16;
      this.projectiles.push({ id: this.nextId++, owner: p.id, x: p.x, y: p.y, z: p.z + 1.1, vx: Math.cos(face) * sp, vy: Math.sin(face) * sp, vz: 1.2, dmg: wpn.dmg * (1 + p.prog.bonus('ranged')), life: wpn.reach / sp * 1.4, kind: ammo });
      return;
    }
    let dmg = wpn.dmg * (1 + p.prog.bonus('melee')) * (p.buffs.war_cry ? 1.3 : 1) * (p.buffs.sharpen ? 1.3 : 1);
    const crit = this.rng.chance(0.08 + p.prog.bonus('crit'));
    if (crit) dmg *= 1.8;
    const sweep = wpn.special === 'sweep';
    let hits = 0;
    for (const c of this.creatures) {
      if (c.hp <= 0 || c.tamedBy === p.id) continue;
      const dx = c.x - p.x, dy = c.y - p.y, dist = Math.hypot(dx, dy);
      if (dist > wpn.reach + c.sp.size || Math.abs(c.z - p.z) > 2) continue;
      let da = Math.atan2(dy, dx) - face; da = Math.atan2(Math.sin(da), Math.cos(da));
      if (Math.abs(da) > (sweep ? 1.4 : 0.9)) continue;
      this.damageCreature(c, dmg, p, wpn.knock ?? 1, wpn.special);
      hits++;
      if (!sweep) break;
    }
    if (this.realm) hits += this.realm.hitNpcs(this, p, face, wpn.reach, dmg);
    if (hits) { this.wearTool(p); if (wpn.special === 'lifesteal') p.hp = Math.min(p.maxHp, p.hp + dmg * 0.15); }
    this.fx.push({ kind: 'swing', x: p.x, y: p.y, z: p.z, t: this.t, data: { face, hit: hits > 0, crit } });
  }

  /** Container at a cell (created lazily for chests and crates). */
  container(x: number, y: number, z: number): Slots | null {
    const d = this.world.decorAt(x, y, z);
    if (!d || !DECOR[d].storage) return null;
    const k = this.world.cell(x, y, z);
    let c = this.containers.get(k);
    if (!c) { c = makeInv(DECOR[d].storage! * (this.players.size && [...this.players.values()].some((p) => p.prog.learned.includes('hoard')) ? 2 : 1)); this.containers.set(k, c); }
    return c;
  }
  store(p: Player, x: number, y: number, z: number, slot: number, dir: 'put' | 'take') {
    if (!this.inReach(p, x, y, z, 0.5)) return;
    const box = this.container(x, y, z); if (!box) return;
    if (dir === 'put') { const s = p.inv[slot]; if (!s) return; const left = add(box, s.id, s.n, { dur: s.dur, q: s.q }); if (left === s.n) return; if (left) s.n = left; else p.inv[slot] = null; }
    else { const s = box[slot]; if (!s) return; const left = add(p.inv, s.id, s.n, { dur: s.dur, q: s.q }); if (left) s.n = left; else box[slot] = null; }
    this.world.markDirty(x, y);
  }

  /** Specialization actives: real mechanics with cooldowns (seconds). */
  ability(p: Player, id: string, face: number) {
    const node = nodeById.get(id);
    if (!node?.active || !p.prog.learned.includes(id)) return;
    const cdKey = 'cd_' + id;
    if ((p.buffs[cdKey] ?? 0) > this.t) { this.toast(p, `${node.name.replace(' (active)', '')} recharging (${Math.ceil(p.buffs[cdKey] - this.t)}s)`); return; }
    const near = (r: number) => this.creatures.filter((c) => c.hp > 0 && Math.hypot(c.x - p.x, c.y - p.y) < r);
    let cd = 30;
    switch (id) {
      case 'war_cry': for (const c of near(9)) if (!c.tamedBy && !c.sp.boss) { c.state = 'flee'; c.goal = [c.x + (c.x - p.x) * 3, c.y + (c.y - p.y) * 3]; c.think = 3; } p.buffs.war_cry = this.t + 12; this.fx.push({ kind: 'roar', x: p.x, y: p.y, z: p.z, t: this.t }); cd = 40; break;
      case 'taunt': for (const c of near(10)) if (!c.tamedBy) { c.state = 'attack'; c.target = p.id; c.think = 4; } p.buffs.guarded = this.t + 8; cd = 25; break;
      case 'flurry': for (let i = 0; i < 3; i++) { p.lastAct = -1; p.stamina = Math.max(p.stamina, 3); this.attack(p, face); } cd = 12; break;
      case 'whistle': for (const c of this.creatures) if (c.tamedBy === p.id && c.hp > 0) { c.x = p.x + (this.rng.next() - 0.5) * 2; c.y = p.y + (this.rng.next() - 0.5) * 2; c.z = p.z; c.order = 'follow'; } cd = 20; break;
      case 'volley': for (const da of [-0.2, 0, 0.2]) { p.lastAct = -1; p.stamina = Math.max(p.stamina, 3); this.attack(p, face + da); } cd = 15; break;
      case 'camouflage': p.buffs.camo = this.t + 20; cd = 45; break;
      case 'bloom': { const w = this.world; for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) for (let dz = -1; dz <= 2; dz++) { const x = Math.floor(p.x) + dx, y = Math.floor(p.y) + dy, z = Math.floor(p.z) + dz; const d = w.decorAt(x, y, z); if (d && DECOR[d].crop && DECOR[d].growth) { w.setDecor(x, y, z, did(DECOR[d].growth!.next)); this.fx.push({ kind: 'leaf', x, y, z, t: this.t }); } } cd = 120; break; }
      case 'feast': for (const o of this.players.values()) if (Math.hypot(o.x - p.x, o.y - p.y) < 8) { o.buffs.well_fed = this.t + 300; o.hp = Math.min(o.maxHp, o.hp + 20); o.hunger = Math.min(100, o.hunger + 30); } cd = 180; break;
      case 'breach': p.buffs.breach = this.t + 10; cd = 30; break;
      case 'gadget': for (const c of near(4)) { c.stun = 2.5; this.fx.push({ kind: 'block', x: c.x, y: c.y, z: c.z + 1, t: this.t }); } cd = 25; break;
      case 'sharpen': p.buffs.sharpen = this.t + 60; cd = 90; break;
      case 'mend': case 'remedy': case 'revive': for (const o of this.players.values()) if (Math.hypot(o.x - p.x, o.y - p.y) < 5 && o.hp > 0) o.hp = Math.min(o.maxHp, o.hp + (id === 'revive' ? 60 : 30)); for (const c of this.creatures) if (c.tamedBy && Math.hypot(c.x - p.x, c.y - p.y) < 5) { c.bleed = 0; c.hp = Math.min(c.maxHp, c.hp + 30); } cd = id === 'revive' ? 90 : 30; break;
      case 'firepot': for (const c of near(5)) { let da = Math.atan2(c.y - p.y, c.x - p.x) - face; da = Math.atan2(Math.sin(da), Math.cos(da)); if (Math.abs(da) < 0.8 && !c.tamedBy) this.damageCreature(c, 25, p, 1, 'bleed'); } this.fx.push({ kind: 'break', x: p.x + Math.cos(face) * 2, y: p.y + Math.sin(face) * 2, z: p.z, t: this.t, data: '#ff7a20' }); cd = 20; break;
      case 'shelter': p.buffs.shelter = this.t + 180; p.warmth = 100; cd = 120; break;
      case 'dowsing': { const w = this.world; const found: Record<string, number> = {}; for (let dz = -8; dz <= 2; dz++) for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) { const b = BLOCKS[w.get(Math.floor(p.x) + dx, Math.floor(p.y) + dy, Math.floor(p.z) + dz)]; if (b.name.startsWith('ore_')) found[b.label] = (found[b.label] ?? 0) + 1; } this.toast(p, Object.keys(found).length ? 'You sense: ' + Object.entries(found).map(([k, v]) => `${k} ×${v}`).join(', ') : 'No ore nearby.'); cd = 20; break; }
      case 'formation': if (this.realm) this.realm.civs[p.civ].morale = Math.min(100, this.realm.civs[p.civ].morale + 8); cd = 120; break;
      case 'treaty': if (this.realm && !this.realm.war?.active) { const civ = this.realm.civs[p.civ]; const foe = this.realm.civs.filter((c) => c.id !== p.civ && c.alive).sort((a, b) => a.relations[p.civ] - b.relations[p.civ])[0]; if (foe) { foe.relations[p.civ] += 25; civ.relations[foe.id] += 25; this.log('diplomacy', `${p.name} sealed a pact with the ${foe.name}.`, { who: p.name, important: true }); } } cd = 600; break;
      case 'tax': if (this.realm) { const civ = this.realm.civs[p.civ]; for (const k of Object.keys(civ.stock)) { const t = civ.stock[k] * 0.1; civ.stock[k] -= t; civ.research += t * 0.5; } } cd = 300; break;
      case 'attune': p.buffs.swift = this.t + 120; cd = 300; break;
      case 'blueprint': {
        const w = this.world;
        const ax = Math.floor(p.x + Math.cos(face) * 4), ay = Math.floor(p.y + Math.sin(face) * 4), az = Math.floor(p.z + 0.01); // relative to your feet
        if (!p.blueprint) {
          const bp: { dx: number; dy: number; dz: number; b: string }[] = [];
          for (let dz = 0; dz < 4; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
            const b = BLOCKS[w.get(ax + dx, ay + dy, az + dz)];
            if (b.solid && ITEMS.get(b.name)?.places?.block) bp.push({ dx, dy, dz, b: b.name });
          }
          if (!bp.length) { this.toast(p, 'Nothing buildable to copy in front of you.'); return; }
          p.blueprint = bp; this.toast(p, `Blueprint drawn: ${bp.length} blocks. Use again to build it.`); cd = 3;
        } else {
          let placed = 0, missing = 0;
          for (const e of p.blueprint) {
            const x = ax + e.dx, y = ay + e.dy, z = az + e.dz;
            if (w.get(x, y, z) !== AIR && !BLOCKS[w.get(x, y, z)].liquid) continue;
            if (!remove(p.inv, e.b, 1)) { missing++; continue; }
            w.set(x, y, z, bid(e.b)); placed++;
          }
          p.prog.gain('building', placed * 0.5, this, p);
          this.toast(p, `Built ${placed} blocks${missing ? `, ${missing} missing materials` : ''}.`);
          if (!missing) p.blueprint = undefined;
          cd = 20;
        }
        break;
      }
      default: return;
    }
    p.buffs[cdKey] = this.t + cd;
    p.swing = 0.3; p.swingKind = 'attack';
    this.fx.push({ kind: 'secret', x: p.x, y: p.y, z: p.z + 2, t: this.t, data: { to: p.id, text: node.name.replace(' (active)', '') + '!' } });
  }

  damageCreature(c: Creature, dmg: number, by: Player | null, knock = 1, special?: string) {
    const real = Math.max(1, dmg - (c.sp.armor ?? 0) * (special === 'stagger' ? 0.3 : 1));
    c.hp -= real; c.hurt = 0.25; c.lastHurtBy = by?.id ?? null;
    if (by) { const a = Math.atan2(c.y - by.y, c.x - by.x); c.kx = Math.cos(a) * 3 * knock / Math.max(0.5, c.sp.size * 2); c.ky = Math.sin(a) * 3 * knock / Math.max(0.5, c.sp.size * 2); }
    if (special === 'bleed') c.bleed = 4;
    if (special === 'stagger') c.stun = 0.8;
    this.fx.push({ kind: 'dmg', x: c.x, y: c.y, z: c.z + c.sp.size * 2 + 0.6, t: this.t, data: Math.round(real) });
    if (c.hp <= 0) this.killCreature(c, by);
  }

  killCreature(c: Creature, by: Player | null) {
    c.hp = 0; c.dead = this.t;
    if (by) {
      this.giveDrops(by, c.sp.drops, c.x, c.y, c.z);
      by.prog.gain('hunting', c.sp.xp, this, by);
      this.realm?.onCreatureKilled(this, by, c);
      if (c.sp.boss) { by.prog.feat('boss_' + c.sp.id, this, by); this.log('history', `${by.name} slew ${c.sp.name}!`, { important: true, who: by.name, x: c.x, y: c.y }); this.realm?.onBossKill(this, by, c); }
    }
    if (c.tamedBy) this.log('loss', `${c.name ?? c.sp.name} has died.`);
  }

  damagePlayer(p: Player, dmg: number, cause: string, from?: { x: number; y: number }) {
    if (p.hp <= 0 || p.dodge > 0 || p.buffs.spawnShield) return;
    let d = dmg;
    if (cause === 'attack') {
      d = Math.max(1, dmg - this.defense(p) * 0.6);
      if (p.block && from) { const a = Math.atan2(from.y - p.y, from.x - p.x); let da = a - p.face; da = Math.atan2(Math.sin(da), Math.cos(da)); if (Math.abs(da) < 1.2) { d *= this.hasSpecial(p, 'parry') ? 0.1 : 0.35; p.stamina -= 8; this.fx.push({ kind: 'block', x: p.x, y: p.y, z: p.z + 1, t: this.t }); } }
    }
    p.hp -= d; p.hurt = 0.3;
    this.fx.push({ kind: 'pdmg', x: p.x, y: p.y, z: p.z + 2, t: this.t, data: { n: Math.round(d), to: p.id } });
    if (p.hp <= 0) this.playerDied(p, cause);
  }

  playerDied(p: Player, cause: string) {
    p.hp = 0; p.deaths++;
    // drop a third of the backpack (not the hotbar) where you fell
    for (let i = HOTBAR; i < p.inv.length; i++) { const s = p.inv[i]; if (s && this.rng.chance(0.33)) { this.spawnDrop(s.id, s.n, p.x, p.y, p.z); p.inv[i] = null; } }
    this.log('death', `${p.name} died (${cause}).`, { who: p.name });
    p.mount = null;
    setRespawn(this, p);
  }

  // ------------------------------------------------------------------ taming
  tameAttempt(p: Player, target: number) {
    const c = this.creatures.find((k) => k.id === target);
    if (!c || c.hp <= 0 || Math.hypot(c.x - p.x, c.y - p.y) > 3) return;
    if (c.tamedBy) { if (c.tamedBy === p.id) this.toast(p, `${c.name} nuzzles you.`); return; }
    const sp = c.sp;
    if (sp.tame === 'none') { this.toast(p, `${sp.name} cannot be tamed.`); return; }
    if (sp.tame === 'egg' && c.age >= sp.adultDays) { this.toast(p, `Adult ${sp.name}s never submit. Find an egg.`); return; }
    if (sp.tame === 'rescue' && !c.trapped) { this.toast(p, `It does not trust you. Perhaps if you helped it...`); return; }
    const s = p.inv[p.sel];
    if (!s || !sp.foods.includes(s.id)) { this.toast(p, `It ignores you. (${sp.name} eats: ${sp.foods.map((f) => item(f).name).join(', ')})`); return; }
    if (c.fedToday >= 3 && sp.tame === 'trust') { this.toast(p, 'It has eaten enough today. Come back tomorrow.'); return; }
    remove(p.inv, s.id, 1);
    c.fedToday++; c.hunger = Math.min(100, c.hunger + 25);
    const gain = (s.id === 'kibble' ? 2 : 1) * (1 + p.prog.bonus('tame')) * (this.hasSpecial(p, 'tame_luck') ? 1.5 : 1);
    c.trust += gain; c.trustBy = p.id;
    this.fx.push({ kind: 'heart', x: c.x, y: c.y, z: c.z + sp.size * 2 + 1, t: this.t });
    if (c.trust >= sp.tameEffort) this.completeTame(p, c);
    else this.toast(p, `${sp.name} trust ${Math.floor(c.trust)}/${sp.tameEffort}`);
  }

  completeTame(p: Player, c: Creature) {
    c.tamedBy = p.id; c.civ = p.civ; c.order = 'follow'; c.temperOverride = 'passive';
    c.name = c.name ?? nameFor(this.rng, c.sp.id);
    p.prog.gain('taming', c.sp.xp * 2, this, p);
    p.prog.feat('tame_' + c.sp.id, this, p);
    this.fx.push({ kind: 'tamed', x: c.x, y: c.y, z: c.z + 2, t: this.t });
    this.log('tame', `${p.name} tamed a ${c.sp.name} named ${c.name}!`, { who: p.name, important: c.sp.rarity < 1 });
  }

  hatchEgg(p: Player, slot: number) {
    const s = p.inv[slot]!; const spid = s.id.replace('egg_', '');
    const map: Record<string, string> = { trike: 'trike', stego: 'stego', raptor: 'raptor', ptero: 'ptero' };
    const sid = map[spid] ?? spid;
    if (!this.nearStation(p, 'campfire')) { this.toast(p, 'Eggs need the warmth of a campfire to hatch.'); return; }
    s.n--; if (s.n <= 0) p.inv[slot] = null;
    const c = spawnAround(this, sid, p.x + 1, p.y, p.z, true);
    if (c) { c.age = 0; c.genes.trait = (s.q ?? 0) > 1 ? 'heirloom' : c.genes.trait; this.completeTame(p, c); this.log('tame', `${p.name} hatched a baby ${c.sp.name}!`, { who: p.name, important: true }); }
  }

  mountReq(p: Player, target: number | null) {
    if (target === null) { if (p.mount !== null) { const c = this.creatures.find((k) => k.id === p.mount); if (c) c.rider = null; p.mount = null; } return; }
    const c = this.creatures.find((k) => k.id === target);
    if (!c || c.tamedBy !== p.id || !c.sp.jobs.includes('mount')) return;
    if (c.age < c.sp.adultDays) { this.toast(p, `${c.name} is too young to ride.`); return; }
    const saddle = c.sp.size > 0.6 ? 'saddle_heavy' : 'saddle_raptor';
    if (!c.saddled) { if (!remove(p.inv, saddle, 1)) { this.toast(p, `Needs a ${item(saddle).name}.`); return; } c.saddled = true; }
    p.mount = c.id; c.rider = p.id; c.order = 'stay';
  }

  command(p: Player, target: number, cmd: string) {
    const c = this.creatures.find((k) => k.id === target);
    if (!c || c.tamedBy !== p.id) return;
    if (cmd === 'release') { c.tamedBy = null; c.civ = -1; c.order = 'wild'; c.temperOverride = null; return; }
    c.order = cmd as Creature['order']; c.home = [c.x, c.y, c.z];
  }

  // ------------------------------------------------------------------ main step
  step(dt: number) {
    this.t += dt; this.tick++;
    const w = this.world;
    for (const p of this.players.values()) {
      if (!p.online) continue;
      if (p.hp <= 0) { p.respawnAt = p.respawnAt ?? this.t + 4; if (this.t >= p.respawnAt) respawn(this, p); continue; }
      this.movePlayer(p, dt);
      p.swing = Math.max(0, p.swing - dt); p.hurt = Math.max(0, p.hurt - dt);
      // needs
      const metab = (p.running ? 1.8 : 1) * (1 - p.prog.bonus('metabolism'));
      p.hunger = Math.max(0, p.hunger - dt * 0.055 * metab * (600 / this.cfg.dayLengthSec) ** 0.5);
      p.thirst = Math.max(0, p.thirst - dt * 0.08 * metab * (w.biomeAt(Math.floor(p.x), Math.floor(p.y)) === 'desert' ? 1.8 : 1) * (600 / this.cfg.dayLengthSec) ** 0.5);
      if (!p.running) p.stamina = Math.min(100, p.stamina + dt * (p.hunger > 20 ? 14 : 5));
      const cold = this.coldness(p);
      p.warmth = Math.max(0, Math.min(100, p.warmth + dt * (cold > 0 ? -cold * 0.8 : 3)));
      if (p.hunger <= 0 || p.thirst <= 0) this.damagePlayer(p, dt * 0.8, p.hunger <= 0 ? 'starvation' : 'thirst');
      if (p.warmth <= 0) this.damagePlayer(p, dt * 0.6, 'cold');
      if (p.hunger > 60 && p.thirst > 40 && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + dt * (0.6 + p.prog.bonus('regen')));
      // pick up drops
      for (const d of this.drops) {
        if (d.n <= 0) continue;
        const dist = Math.hypot(d.x - p.x, d.y - p.y);
        if (dist < 1.6 && Math.abs(d.z - p.z) < 2 && this.t - d.t > 0.6) {
          const left = add(p.inv, d.item, d.n);
          if (left < d.n) this.fx.push({ kind: 'pickup', x: d.x, y: d.y, z: d.z, t: this.t, data: { item: d.item, n: d.n - left, to: p.id } });
          d.n = left;
        }
      }
      for (const k of Object.keys(p.buffs)) if (p.buffs[k] < this.t) delete p.buffs[k];
      if (p.buffs.shelter) p.warmth = Math.max(p.warmth, 90);
      p.prog.tick(dt);
    }
    this.drops = this.drops.filter((d) => d.n > 0 && this.t - d.t < 600);
    this.stepProjectiles(dt);
    stepCreatures(this, dt);
    if (this.tick % 20 === 0) this.stepWorld();
    this.stepWeather();
    this.realm?.step(this, dt);
    if (this.fx.length > 300) this.fx.splice(0, this.fx.length - 300);
  }

  coldness(p: Player) {
    const b = this.world.biomeAt(Math.floor(p.x), Math.floor(p.y));
    let c = b === 'snow' ? 2.2 : b === 'mountain' ? 0.6 : 0;
    if (this.calendar().season === 3) c += 0.8;
    if (this.daylight() < 0.2) c += 0.5;
    if (p.swimming) c += 0.8;
    if (this.weather.kind === 'rain' || this.weather.kind === 'storm') c += 0.4;
    c -= (p.equip.body ? 1 : 0) + (p.equip.head ? 0.3 : 0) + p.prog.bonus('coldResist');
    if (c > 0 && this.nearLight(p)) c = -1;
    return c;
  }
  nearLight(p: Player) {
    const w = this.world;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) for (let dz = -1; dz <= 1; dz++) {
      const d = w.decorAt(Math.floor(p.x) + dx, Math.floor(p.y) + dy, Math.floor(p.z) + dz);
      if (d && (DECOR[d].light ?? 0) >= 10) return true;
    }
    return false;
  }

  stepProjectiles(dt: number) {
    for (const pr of this.projectiles) {
      pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.z += pr.vz * dt; pr.vz -= 6 * dt; pr.life -= dt;
      if (this.world.solid(Math.floor(pr.x), Math.floor(pr.y), Math.floor(pr.z))) pr.life = 0;
      for (const c of this.creatures) {
        if (c.hp <= 0 || pr.life <= 0) continue;
        if (Math.hypot(c.x - pr.x, c.y - pr.y) < c.sp.size + 0.3 && pr.z > c.z - 0.2 && pr.z < c.z + c.sp.size * 3 + 0.8) {
          const owner = this.players.get(pr.owner) ?? null;
          if (c.tamedBy && c.tamedBy === pr.owner) continue;
          this.damageCreature(c, pr.dmg, owner, 0.5);
          if (owner) owner.prog.gain('archery', 2, this, owner);
          pr.life = 0;
        }
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.life > 0);
  }

  /** Slow world processes: plant growth, regrowth, crop watering, creature population. */
  stepWorld() {
    const w = this.world, day = this.day;
    const season = this.calendar().season;
    for (const [cell, planted] of this.growth) {
      const z = cell % w.H, colI = (cell - z) / w.H, x = colI % w.W, y = Math.floor(colI / w.W);
      const d = w.decorAt(x, y, z);
      const def = DECOR[d];
      if (!def?.growth) { this.growth.delete(cell); continue; }
      let need = def.growth.days;
      if (def.crop) {
        const wet = w.moisture[colI] > 120 || this.weather.rain > 0 || this.nearWater(x, y, z - 1);
        if (!wet) need *= 2.5;
        if (season === 3) need *= 3;
        const owner = [...this.players.values()].find((p) => Math.hypot(p.x - x, p.y - y) < 40);
        if (owner) need /= 1 + owner.prog.bonus('farm');
      }
      if (day - planted >= need) {
        const nx = did(def.growth.next);
        w.setDecor(x, y, z, nx, this.rng.int(DECOR[nx].variants));
        if (DECOR[nx].growth) this.growth.set(cell, day); else this.growth.delete(cell);
      }
    }
    if (this.tick % 200 === 0) for (const p of this.players.values()) if (p.online) spawnAround(this, null, p.x, p.y, p.z, false);
  }
  nearWater(x: number, y: number, z: number) {
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (BLOCKS[this.world.get(x + dx, y + dy, z)].liquid === 'water') return true;
    return false;
  }

  stepWeather() {
    const W = this.weather;
    if (this.t >= W.until) {
      const season = this.calendar().season;
      const r = this.rng.next();
      W.kind = r < (season === 1 ? 0.15 : 0.3) ? 'rain' : r < 0.38 ? 'storm' : r < 0.48 ? 'fog' : 'clear';
      if (season === 3 && W.kind === 'rain') W.kind = 'snow';
      W.until = this.t + this.cfg.dayLengthSec * (0.15 + this.rng.next() * 0.4);
      if (W.kind !== 'clear') this.log('weather', W.kind === 'storm' ? 'A storm is rolling in.' : W.kind === 'rain' ? 'Rain begins to fall.' : W.kind === 'snow' ? 'Snow drifts down.' : 'A thick fog settles.');
    }
    const ease = (v: number, target: number) => v + (target - v) * 0.01;
    W.rain = ease(W.rain, W.kind === 'rain' ? 0.6 : W.kind === 'storm' ? 1 : 0);
    W.storm = ease(W.storm, W.kind === 'storm' ? 1 : 0);
    W.fog = ease(W.fog, W.kind === 'fog' ? 0.8 : 0);
    W.snow = ease(W.snow, W.kind === 'snow' ? 1 : 0);
  }

  blockName(x: number, y: number, z: number) { return BLOCKS[this.world.get(x, y, z)].label; }
  countItem(p: Player, id: string) { return count(p.inv, id); }
}

const LADDER = did('ladder');
function setRespawn(g: Game, p: Player) { p.respawnAt = g.t + 5; }
function respawn(g: Game, p: Player) {
  const [x, y, z] = p.spawn;
  p.x = x; p.y = y; p.z = Math.max(z, g.world.groundAt(Math.floor(x), Math.floor(y)) + 1);
  p.hp = p.maxHp * 0.6; p.buffs.spawnShield = g.t + 6; p.hunger = Math.max(p.hunger, 50); p.thirst = Math.max(p.thirst, 50); p.warmth = 80; p.stamina = 100; p.respawnAt = undefined;
}

const NAMES = ['Ash', 'Bramble', 'Cinder', 'Dusk', 'Ember', 'Flint', 'Gale', 'Hollow', 'Iris', 'Juniper', 'Kestrel', 'Loam', 'Moss', 'Nettle', 'Onyx', 'Pebble', 'Quill', 'Rook', 'Sage', 'Thistle', 'Umber', 'Vesper', 'Wren', 'Yarrow', 'Zephyr'];
export function nameFor(rng: Rng, _sp: string) { return rng.pick(NAMES); }
export const blockOf = (n: string) => blockByName.get(n);
