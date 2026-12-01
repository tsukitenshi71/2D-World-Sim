// Creature AI: utility scoring picks a goal every ~0.5 s (staggered), a small FSM executes it.
// Same rules for wild, tamed and civilisation-owned animals. Distant creatures use a cheap LOD update.
import type { Game, Player } from './game.ts';
import { SPECIES, speciesById, DEFAULT_PRIORITIES, type Species, type Temper } from './species.ts';
import { DECOR, BLOCKS } from './content.ts';
import type { Biome } from './world.ts';

export type CState = 'idle' | 'wander' | 'graze' | 'drink' | 'flee' | 'hunt' | 'attack' | 'sleep' | 'follow' | 'stay' | 'herd' | 'return' | 'breed' | 'work';
export interface Genes { size: number; speed: number; vigor: number; hue: number; trait: string | null; gen: number; lineage: string }
export interface Creature {
  id: number; sp: Species; x: number; y: number; z: number; vx: number; vy: number; kx: number; ky: number; face: number; onGround: boolean;
  hp: number; maxHp: number; hurt: number; state: CState; goal: [number, number] | null; target: number | string | null; think: number;
  hunger: number; thirst: number; energy: number; age: number; sex: 0 | 1; genes: Genes; herd: number; leader: boolean;
  tamedBy: string | null; civ: number; order: 'wild' | 'follow' | 'stay' | 'guard' | 'work'; home: [number, number, number]; rider: string | null; saddled: boolean;
  trust: number; trustBy: string | null; fedToday: number; fedDay: number; trapped: boolean; bleed: number; stun: number; name: string | null;
  dead: number; lastHurtBy: string | null; temperOverride: Temper | null; atk: number; atkHit: boolean; anim: 'idle' | 'walk' | 'attack'; animT: number;
  breedCd: number; born: number; phase?: number; lair?: [number, number, number];
}

const TRAITS = ['swift', 'hardy', 'gentle', 'fierce', 'keen', 'giant', 'albino'];

export function spawnCreature(g: Game, sp: Species, x: number, y: number, z: number, adult = true, genes?: Partial<Genes>): Creature {
  const r = g.rng;
  const gn: Genes = { size: 0.92 + r.next() * 0.16, speed: 0.92 + r.next() * 0.16, vigor: 0.9 + r.next() * 0.2, hue: (r.next() - 0.5) * 0.2, trait: r.chance(0.04) ? r.pick(TRAITS) : null, gen: 0, lineage: sp.id + '-' + g.nextId, ...genes };
  const hp = sp.hp * gn.vigor * (gn.trait === 'hardy' ? 1.3 : 1);
  const c: Creature = {
    id: g.nextId++, sp, x, y, z, vx: 0, vy: 0, kx: 0, ky: 0, face: r.next() * Math.PI * 2, onGround: true, hp, maxHp: hp, hurt: 0, state: 'idle', goal: null, target: null, think: r.next(),
    hunger: 60 + r.next() * 40, thirst: 60 + r.next() * 40, energy: 100, age: adult ? sp.adultDays + r.next() * sp.adultDays * 3 : 0, sex: r.chance(0.5) ? 1 : 0, genes: gn, herd: 0, leader: false,
    tamedBy: null, civ: -1, order: 'wild', home: [x, y, z], rider: null, saddled: false, trust: 0, trustBy: null, fedToday: 0, fedDay: 0, trapped: false, bleed: 0, stun: 0, name: null,
    dead: 0, lastHurtBy: null, temperOverride: null, atk: 0, atkHit: false, anim: 'idle', animT: 0, breedCd: 0, born: g.day,
  };
  g.creatures.push(c);
  return c;
}

/** Spawn a group of a species (or a habitat-weighted random one) somewhere 16..34 tiles away from (x,y). */
export function spawnAround(g: Game, sid: string | null, x: number, y: number, z: number, here: boolean, group = false): Creature | null {
  const w = g.world;
  const alive = g.creatures.filter((c) => c.hp > 0 && !c.tamedBy).length;
  if (!here && alive >= g.cfg.maxCreatures) return null;
  for (let tries = 0; tries < 12; tries++) {
    const a = g.rng.next() * Math.PI * 2, d = here ? 0 : 16 + g.rng.next() * 18;
    const cx = Math.floor(x + Math.cos(a) * d), cy = Math.floor(y + Math.sin(a) * d);
    if (!w.inside(cx, cy)) continue;
    const gz = w.groundAt(cx, cy);
    const wet = w.liquid(cx, cy, gz + 1) === 'water' && w.liquid(cx, cy, gz + 2) === 'water';
    if (gz < 0) continue;
    const biome = w.biomeAt(cx, cy);
    let sp: Species | undefined;
    if (sid) sp = speciesById.get(sid);
    else {
      const night = g.daylight() < 0.25;
      const opts = SPECIES.filter((s) => s.rarity > 0 && s.habitat.includes(biome as Biome) && (!s.night || night) && (!!s.aquatic === wet));
      const tot = opts.reduce((t, s) => t + s.rarity, 0);
      let r = g.rng.next() * tot;
      for (const s of opts) { r -= s.rarity; if (r <= 0) { sp = s; break; } }
      // ecosystem balance: fewer predators when prey is scarce
      if (sp && sp.diet === 'carnivore') {
        const prey = g.creatures.filter((c) => c.hp > 0 && c.sp.diet === 'herbivore' && Math.hypot(c.x - cx, c.y - cy) < 50).length;
        if (prey < 3 && g.rng.chance(0.7)) continue;
      }
    }
    if (!sp) return null;
    if (sid && !!sp.aquatic !== wet) continue;
    if (!sid && sp.temper === 'aggressive' && Math.hypot(cx - g.world.meta.spawn[0], cy - g.world.meta.spawn[1]) < 28) continue; // camp safety
    const n = here && !group ? 1 : sp.groupSize[0] + g.rng.int(sp.groupSize[1] - sp.groupSize[0] + 1);
    const herd = g.nextId;
    let first: Creature | null = null;
    for (let i = 0; i < n; i++) {
      const ox = cx + 0.5 + (i % 3) * 0.9 - 0.9, oy = cy + 0.5 + Math.floor(i / 3) * 0.9;
      if (!w.inside(Math.floor(ox), Math.floor(oy))) continue;
      const oz = w.groundAt(Math.floor(ox), Math.floor(oy)) + 1 + (sp.flying ? 3.5 : 0);
      const c = spawnCreature(g, sp, ox, oy, oz, here && !group ? false : g.rng.chance(0.85));
      c.herd = herd; c.leader = i === 0;
      first = first ?? c;
    }
    return first;
  }
  return null;
}

/** Seed the ecosystem around a point (world creation / after a reset). */
export function populate(g: Game, x: number, y: number, groups = 18) {
  for (let i = 0; i < groups; i++) {
    const a = g.rng.next() * Math.PI * 2, d = 9 + g.rng.next() * 45;
    spawnAround(g, null, x + Math.cos(a) * d, y + Math.sin(a) * d, 0, true, true);
  }
}

export function spawnBosses(g: Game) {
  for (const poi of g.world.meta.pois) if (poi.kind === 'volcano' && !g.creatures.some((c) => c.sp.boss && c.hp > 0)) {
    const sp = speciesById.get('rex')!;
    // lair: just outside the crater rim
    const x = poi.x + 7, y = poi.y + 5;
    const c = spawnCreature(g, sp, x + 0.5, y + 0.5, g.world.groundAt(x, y) + 1, true);
    c.lair = [c.x, c.y, c.z]; c.name = 'The Ash Tyrant'; c.phase = 1;
  }
}

const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

export function stepCreatures(g: Game, dt: number) {
  const players = [...g.players.values()].filter((p) => p.online && p.hp > 0);
  const day = Math.floor(g.day);
  for (const c of g.creatures) {
    if (c.hp <= 0) continue;
    let near = 1e9;
    for (const p of players) near = Math.min(near, dist2(p, c));
    const lod = near < 48 * 48 || c.tamedBy || c.sp.boss ? 0 : near < 96 * 96 ? 1 : 2;
    if (lod === 2 && (g.tick + c.id) % 20 !== 0) continue;
    if (lod === 1 && (g.tick + c.id) % 4 !== 0) continue;
    const cdt = dt * (lod === 2 ? 20 : lod === 1 ? 4 : 1);
    if (c.fedDay !== day) { c.fedDay = day; c.fedToday = 0; }
    c.age += cdt / g.cfg.dayLengthSec;
    c.hunger = Math.max(0, c.hunger - cdt * 0.05 * (c.sp.size + 0.5));
    c.thirst = Math.max(0, c.thirst - cdt * 0.06);
    c.hurt = Math.max(0, c.hurt - cdt); c.stun = Math.max(0, c.stun - cdt); c.breedCd = Math.max(0, c.breedCd - cdt);
    if (c.bleed > 0) { c.bleed -= cdt; c.hp -= cdt * 3; if (c.hp <= 0) { g.killCreature(c, g.players.get(c.lastHurtBy ?? '') ?? null); continue; } }
    if (c.hunger <= 0 || c.thirst <= 0) c.hp -= cdt * 0.4;
    if (c.age > c.sp.lifespanDays && !c.tamedBy) { c.hp = 0; c.dead = g.t; continue; }
    if (c.hp <= 0) { c.dead = g.t; continue; }
    c.think -= cdt;
    if (c.think <= 0 && !c.rider) { c.think = 0.5 + g.rng.next() * 0.3; decide(g, c, players); }
    act(g, c, players, cdt);
    if (c.sp.boss) bossLogic(g, c, players, cdt);
  }
  // remove the long-dead (corpses linger briefly for the death animation)
  if (g.tick % 40 === 0) g.creatures = g.creatures.filter((c) => c.hp > 0 || g.t - c.dead < 3);
}

function temper(c: Creature): Temper { return c.temperOverride ?? (c.genes.trait === 'gentle' ? 'passive' : c.genes.trait === 'fierce' && c.sp.temper === 'defensive' ? 'territorial' : c.sp.temper); }

function decide(g: Game, c: Creature, players: Player[]) {
  const sense = c.sp.sense * (c.genes.trait === 'keen' ? 1.4 : 1) * (g.daylight() < 0.2 ? 0.7 : 1);
  const sense2 = sense * sense;
  const tm = temper(c);
  const steps: Record<string, () => boolean> = {
    // tamed creatures obey orders and defend their owner
    orders: () => {
      if (!c.tamedBy) return false;
      const owner = g.players.get(c.tamedBy);
      const threat = g.creatures.find((o) => o.hp > 0 && !o.tamedBy && o !== c && (o.state === 'attack' || o.state === 'hunt') && dist2(o, c) < sense2);
      if (threat && (c.order === 'guard' || c.order === 'follow') && c.sp.dmg >= 6) { c.state = 'attack'; c.target = threat.id; return true; }
      if (c.hunger < 30 && forage(g, c)) return true;
      if (c.order === 'stay') { c.state = 'stay'; return true; }
      if (c.order === 'guard' || c.order === 'work') { c.state = dist2(c, { x: c.home[0], y: c.home[1] }) > 36 ? 'return' : 'wander'; c.goal = [c.home[0] + (g.rng.next() - 0.5) * 8, c.home[1] + (g.rng.next() - 0.5) * 8]; return true; }
      if (owner) { c.state = dist2(c, owner) > 6 ? 'follow' : 'idle'; c.target = owner.id; return true; }
      return false;
    },
    threat: () => {
      if (c.tamedBy) return false;
      let threat: Player | null = null, threatD = 1e9;
      // a player holding out this creature's food (and not running) is interesting, not threatening
      for (const p of players) {
        const held = p.inv[p.sel]?.id;
        if (held && c.sp.foods.includes(held) && !p.running && tm !== 'aggressive' && !(c.hurt > 0)) {
          const d = dist2(p, c);
          if (d < sense2) { c.state = d > 4 ? 'follow' : 'idle'; c.target = p.id; c.face = Math.atan2(p.y - c.y, p.x - c.x); return true; }
        }
        if (c.trustBy === p.id && c.trust > 0 && !(c.hurt > 0)) continue;
        if (p.buffs.camo && !p.moving) continue;
        const d = dist2(p, c); if (d < sense2 && d < threatD) { threat = p; threatD = d; }
      }
      const predator = g.creatures.find((o) => o.hp > 0 && o !== c && o.sp.prey?.includes(c.sp.id) && dist2(o, c) < sense2);
      const hurtRecently = c.hurt > 0 || (c.lastHurtBy && g.t - c.animT < 8);
      if (predator && (tm === 'skittish' || tm === 'passive' || c.age < c.sp.adultDays)) { fleeFrom(c, predator); return true; }
      if (!threat) return false;
      if (tm === 'aggressive' || (tm === 'territorial' && threatD < sense2 * 0.35) || ((tm === 'defensive' || tm === 'territorial') && (hurtRecently || herdUnderAttack(g, c)))) {
        if (c.hp < c.maxHp * 0.2 && !c.sp.boss) { fleeFrom(c, threat); return true; }
        c.state = 'attack'; c.target = threat.id; return true;
      }
      if (tm === 'skittish' && threatD < sense2 * 0.6) { fleeFrom(c, threat); return true; }
      if (hurtRecently) { fleeFrom(c, threat); return true; }
      return false;
    },
    hunt: () => {
      if (!c.sp.prey || c.hunger >= 70 || c.tamedBy) return false;
      let best: Creature | null = null, bd = sense2 * 2;
      for (const o of g.creatures) if (o.hp > 0 && c.sp.prey.includes(o.sp.id) && !o.tamedBy) { const d = dist2(o, c); if (d < bd) { bd = d; best = o; } }
      if (best) { c.state = 'attack'; c.target = best.id; return true; }
      return false;
    },
    thirst: () => c.thirst < 40 && seekWater(g, c),
    hunger: () => c.hunger < 55 && forage(g, c),
    sleep: () => { if (g.daylight() < 0.15 && !c.sp.night && c.energy < 100) { c.state = 'sleep'; return true; } return false; },
    breed: () => {
      if (!(c.age > c.sp.adultDays && c.hunger > 60 && c.breedCd <= 0 && c.sp.litter[1] > 0)) return false;
      const mate = g.creatures.find((o) => o !== c && o.hp > 0 && o.sp === c.sp && o.sex !== c.sex && o.age > o.sp.adultDays && o.breedCd <= 0 && dist2(o, c) < 25);
      const localPop = g.creatures.filter((o) => o.hp > 0 && o.sp === c.sp && dist2(o, c) < 900).length;
      if (mate && localPop < c.sp.groupSize[1] * 2 && g.rng.chance(0.05)) { breed(g, c, mate); return true; }
      return false;
    },
    herd: () => {
      if (!isSocial(c) || c.leader) return false;
      const leader = g.creatures.find((o) => o.herd === c.herd && o.leader && o.hp > 0);
      if (!leader) { c.leader = true; return false; }
      if (dist2(leader, c) > 25) { c.state = 'herd'; c.goal = [leader.x + (g.rng.next() - 0.5) * 3, leader.y + (g.rng.next() - 0.5) * 3]; return true; }
      return false;
    },
    wander: () => {
      if (g.rng.chance(0.4)) { c.state = 'idle'; c.goal = null; return true; }
      c.state = 'wander';
      c.goal = [c.x + (g.rng.next() - 0.5) * 12, c.y + (g.rng.next() - 0.5) * 12];
      if (c.lair && dist2(c, { x: c.lair[0], y: c.lair[1] }) > 15 * 15) c.goal = [c.lair[0], c.lair[1]];
      return true;
    },
  };
  for (const step of c.sp.priorities ?? DEFAULT_PRIORITIES) if (steps[step]?.()) return;
}

function herdUnderAttack(g: Game, c: Creature) {
  return g.creatures.some((o) => o.herd === c.herd && o !== c && o.hurt > 0 && dist2(o, c) < 100);
}
function fleeFrom(c: Creature, from: { x: number; y: number }) {
  c.state = 'flee';
  const a = Math.atan2(c.y - from.y, c.x - from.x);
  c.goal = [c.x + Math.cos(a) * 10, c.y + Math.sin(a) * 10];
}
function forage(g: Game, c: Creature): boolean {
  const w = g.world;
  if (c.sp.diet === 'carnivore') return false;
  for (let k = 0; k < 10; k++) {
    const x = Math.floor(c.x + (g.rng.next() - 0.5) * 14), y = Math.floor(c.y + (g.rng.next() - 0.5) * 14);
    if (!w.inside(x, y)) continue;
    const z = w.surface(x, y) + 1;
    const d = w.decorAt(x, y, z);
    if (d && isFood(DECOR[d].name)) { c.state = 'graze'; c.goal = [x + 0.5, y + 0.5]; c.target = `${x},${y},${z}`; return true; }
  }
  return false;
}
function isFood(n: string) { return n === 'fern' || n === 'tall_grass' || n === 'bush' || n === 'reeds' || n.startsWith('crop_') || n === 'flowers' || n === 'cycad' || n === 'herb'; }
function seekWater(g: Game, c: Creature): boolean {
  const w = g.world;
  for (let k = 0; k < 14; k++) {
    const x = Math.floor(c.x + (g.rng.next() - 0.5) * 24), y = Math.floor(c.y + (g.rng.next() - 0.5) * 24);
    if (!w.inside(x, y)) continue;
    if (BLOCKS[w.get(x, y, w.surface(x, y))].liquid === 'water') { c.state = 'drink'; c.goal = [x + 0.5, y + 0.5]; return true; }
  }
  return false;
}

export function breed(g: Game, a: Creature, b: Creature) {
  a.breedCd = b.breedCd = g.cfg.dayLengthSec * a.sp.gestDays;
  const n = a.sp.litter[0] + g.rng.int(a.sp.litter[1] - a.sp.litter[0] + 1);
  for (let i = 0; i < n; i++) {
    const mix = (u: number, v: number) => (u + v) / 2 + (g.rng.next() - 0.5) * 0.06;
    const mut = g.rng.chance(0.03);
    const genes: Partial<Genes> = {
      size: mix(a.genes.size, b.genes.size), speed: mix(a.genes.speed, b.genes.speed), vigor: mix(a.genes.vigor, b.genes.vigor), hue: mix(a.genes.hue, b.genes.hue),
      trait: mut ? g.rng.pick(TRAITS) : g.rng.chance(0.5) ? a.genes.trait : b.genes.trait, gen: Math.max(a.genes.gen, b.genes.gen) + 1, lineage: a.genes.lineage,
    };
    const baby = spawnCreature(g, a.sp, a.x + 0.3, a.y + 0.3, a.z, false, genes);
    baby.herd = a.herd;
    if (a.tamedBy) { baby.tamedBy = a.tamedBy; baby.civ = a.civ; baby.order = 'follow'; baby.temperOverride = 'passive'; baby.name = null; }
    if (mut && a.tamedBy) g.log('mutation', `A ${a.sp.name} hatchling shows a rare mutation: ${genes.trait}.`, { x: a.x, y: a.y });
  }
  if (a.tamedBy) { const p = g.players.get(a.tamedBy); if (p) p.prog.gain('breeding', 15, g, p); }
}

function act(g: Game, c: Creature, players: Player[], dt: number) {
  const sp = c.sp;
  let speed = sp.speed * c.genes.speed * (c.genes.trait === 'swift' ? 1.2 : 1) * (c.age < sp.adultDays ? 0.8 : 1);
  let gx = 0, gy = 0, want = false;
  c.atk = Math.max(0, c.atk - dt);
  if (c.stun > 0) { c.vx = c.vy = 0; c.anim = 'idle'; return; }
  switch (c.state) {
    case 'sleep': c.energy = Math.min(100, c.energy + dt * 5); if (g.daylight() > 0.3) c.state = 'idle'; break;
    case 'flee': speed *= 1.35; if (c.goal) { gx = c.goal[0]; gy = c.goal[1]; want = true; } break;
    case 'follow': case 'herd': case 'return': case 'wander': case 'graze': case 'drink': {
      if (c.state === 'follow') { const o = g.players.get(String(c.target)); if (o) { gx = o.x; gy = o.y; want = dist2(o, c) > 4; speed *= c.tamedBy ? (dist2(o, c) > 64 ? 1.5 : 1) : 0.45; } }
      else if (c.goal) { gx = c.goal[0]; gy = c.goal[1]; want = true; }
      if (c.state === 'wander') speed *= 0.45;
      if (c.goal && dist2(c, { x: gx, y: gy }) < 0.5) {
        want = false;
        if (c.state === 'graze' && typeof c.target === 'string') {
          const [x, y, z] = c.target.split(',').map(Number);
          const d = g.world.decorAt(x, y, z);
          if (d && isFood(DECOR[d].name)) { // plants are consumed: grazers shape the land
            c.hunger = Math.min(100, c.hunger + 35);
            if (g.rng.chance(0.5)) g.world.setDecor(x, y, z, DECOR[d].name === 'bush' ? DECOR.findIndex((q) => q.name === 'bush_bare') : 0);
          }
          c.state = 'idle'; c.goal = null;
        } else if (c.state === 'drink') { c.thirst = 100; c.state = 'idle'; c.goal = null; }
        else c.goal = null;
      }
      break;
    }
    case 'attack': {
      const tgt = typeof c.target === 'string' ? g.players.get(c.target) : g.creatures.find((o) => o.id === c.target);
      if (!tgt || ('hp' in tgt && tgt.hp <= 0) || dist2(tgt, c) > (sp.sense * 2) ** 2 || (c.lair && dist2(c, { x: c.lair[0], y: c.lair[1] }) > 30 * 30)) { c.state = 'idle'; c.target = null; break; }
      if ('online' in tgt && !tgt.online) { c.state = 'idle'; break; }
      const d = Math.sqrt(dist2(tgt, c));
      const reach = sp.reach * c.genes.size + ('sp' in tgt ? tgt.sp.size : 0.3);
      c.face = Math.atan2(tgt.y - c.y, tgt.x - c.x);
      if (d > reach * 0.9) { gx = tgt.x; gy = tgt.y; want = true; speed *= sp.temper === 'aggressive' ? 1.2 : 1.1; }
      if (d <= reach && c.atk <= 0) { c.atk = sp.atkMs / 1000; c.anim = 'attack'; c.animT = g.t; c.atkHit = false; }
      // the bite lands mid-animation, if the target is still in reach (dodgeable telegraph)
      if (c.anim === 'attack' && !c.atkHit && g.t - c.animT > sp.atkMs / 1000 * 0.45) {
        c.atkHit = true;
        if (d <= reach + 0.4) {
          const dmg = sp.dmg * c.genes.size * (c.genes.trait === 'fierce' ? 1.25 : 1) * (c.phase === 3 ? 1.4 : 1);
          if ('prog' in tgt) g.damagePlayer(tgt as Player, dmg, 'attack', c);
          else { const o = tgt as Creature; g.damageCreature(o, dmg, null, 1); if (o.hp <= 0) { c.hunger = 100; o.lastHurtBy = null; } else if (o.state !== 'attack' && temper(o) !== 'skittish') { o.state = 'attack'; o.target = c.id; } }
        }
      }
      break;
    }
    default: break;
  }
  if (c.rider) { want = Math.hypot(c.vx, c.vy) > 0.1; }
  else if (want) {
    const a = Math.atan2(gy - c.y, gx - c.x);
    c.vx = Math.cos(a) * speed; c.vy = Math.sin(a) * speed; c.face = a;
  } else { c.vx *= 0.7; c.vy *= 0.7; }
  // knockback
  c.vx += c.kx; c.vy += c.ky; c.kx *= 0.8; c.ky *= 0.8;
  const ox = c.x, oy = c.y;
  const w = g.world;
  if (c.sp.flying) {
    // fliers ignore terrain: cruise above the canopy, land when idle
    const nx = c.x + c.vx * dt, ny = c.y + c.vy * dt;
    if (w.inside(Math.floor(nx), Math.floor(ny))) { c.x = nx; c.y = ny; }
    const ground = w.surface(Math.floor(c.x), Math.floor(c.y)) + 1;
    const want = c.state === 'idle' || c.state === 'sleep' ? ground : c.state === 'attack' ? ground + 0.8 : ground + 3.5 + Math.sin(g.t * 0.8 + c.id) * 0.6;
    c.z += Math.max(-3 * dt, Math.min(3 * dt, want - c.z));
    c.anim = c.anim === 'attack' && g.t - c.animT < c.sp.atkMs / 1000 ? 'attack' : c.z > ground + 0.5 ? 'walk' : 'idle';
    return;
  }
  if (c.sp.aquatic) {
    const nx = c.x + c.vx * dt, ny = c.y + c.vy * dt;
    const sz = w.surface(Math.floor(nx), Math.floor(ny));
    if (w.liquid(Math.floor(nx), Math.floor(ny), sz) === 'water' && w.liquid(Math.floor(nx), Math.floor(ny), sz - 1) === 'water') { c.x = nx; c.y = ny; c.z = sz + 0.2; }
    else { c.goal = null; c.vx = -c.vx; c.vy = -c.vy; }
    c.kx *= 0.5; c.ky *= 0.5;
    if (c.anim !== 'attack' || g.t - c.animT > c.sp.atkMs / 1000) c.anim = Math.hypot(c.vx, c.vy) > 0.3 ? 'walk' : 'idle';
    return;
  }
  g.moveBody(c, c.vx * dt, c.vy * dt, Math.min(0.45, c.sp.size * 0.6), true);
  {
    // avoid deep water unless fleeing / ridden
    const zi = Math.floor(c.z);
    if (g.world.liquid(Math.floor(c.x), Math.floor(c.y), zi) && c.state !== 'flee' && !c.rider) { c.x = ox; c.y = oy; c.goal = null; }
  }
  if (want && Math.hypot(c.x - ox, c.y - oy) < speed * dt * 0.2) { c.goal = null; c.think = Math.min(c.think, 0.1); } // stuck: rethink
  const g0 = g.floorUnder(c.x, c.y, c.z, 0.2);
  if (c.z > g0 + 0.05) { c.z = Math.max(g0, c.z - 9 * dt); } else c.z = g0;
  const moving = Math.hypot(c.x - ox, c.y - oy) > speed * dt * 0.15 && (want || c.rider);
  if (c.anim !== 'attack' || g.t - c.animT > c.sp.atkMs / 1000) c.anim = moving ? 'walk' : 'idle';
}

function bossLogic(g: Game, c: Creature, players: Player[], dt: number) {
  const f = c.hp / c.maxHp;
  const prev = c.phase ?? 1;
  c.phase = f > 0.6 ? 1 : f > 0.3 ? 2 : 3;
  if (c.phase !== prev) {
    const nm = c.name ?? c.sp.name;
    g.log('boss', c.phase === 2 ? `${nm} roars — the charge begins!` : `${nm} makes its last stand!`, { important: true, x: c.x, y: c.y });
    // the matriarch calls her herd when wounded
    if (c.sp.id === 'matriarch' && c.phase === 2) for (let i = 0; i < 2; i++) { const k = spawnCreature(g, speciesById.get('trike')!, c.x + (i ? 1.5 : -1.5), c.y + 1, c.z, true); k.state = 'attack'; k.target = c.target; k.lair = c.lair; }
    g.fx.push({ kind: 'roar', x: c.x, y: c.y, z: c.z, t: g.t });
  }
  // phase 2+: telegraphed charge (ground marker), leaves embers
  if (c.phase >= 2 && c.state === 'attack' && g.rng.chance(dt * 0.25)) {
    const tgt = players.find((p) => p.id === c.target);
    if (tgt) { g.fx.push({ kind: 'telegraph', x: tgt.x, y: tgt.y, z: tgt.z, t: g.t, data: { r: 1.6, delay: 1.0 } }); c.kx = Math.cos(c.face) * 9; c.ky = Math.sin(c.face) * 9; }
  }
  // multiplayer scaling: more nearby players -> more hp regen on phase change
  void dt;
}

export function isSocial(c: Creature) { return c.sp.social === 'herd' || c.sp.social === 'pack' || c.sp.social === 'flock'; }
