// The realm: five civilisations (humanity + four AI clans), their persistent villagers, settlements,
// research, diplomacy and the Great War every N years. Pure conventional AI: utility scoring, a
// hierarchical planner (strategy -> priorities -> job allocation -> build orders) and blackboard intel.
import type { Game, Player } from './game.ts';
import { spawnCreature, type Creature } from './creatures.ts';
import { speciesById } from './species.ts';
import { DECOR, ITEMS, did, bid, AIR, decorByName, BLOCKS } from './content.ts';
import { add } from './inventory.ts';
import { Rng } from './rng.ts';
import { findPath } from './pathfind.ts';
import { TECHS, techById, ERAS, type Tech, type TechBranch } from './tech.ts';

export type Job = 'farmer' | 'gatherer' | 'hunter' | 'builder' | 'crafter' | 'soldier' | 'scholar' | 'trader' | 'tamer' | 'child' | 'elder';
export interface Npc {
  id: number; name: string; civ: number; sex: 0 | 1; born: number; job: Job; skill: number; alive: boolean;
  parents: number[]; partner: number | null; children: number[]; home: number; mood: number; hunger: number;
  opinion: Record<string, number>; memory: string[]; ambition: string; traits: string[]; kills: number; famous: boolean;
  // embodiment (only while near a player)
  body: { x: number; y: number; z: number; face: number; anim: 'idle' | 'walk' | 'attack'; animT: number; goal: [number, number] | null; task: string; hp: number; hostile: boolean; atk: number; path?: [number, number][]; since?: number } | null;
}
export interface Building { kind: string; x: number; y: number; z: number; hp: number }
export interface Personality { military: number; growth: number; tech: number; economy: number }
export interface Intel { army: number; tech: number; pop: number; seen: number }
export interface Civ {
  id: number; name: string; adj: string; color: string; sprite: string; personality: Personality; base: Personality;
  home: [number, number, number]; stock: Record<string, number>; techs: string[]; researching: string | null; research: number;
  soldiers: number; beasts: number; morale: number; buildings: Building[]; relations: number[]; intel: Intel[];
  alive: boolean; warScore: number; legacy: string[]; memory: { wars: { cycle: number; won: boolean; cause: string }[]; lastPriorities: Record<string, number> };
  focus: string | null; // humanity's council focus set by players
}
export interface HistoryEntry { id: number; era: number; cycle: number; year: number; day: number; kind: string; text: string; who?: string; x?: number; y?: number }
export interface Quest { id: number; civ: number; giver: number; kind: 'deliver' | 'hunt' | 'build' | 'explore'; text: string; item?: string; n?: number; target?: string; reward: [string, number][]; favor: number; done: boolean; reason: string }
export interface LegacyProfile { titles: string[]; traits: string[]; activeTraits: string[]; heirlooms: string[]; records: { cycle: number; era: number; summary: string }[]; cosmetics: string[] }

export const CIV_DEFS = [
  { name: 'Riverstone Clan', adj: 'Riverstone', color: '#e8a040', sprite: 'survivor', personality: { military: 1, growth: 1, tech: 1, economy: 1 } },
  { name: 'Ashclaw Horde', adj: 'Ashclaw', color: '#e04a3a', sprite: 'vill_ash', personality: { military: 2.2, growth: 0.8, tech: 0.8, economy: 0.6 } },
  { name: 'Greenmoss Kin', adj: 'Greenmoss', color: '#6ac050', sprite: 'vill_moss', personality: { military: 0.7, growth: 2.2, tech: 0.8, economy: 0.9 } },
  { name: 'Bluestone Seers', adj: 'Bluestone', color: '#4aa0e0', sprite: 'vill_blue', personality: { military: 0.8, growth: 0.9, tech: 2.2, economy: 0.8 } },
  { name: 'Goldfang League', adj: 'Goldfang', color: '#d8b040', sprite: 'vill_gold', personality: { military: 0.9, growth: 1.0, tech: 0.8, economy: 2.2 } },
];
export const BLOODLINE_TRAITS: Record<string, string> = {
  night_vision: 'Night Vision — see further in darkness', beast_affinity: 'Beast Affinity — taming +25%', green_thumb: 'Green Thumb — crops grow 15% faster',
  iron_skin: 'Iron Skin — +2 defence', natural_immunity: 'Natural Immunity — no starvation damage for 30 s', exceptional_endurance: 'Exceptional Endurance — stamina +25%',
  keen_senses: 'Keen Senses — creatures shown on minimap further', efficient_metabolism: 'Efficient Metabolism — hunger drains 10% slower',
};
const FIRST = ['Ara', 'Bek', 'Cova', 'Dun', 'Eshe', 'Fen', 'Garo', 'Hali', 'Ivo', 'Jora', 'Kesh', 'Lume', 'Mako', 'Nira', 'Oda', 'Pell', 'Quen', 'Rasha', 'Sol', 'Tavi', 'Ulla', 'Vok', 'Wenna', 'Yaro', 'Zia', 'Bram', 'Cyra', 'Dax', 'Elka', 'Tor'];
const EPITHET = ['the Quick', 'Stonehand', 'Fernborn', 'Ashwalker', 'of the River', 'Longspear', 'Firekeeper', 'the Tall', 'Bonecarver', 'Rainsinger', 'Two-Scars', 'the Patient'];

export class History {
  entries: HistoryEntry[] = [];
  next = 1;
  realm: Realm;
  constructor(r: Realm) { this.realm = r; }
  record(g: Game, kind: string, text: string, o: { who?: string; x?: number; y?: number } = {}) {
    const c = g.calendar();
    this.entries.push({ id: this.next++, era: this.realm.era, cycle: this.realm.cycle, year: c.year - this.realm.cycleStartYear, day: c.day, kind, text, ...o });
    if (this.entries.length > 5000) this.entries.splice(0, 1000);
  }
  search(q: string) { const s = q.toLowerCase(); return this.entries.filter((e) => e.text.toLowerCase().includes(s) || e.kind.includes(s) || (e.who ?? '').toLowerCase().includes(s)); }
}

export class Realm {
  era = 1; cycle = 1; cycleStartYear = 0;
  civs: Civ[] = []; npcs: Npc[] = []; quests: Quest[] = [];
  history: History; legacy: Record<string, LegacyProfile> = {};
  war: { active: boolean; start: number; end: number; battles: { day: number; a: number; b: number; text: string }[]; eliminated: number[] } | null = null;
  lastHour = -1; nextNpc = 1; nextQuest = 1; warDays = 2;
  rng: Rng;
  pendingOutcome: { kind: 'advance' | 'reset'; winner: number; at: number } | null = null;

  constructor(seed: number) { this.history = new History(this); this.rng = new Rng(seed ^ 0x7e4); }

  // ------------------------------------------------------------------ setup
  found(g: Game) {
    const w = g.world;
    const sites: [number, number, number][] = [w.meta.spawn, ...w.meta.pois.filter((p) => p.kind === 'civ_site').map((p) => [p.x, p.y, p.z] as [number, number, number])];
    this.civs = CIV_DEFS.map((d, i) => ({
      id: i, name: d.name, adj: d.adj, color: d.color, sprite: d.sprite, personality: { ...d.personality }, base: { ...d.personality },
      home: sites[i] ?? sites[0], stock: { wood: 20, food: 40, flint: 6, hide: 4, stone: 10, fiber: 10 }, techs: [], researching: null, research: 0,
      soldiers: 2, beasts: 0, morale: 60, buildings: [], relations: CIV_DEFS.map((_, j) => (i === j ? 100 : -10 + this.rng.int(20))),
      intel: CIV_DEFS.map(() => ({ army: 0, tech: 0, pop: 0, seen: -1 })), alive: true, warScore: 0, legacy: [], memory: { wars: [], lastPriorities: {} }, focus: null,
    }));
    for (const civ of this.civs) {
      this.clearing(g, civ, 8);
      const n = civ.id === 0 ? 5 : 8;
      for (let k = 0; k < n; k++) this.birth(g, civ, null, null, 16 + this.rng.int(25));
      this.buildAt(g, civ, 'campfire', 2, 1);
      this.buildAt(g, civ, 'totem', 0, -2);
      // every clan starts as a small camp: shelter, a work area, a few plots, light
      const layout: [string, number, number][] = [['hut', -4, -1], ['workbench', 3, -2], ['tanning_rack', 4, 2], ['banner', -2, 2], ['torch', 2, 3], ['torch', -3, -3], ['chest', 1, -3], ['bed', -2, -4]];
      if (civ.id !== 0) layout.push(['hut', 4, 4], ['watchtower', -6, 4]);
      for (const [k, ox, oy] of layout) this.buildAt(g, civ, k, ox, oy);
      for (let i = 0; i < 6; i++) {
        const x = Math.floor(civ.home[0] + 5 + (i % 3)), y = Math.floor(civ.home[1] - 1 + Math.floor(i / 3));
        const w = g.world; if (!w.inside(x, y)) continue;
        const z = w.groundAt(x, y);
        if (Math.abs(z + 1 - civ.home[2]) > 1 || w.liquid(x, y, z + 1)) continue;
        const d = w.decorAt(x, y, z + 1); if (d && DECOR[d].tags) continue;
        w.set(x, y, z, bid('farmland')); w.setDecor(x, y, z + 1, did(`crop_${['grain', 'berry', 'tuber'][i % 3]}_${1 + (i % 3)}`));
        civ.buildings.push({ kind: 'crop', x, y, z: z + 1, hp: 10 });
      }
      for (const [ox, oy] of [[7, -2], [7, -1], [7, 0], [7, 1], [7, 2]]) this.buildAt(g, civ, 'fence', ox + 1, oy);
      this.history.record(g, 'founding', `The ${civ.name} made their first fire.`, { x: civ.home[0], y: civ.home[1] });
    }
  }

  /** Settlers clear trees and level small bumps around their fire (keeps their wood). */
  clearing(g: Game, civ: Civ, r: number) {
    const w = g.world, [hx, hy, hz] = civ.home;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const x = Math.floor(hx + dx), y = Math.floor(hy + dy); if (!w.inside(x, y)) continue;
      const top = w.surface(x, y);
      if (BLOCKS[w.get(x, y, top)].liquid) continue;
      const d = w.decorAt(x, y, top + 1);
      if (d && (DECOR[d].tall || DECOR[d].solid) && !DECOR[d].tags) { w.setDecor(x, y, top + 1, 0); civ.stock.wood = (civ.stock.wood ?? 0) + 3; }
      // trampled earth around the fire, fading out at the edge
      const dd = Math.hypot(dx, dy);
      if (dd < 3.2 || (dd < 5 && this.rng.chance(0.45))) { const tz = w.surface(x, y); const tb = BLOCKS[w.get(x, y, tz)]; if (tb.edge || tb.name === 'dirt') { w.set(x, y, tz, bid('path')); const pd = w.decorAt(x, y, tz + 1); if (pd && !DECOR[pd].tags) w.setDecor(x, y, tz + 1, 0); } }
      // level single-block bumps and dips near the centre
      if (dx * dx + dy * dy <= (r - 3) * (r - 3)) {
        if (top === hz) { const b = w.get(x, y, top - 1); w.set(x, y, top, 0); w.set(x, y, top - 1, b); w.setDecor(x, y, top + 1, 0); }
        else if (top === hz - 2) { w.set(x, y, top + 1, w.get(x, y, top)); }
      }
    }
  }

  birth(g: Game, civ: Civ, mother: Npc | null, father: Npc | null, ageYears = 0): Npc {
    const r = this.rng;
    const n: Npc = {
      id: this.nextNpc++, name: `${r.pick(FIRST)} ${r.pick(EPITHET)}`, civ: civ.id, sex: r.chance(0.5) ? 1 : 0, born: g.day - ageYears * g.daysPerYear, job: ageYears < 3 ? 'child' : 'gatherer',
      skill: ageYears < 3 ? 0 : 0.2 + r.next() * 0.5, alive: true, parents: [mother?.id, father?.id].filter((x): x is number => !!x), partner: null, children: [], home: 0, mood: 70, hunger: 80,
      opinion: {}, memory: [], ambition: r.pick(['become a great hunter', 'raise a beast', 'see the sea', 'build a longhouse', 'lead the clan', 'learn the old glyphs', 'find amber']),
      traits: [r.pick(['brave', 'cautious', 'kind', 'greedy', 'curious', 'lazy', 'diligent', 'proud'])], kills: 0, famous: false, body: null,
    };
    if (mother) mother.children.push(n.id);
    if (father) father.children.push(n.id);
    this.npcs.push(n);
    return n;
  }

  /** Place a structure (decor) near the civ home at offset; returns false when the ground is unsuitable. */
  buildAt(g: Game, civ: Civ, kind: string, ox: number, oy: number): boolean {
    const w = g.world;
    const x = Math.floor(civ.home[0] + ox), y = Math.floor(civ.home[1] + oy);
    if (!w.inside(x, y)) return false;
    const z = w.groundAt(x, y);
    if (z < 0 || w.liquid(x, y, z + 1) || BLOCKS[w.get(x, y, z)].liquid) return false;
    if (Math.abs(z + 1 - civ.home[2]) > 3) return false;
    const cur = w.decorAt(x, y, z + 1);
    if (cur && DECOR[cur].tags) return false; // don't overwrite structures
    for (let zz = z + 1; zz < z + 4; zz++) if (w.get(x, y, zz) !== AIR) w.set(x, y, zz, AIR);
    const def = decorByName.get(kind)!;
    w.setDecor(x, y, z + 1, def.id, this.rng.int(def.variants));
    if (kind === 'farm') return true;
    civ.buildings.push({ kind, x, y, z: z + 1, hp: 100 });
    return true;
  }

  /** The clan that owns a structure at this cell, or -1. */
  ownerAt(x: number, y: number, z: number): number {
    for (const c of this.civs) if (c.buildings.some((b) => b.x === x && b.y === y && b.z === z && b.kind !== 'crop')) return c.id;
    return -1;
  }

  // ------------------------------------------------------------------ hooks from Game
  onPlayerJoin(g: Game, p: Player) {
    const L = this.legacy[p.id];
    if (L) {
      for (const h of L.heirlooms) add(p.inv, h, 1, { q: 2 });
      p.title = L.titles[L.titles.length - 1];
    }
  }
  contribute(g: Game, p: Player, item: string, n: number) {
    const civ = this.civs[p.civ];
    const def = ITEMS.get(item);
    const key = def?.food ? 'food' : item;
    civ.stock[key] = (civ.stock[key] ?? 0) + n * (def?.food ? Math.max(1, Math.round(def.food.hunger / 8)) : 1);
    civ.research += n * (def?.rarity === 'rare' ? 4 : def?.rarity === 'epic' ? 12 : 0.5);
    p.prog.gain('leading', n * 0.5, g, p);
    for (const q of this.quests) if (!q.done && q.civ === p.civ && q.kind === 'deliver' && q.item === item) this.completeQuest(g, p, q, n);
  }
  onWorldEdit(_g: Game, _x: number, _y: number) { /* hook for future land claims */ }
  onStructure(g: Game, p: Player, kind: string, x: number, y: number, z: number) {
    const civ = this.civs[p.civ];
    civ.buildings.push({ kind, x, y, z, hp: 100 });
    if (kind === 'totem') this.history.record(g, 'building', `${p.name} raised a clan totem.`, { who: p.name, x, y });
    for (const q of this.quests) if (!q.done && q.civ === p.civ && q.kind === 'build' && q.target === kind) this.completeQuest(g, p, q, 1);
  }
  onCraft(_g: Game, _p: Player, _item: string, _n: number) { /* contributes via the stockpile instead */ }
  onCreatureKilled(g: Game, p: Player, c: Creature) {
    for (const q of this.quests) if (!q.done && q.kind === 'hunt' && q.target === c.sp.id) this.completeQuest(g, p, q, 1);
  }
  onBossKill(g: Game, p: Player, c: Creature) {
    for (const civ of this.civs) civ.relations[p.civ] += civ.id === p.civ ? 0 : 5;
    this.civs[p.civ].morale = Math.min(100, this.civs[p.civ].morale + 25);
    void c; void g;
  }
  requestSleep(g: Game, _p: Player) {
    // skip the night when every online player is resting near a bed
    const all = [...g.players.values()].filter((q) => q.online);
    if (all.length === 1) { const c = g.calendar(); const toMorning = ((30 - c.hour) % 24) / 24 * g.cfg.dayLengthSec; g.t += toMorning; this.lastHour = -1; g.log('sleep', 'You sleep until dawn.'); }
  }
  enterDungeon(g: Game, p: Player, x: number, y: number, z: number) {
    const w = g.world;
    const poi = w.meta.pois.find((q) => q.kind === 'dungeon' && Math.abs(q.x - x) < 2 && Math.abs(q.y - y) < 2);
    if (!poi || (poi as { opened?: boolean }).opened) { g.toast(p, 'The way below is open.'); return; }
    (poi as { opened?: boolean }).opened = true;
    const r = new Rng(w.meta.seed ^ (x * 73856093) ^ (y * 19349663));
    const bed = bid('bedrock'), AIRB = AIR;
    const carve = (cx: number, cy: number, cz: number, rad: number, hgt: number) => {
      for (let dz = 0; dz < hgt; dz++) for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
        if (dx * dx + dy * dy > rad * rad + rad) continue;
        const xx = cx + dx, yy = cy + dy, zz = cz + dz;
        if (!w.inside(xx, yy) || zz < 2 || zz >= w.H) continue;
        if (w.get(xx, yy, zz) !== bed) { w.set(xx, yy, zz, AIRB); w.setDecor(xx, yy, zz, 0); }
      }
    };
    // a descending stair shaft from the gate
    const depth = Math.max(5, z - 10);
    let cx = x, cy = y, cz = z;
    while (cz > depth) { carve(cx, cy, cz, 1, 3); cz--; cx += r.chance(0.5) ? 1 : 0; cy += r.chance(0.5) ? 0 : 1; }
    // rooms joined by winding tunnels
    const rooms: { x: number; y: number; z: number; rad: number; kind: string }[] = [];
    const kinds = ['crystal', 'fungus', 'bones', 'lava', 'guard', 'cache', 'guard'];
    let px = cx, py = cy;
    for (let i = 0; i < 6; i++) {
      const a = r.next() * Math.PI * 2, d = 8 + r.int(5);
      let nx = Math.round(px + Math.cos(a) * d), ny = Math.round(py + Math.sin(a) * d);
      nx = Math.max(6, Math.min(w.W - 7, nx)); ny = Math.max(6, Math.min(w.D - 7, ny));
      // tunnel
      const steps = Math.max(Math.abs(nx - px), Math.abs(ny - py));
      for (let k = 0; k <= steps; k++) carve(Math.round(px + (nx - px) * k / steps), Math.round(py + (ny - py) * k / steps), depth, 1, 3);
      const rad = i === 5 ? 6 : 3 + r.int(2);
      carve(nx, ny, depth, rad, i === 5 ? 6 : 4);
      rooms.push({ x: nx, y: ny, z: depth, rad, kind: i === 5 ? 'boss' : kinds[r.int(kinds.length)] });
      px = nx; py = ny;
    }
    w.recalcAllTops();
    const floor = (xx: number, yy: number) => { for (let zz = depth; zz > 1; zz--) if (w.solid(xx, yy, zz - 1)) return zz; return depth; };
    const spot = (rm: { x: number; y: number; rad: number }) => { const a = r.next() * Math.PI * 2, d = r.next() * (rm.rad - 1); return [Math.round(rm.x + Math.cos(a) * d), Math.round(rm.y + Math.sin(a) * d)] as const; };
    const loot = ['relic_shard', 'amber', 'crystal', 'obsidian', 'gold_ore', 'leather', 'scale', 'treasure_map', 'fang_dagger', 'bone_helm', 'night_eye', 'egg_raptor', 'egg_stego', 'egg_ptero'];
    for (const rm of rooms) {
      for (let k = 0; k < rm.rad * 2; k++) {
        const [sx, sy] = spot(rm), fz = floor(sx, sy);
        const deco = rm.kind === 'crystal' ? 'crystal_cluster' : rm.kind === 'fungus' ? 'mushroom' : rm.kind === 'bones' ? 'bones' : r.chance(0.5) ? 'pebbles' : 'mushroom';
        if (!w.decorAt(sx, sy, fz)) w.setDecor(sx, sy, fz, did(deco), r.int(3));
      }
      if (rm.kind === 'lava') for (let k = 0; k < 5; k++) { const [sx, sy] = spot(rm); w.set(sx, sy, floor(sx, sy) - 1, bid('lava')); }
      if (rm.kind === 'cache' || rm.kind === 'boss') {
        const [sx, sy] = spot(rm); w.setDecor(sx, sy, floor(sx, sy), did('chest'));
        for (let k = 0; k < (rm.kind === 'boss' ? 5 : 3); k++) g.spawnDrop(r.pick(loot), 1 + r.int(2), sx + 0.5 + r.next(), sy + 0.5 + r.next(), floor(sx, sy));
      }
      if (rm.kind === 'guard') for (let k = 0; k < 2 + r.int(2); k++) { const [sx, sy] = spot(rm); const c = spawnCreature(g, speciesById.get(r.pick(['raptor', 'raptor', 'ankylo']))!, sx + 0.5, sy + 0.5, floor(sx, sy), true); c.genes.trait = 'fierce'; c.lair = [c.x, c.y, c.z]; }
      if (rm.kind === 'boss') { const b = spawnCreature(g, speciesById.get('matriarch')!, rm.x + 0.5, rm.y + 0.5, floor(rm.x, rm.y), true); b.name = 'The Herd Matriarch'; b.lair = [b.x, b.y, b.z]; b.phase = 1; }
      for (let k = 0; k < 2; k++) { const [sx, sy] = spot(rm); if (!w.decorAt(sx, sy, floor(sx, sy))) w.setDecor(sx, sy, floor(sx, sy), did('torch')); }
    }
    g.log('history', `${p.name} broke the seal of ${poi.name}. Six chambers wind into the dark — and something old wakes.`, { important: true, who: p.name, x, y });
    p.prog.gain('exploring', 60, g, p);
  }
  shrine(g: Game, p: Player, x: number, y: number, _z: number) {
    const poi = g.world.meta.pois.find((q) => q.kind === 'ruin' && Math.abs(q.x - x) < 3 && Math.abs(q.y - y) < 3);
    if (!poi) return;
    const key = 'ruin_' + poi.name;
    if (!p.prog.feats[key]) {
      p.prog.feat(key, g, p); p.prog.gain('exploring', 40, g, p);
      const old = this.history.entries.filter((e) => e.kind === 'founding' || e.kind === 'war' || e.kind === 'cycle').slice(-3);
      g.toast(p, old.length ? `Glyphs speak of the past: “${old[0].text}”` : `The glyphs tell of a clan that lived here before the last Great War.`);
      add(p.inv, 'relic_shard', 1);
      const ruins = g.world.meta.pois.filter((q) => q.kind === 'ruin').length;
      if (Object.keys(p.prog.feats).filter((k) => k.startsWith('ruin_')).length >= ruins) p.prog.feat('all_ruins', g, p);
      this.checkQuestEvents(g, p);
    } else g.toast(p, `${poi.name} — the altar is silent.`);
  }

  // ------------------------------------------------------------------ main step
  step(g: Game, dt: number) {
    const hour = Math.floor(g.day * 24);
    if (hour !== this.lastHour) {
      const steps = this.lastHour < 0 ? 1 : Math.min(48, hour - this.lastHour);
      this.lastHour = hour;
      for (let i = 0; i < steps; i++) this.hourly(g);
    }
    this.stepBodies(g, dt);
    flushLater();
    if (this.pendingOutcome && g.t >= this.pendingOutcome.at) this.resolveCycle(g);
  }

  yearOfCycle(g: Game) { return g.calendar().year - this.cycleStartYear; }
  warCountdownDays(g: Game) {
    const startDay = (this.cycleStartYear + g.cfg.warEveryYears) * g.daysPerYear;
    return startDay - g.day;
  }

  hourly(g: Game) {
    const hourOfDay = Math.floor(g.calendar().hour);
    // players scouting rival camps give their clan exact, fresh intel
    for (const p of g.players.values()) {
      if (!p.online) continue;
      const mine = this.civs[p.civ];
      for (const c of this.civs) {
        if (c.id === p.civ || !c.alive || Math.hypot(p.x - c.home[0], p.y - c.home[1]) > 30) continue;
        const first = mine.intel[c.id].seen < 0;
        mine.intel[c.id] = { army: this.armyPower(g, c), tech: c.techs.length, pop: this.pop(c), seen: Math.floor(g.day) };
        if (first) {
          p.prog.gain('exploring', 30, g, p); p.prog.feat('contact_' + c.id, g, p);
          this.history.record(g, 'contact', `${p.name} made first contact with the ${c.name}.`, { who: p.name, x: c.home[0], y: c.home[1] });
          g.log('contact', `You found the ${c.name}. Your clan now knows their strength.`, { important: true });
        }
      }
    }
    for (const civ of this.civs) if (civ.alive) this.civHour(g, civ, hourOfDay);
    if (hourOfDay === 6) this.daily(g);
    // war phase
    const cd = this.warCountdownDays(g);
    if (!this.war && cd <= 0 && !this.pendingOutcome) this.startWar(g);
    if (this.war?.active) this.warHour(g);
    if (cd > 0 && cd < 1 && hourOfDay === 12) g.log('war', 'The Great War begins tomorrow! Prepare the defences.', { important: false });
  }

  // ------------------------------------------------------------------ civilisation strategy (hierarchical utility planner)
  priorities(g: Game, civ: Civ): Record<string, number> {
    const pop = this.pop(civ);
    const P = civ.personality;
    const food = civ.stock.food ?? 0;
    const daysToWar = Math.max(0, this.warCountdownDays(g));
    const warPressure = 1 + Math.max(0, 1 - daysToWar / (g.daysPerYear * 2)) * 2.5;
    // imperfect knowledge of rivals: only what scouts have seen
    const maxEnemyArmy = Math.max(1, ...civ.intel.filter((_, j) => j !== civ.id && this.civs[j].alive).map((i) => i.army));
    const myArmy = this.armyPower(g, civ);
    const threat = maxEnemyArmy / Math.max(1, myArmy);
    const lostLast = civ.memory.wars.length && !civ.memory.wars[civ.memory.wars.length - 1].won;
    const pr: Record<string, number> = {
      food: (food < pop * 6 ? 3 : food < pop * 15 ? 1.4 : 0.5) * (0.6 + P.growth * 0.4),
      growth: P.growth * (pop < 20 ? 1.2 : 0.8) * (food > pop * 10 ? 1.3 : 0.6),
      military: P.military * warPressure * Math.min(3, threat) * (lostLast && civ.memory.wars[civ.memory.wars.length - 1].cause === 'army' ? 1.5 : 1),
      research: P.tech * (lostLast && civ.memory.wars[civ.memory.wars.length - 1].cause === 'tech' ? 1.6 : 1) * (daysToWar < 3 ? 0.4 : 1),
      build: 0.8 + P.growth * 0.3 + (this.housing(civ) < pop ? 1.5 : 0),
      trade: P.economy * 0.9,
      beasts: (civ.techs.includes('egg_lore') || civ.techs.includes('herding') ? 1 : 0.2) * (P.military + P.growth) * 0.4,
    };
    if (civ.id === 0 && civ.focus) pr[civ.focus] = (pr[civ.focus] ?? 1) * 2.2;
    civ.memory.lastPriorities = pr;
    return pr;
  }

  civHour(g: Game, civ: Civ, hour: number) {
    const members = this.npcs.filter((n) => n.alive && n.civ === civ.id);
    if (!members.length) { if (civ.id !== 0) this.collapse(g, civ, 'no people left'); return; }
    // job allocation every morning
    if (hour === 7) this.assignJobs(g, civ, members);
    if (hour < 7 || hour > 19) return;
    const eff = (b: keyof Tech['effect']) => 1 + civ.techs.reduce((t, id) => t + (techById.get(id)?.effect[b] ?? 0), 0) + (civ.legacy.includes('legacy_' + b) ? 0.1 : 0);
    const eraM = 1 + (this.era - 1) * 0.25;
    for (const n of members) {
      const s = 0.6 + n.skill;
      switch (n.job) {
        case 'farmer': civ.stock.food = (civ.stock.food ?? 0) + 0.55 * s * eff('food') * eraM * this.seasonYield(g); break;
        case 'gatherer': {
          civ.stock.wood = (civ.stock.wood ?? 0) + 0.35 * s; civ.stock.fiber = (civ.stock.fiber ?? 0) + 0.25 * s; civ.stock.food = (civ.stock.food ?? 0) + 0.15 * s;
          civ.stock.stone = (civ.stock.stone ?? 0) + 0.2 * s; civ.stock.flint = (civ.stock.flint ?? 0) + 0.06 * s;
          if (this.rng.chance(0.04)) this.depleteNear(g, civ); break; // real resource depletion around the settlement
        }
        case 'hunter': civ.stock.food = (civ.stock.food ?? 0) + 0.45 * s; civ.stock.hide = (civ.stock.hide ?? 0) + 0.08 * s; civ.stock.bone = (civ.stock.bone ?? 0) + 0.06 * s; break;
        case 'scholar': civ.research += 1.0 * s * eff('research') * eraM; break;
        case 'crafter': if ((civ.stock.flint ?? 0) > 1 && (civ.stock.wood ?? 0) > 1) { civ.stock.flint -= 0.1; civ.stock.wood -= 0.1; civ.stock.weapons = (civ.stock.weapons ?? 0) + 0.12 * s * eff('build'); } break;
        case 'soldier': n.skill = Math.min(1.5, n.skill + 0.002); break;
        case 'trader': civ.stock.food = (civ.stock.food ?? 0) + 0.1 * eff('trade'); civ.research += 0.08 * eff('trade'); this.trade(civ); break;
        case 'tamer': if (this.rng.chance(0.012 * eff('beasts'))) { civ.beasts++; if (this.rng.chance(0.2)) this.history.record(g, 'tame', `The ${civ.name} tamed another war beast.`); } break;
        case 'builder': this.buildStep(g, civ); break;
        default: break;
      }
    }
    // research
    if (!civ.researching || civ.techs.includes(civ.researching)) civ.researching = this.pickTech(g, civ);
    const t = civ.researching ? techById.get(civ.researching) : null;
    if (t && civ.research >= t.cost && t.res.every(([id, k]) => (civ.stock[ITEMS.get(id)?.food ? 'food' : id] ?? 0) >= k * 0.5) && (!t.building || civ.buildings.some((b) => b.kind === t.building) || civ.stock.wood > 30)) {
      civ.research -= t.cost;
      for (const [id, k] of t.res) { const key = ITEMS.get(id)?.food ? 'food' : id; civ.stock[key] = Math.max(0, (civ.stock[key] ?? 0) - k * 0.5); }
      civ.techs.push(t.id); civ.researching = null;
      this.history.record(g, 'tech', `The ${civ.name} discovered ${t.name}.`);
      if (civ.id === 0) g.log('tech', `Your clan discovered ${t.name}! ${t.desc}`, { important: true });
    }
  }

  seasonYield(g: Game) { return [1, 1.3, 0.9, 0.35][g.calendar().season]; }

  assignJobs(g: Game, civ: Civ, members: Npc[]) {
    const pr = this.priorities(g, civ);
    const adults = members.filter((n) => this.ageYears(g, n) >= 3 && this.ageYears(g, n) < 60);
    for (const n of members) { const a = this.ageYears(g, n); n.job = a < 3 ? 'child' : a >= 60 ? 'elder' : n.job; }
    const weights: [Job, number][] = [
      ['farmer', pr.food * 1.2], ['gatherer', 0.9 + pr.build * 0.4], ['hunter', pr.food * 0.6 + 0.2], ['builder', pr.build * 0.6], ['crafter', pr.military * 0.4 + 0.2],
      ['soldier', pr.military * 1.1], ['scholar', pr.research * 0.9], ['trader', pr.trade * 0.5], ['tamer', pr.beasts * 0.6],
    ];
    const tot = weights.reduce((t, [, w]) => t + w, 0);
    const want = new Map(weights.map(([j, w]) => [j, Math.round(adults.length * w / tot)]));
    // keep experienced workers where they are (careers), move the rest
    const counts = new Map<Job, number>();
    const pool: Npc[] = [];
    for (const n of adults.sort((a, b) => b.skill - a.skill)) {
      const c = counts.get(n.job) ?? 0;
      if (c < (want.get(n.job) ?? 0)) counts.set(n.job, c + 1); else pool.push(n);
    }
    for (const n of pool) {
      let best: Job = 'gatherer', gap = -1e9;
      for (const [j] of weights) { const d = (want.get(j) ?? 0) - (counts.get(j) ?? 0); if (d > gap) { gap = d; best = j; } }
      if (n.job !== best) { n.memory.push(`Day ${Math.floor(g.day)}: became a ${best}`); if (n.memory.length > 6) n.memory.shift(); n.skill *= 0.7; }
      n.job = best; counts.set(best, (counts.get(best) ?? 0) + 1);
    }
    civ.soldiers = adults.filter((n) => n.job === 'soldier').length;
  }

  pickTech(g: Game, civ: Civ): string | null {
    const pr = civ.memory.lastPriorities;
    const branchW: Record<TechBranch, number> = {
      agriculture: pr.food ?? 1, warfare: pr.military ?? 1, medicine: (pr.growth ?? 1) * 0.6, domestication: pr.beasts ?? 1, construction: pr.build ?? 1,
      manufacturing: ((pr.military ?? 1) + (pr.build ?? 1)) * 0.5, transport: 0.6, economy: pr.trade ?? 1, science: (pr.research ?? 1),
    };
    const avail = TECHS.filter((t) => t.era <= this.era && !civ.techs.includes(t.id) && t.req.every((r) => civ.techs.includes(r)));
    if (!avail.length) return null;
    let best = avail[0], bs = -1;
    for (const t of avail) { const s = branchW[t.branch] / Math.sqrt(t.cost) * (0.85 + this.rng.next() * 0.3); if (s > bs) { bs = s; best = t; } }
    void g;
    return best.id;
  }

  buildStep(g: Game, civ: Civ) {
    if (!this.rng.chance(0.15)) return;
    const pop = this.pop(civ);
    const want: [string, number, [string, number][]][] = [];
    const count = (k: string) => civ.buildings.filter((b) => b.kind === k).length;
    if (this.housing(civ) < pop) want.push(['hut', 3, [['wood', 12], ['hide', 3]]]);
    if (!count('workbench')) want.push(['workbench', 2, [['wood', 6]]]);
    if (count('crop') < Math.min(12, pop) && (civ.techs.includes('cultivation') || civ.personality.growth > 1.5)) want.push(['crop', 2, [['wood', 1]]]);
    if (count('watchtower') < Math.ceil(civ.personality.military) && civ.techs.includes('palisade')) want.push(['watchtower', 2, [['wood', 20], ['stone', 8]]]);
    if (count('kiln') < 1 && civ.techs.includes('pottery')) want.push(['kiln', 1, [['stone', 6]]]);
    if (count('stall') < 1 && civ.personality.economy > 1.5) want.push(['stall', 1, [['wood', 6], ['hide', 2]]]);
    if (count('longhouse') < 1 && pop > 14) want.push(['longhouse', 1, [['wood', 30]]]);
    if (count('fence') < 10 && civ.beasts > 0) want.push(['fence', 1, [['wood', 2]]]);
    if (count('torch') < 6) want.push(['torch', 1, [['wood', 1]]]);
    want.sort((a, b) => b[1] - a[1]);
    for (const [kind, , cost] of want) {
      if (!cost.every(([id, n]) => (civ.stock[id] ?? 0) >= n)) continue;
      // find a free spot on rings around the home
      for (let tries = 0; tries < 10; tries++) {
        const ring = kind === 'crop' ? 5 + this.rng.int(3) : kind === 'watchtower' || kind === 'fence' ? 7 + this.rng.int(2) : 2 + this.rng.int(5);
        const a = this.rng.next() * Math.PI * 2;
        const ox = Math.round(Math.cos(a) * ring), oy = Math.round(Math.sin(a) * ring);
        if (kind === 'crop') {
          const x = Math.floor(civ.home[0] + ox), y = Math.floor(civ.home[1] + oy);
          const w = g.world; if (!w.inside(x, y)) continue;
          const z = w.groundAt(x, y);
          if (Math.abs(z + 1 - civ.home[2]) > 2 || w.liquid(x, y, z + 1) || w.decorAt(x, y, z + 1) && DECOR[w.decorAt(x, y, z + 1)].tags) continue;
          w.set(x, y, z, bid('farmland'));
          const crop = this.rng.pick(['grain', 'tuber', 'berry']);
          w.setDecor(x, y, z + 1, did(`crop_${crop}_${1 + this.rng.int(3)}`));
          civ.buildings.push({ kind: 'crop', x, y, z: z + 1, hp: 10 });
          for (const [id, n] of cost) civ.stock[id] -= n;
          return;
        }
        if (this.buildAt(g, civ, kind, ox, oy)) { for (const [id, n] of cost) civ.stock[id] -= n; if (kind === 'hut' || kind === 'watchtower' || kind === 'longhouse') this.history.record(g, 'building', `The ${civ.name} built a ${DECOR[did(kind)].label.toLowerCase()}.`); return; }
      }
    }
  }

  depleteNear(g: Game, civ: Civ) {
    const w = g.world;
    for (let k = 0; k < 6; k++) {
      const x = Math.floor(civ.home[0] + (this.rng.next() - 0.5) * 30), y = Math.floor(civ.home[1] + (this.rng.next() - 0.5) * 30);
      if (!w.inside(x, y)) continue;
      const z = w.surface(x, y) + 1;
      const d = w.decorAt(x, y, z);
      if (d && DECOR[d].tall && DECOR[d].harvest?.tool === 'axe' && !DECOR[d].tags) { w.setDecor(x, y, z, did('stump')); g.growth.set(w.cell(x, y, z), g.day); return; }
    }
  }

  trade(civ: Civ) {
    // economy clans trade surplus for what they lack with friendly neighbours
    const partner = this.civs.find((o) => o.alive && o.id !== civ.id && civ.relations[o.id] > 10);
    if (!partner) return;
    for (const k of ['food', 'wood', 'flint', 'hide', 'stone']) {
      if ((civ.stock[k] ?? 0) > 40 && (partner.stock[k] ?? 0) < 15) { civ.stock[k] -= 3; partner.stock[k] = (partner.stock[k] ?? 0) + 3; civ.research += 0.3; civ.relations[partner.id] = Math.min(100, civ.relations[partner.id] + 0.2); partner.relations[civ.id] = Math.min(100, partner.relations[civ.id] + 0.3); }
    }
  }

  daily(g: Game) {
    for (const civ of this.civs) if (civ.alive) {
      const members = this.npcs.filter((n) => n.alive && n.civ === civ.id);
      // eat
      const need = members.length * 1.2;
      const have = civ.stock.food ?? 0;
      civ.stock.food = Math.max(0, have - need);
      const starving = have < need;
      for (const n of members) {
        n.hunger = starving ? Math.max(0, n.hunger - 30) : 100;
        n.mood = Math.max(0, Math.min(100, n.mood + (starving ? -12 : 3) + (this.housing(civ) >= members.length ? 2 : -4)));
        const age = this.ageYears(g, n);
        if ((n.hunger <= 0 && this.rng.chance(0.3)) || (age > 55 && this.rng.chance((age - 55) * 0.01))) this.death(g, n, n.hunger <= 0 ? 'starvation' : 'old age');
        if (age >= 3 && n.job === 'child') { n.job = 'gatherer'; n.skill = 0.25; }
      }
      // families and births
      const singles = members.filter((n) => !n.partner && this.ageYears(g, n) >= 4 && this.ageYears(g, n) < 45);
      for (const a of singles) { if (a.partner) continue; const b = singles.find((o) => o !== a && !o.partner && o.sex !== a.sex); if (b && this.rng.chance(0.1)) { a.partner = b.id; b.partner = a.id; } }
      const growthEff = 1 + civ.techs.reduce((t, id) => t + (techById.get(id)?.effect.growth ?? 0), 0);
      for (const mom of members.filter((n) => n.sex === 0 && n.partner && this.ageYears(g, n) < 40)) {
        if (!starving && (civ.stock.food ?? 0) > members.length * 4 && this.housing(civ) + 2 > members.length && this.rng.chance(0.07 * civ.personality.growth * growthEff * (civ.id === 0 ? 0.8 : 1))) {
          const dad = this.npcs.find((n) => n.id === mom.partner) ?? null;
          const baby = this.birth(g, civ, mom, dad, 0);
          if (civ.id === 0) g.log('birth', `${baby.name} was born to ${mom.name}.`);
        }
      }
      // migration: unhappy villagers may leave for a better-fed clan
      for (const n of members) if (n.mood < 15 && this.rng.chance(0.08)) {
        const better = this.civs.filter((o) => o.alive && o.id !== civ.id && (o.stock.food ?? 0) > this.pop(o) * 8 && o.relations[civ.id] > -40)[0];
        if (better) { n.civ = better.id; n.mood = 50; n.memory.push(`Left the ${civ.name} for the ${better.name}`); this.history.record(g, 'migration', `${n.name} left the ${civ.name} to join the ${better.name}.`); }
      }
      // scouting: intel about others (imperfect, never omniscient)
      for (const o of this.civs) if (o.id !== civ.id && o.alive) {
        const d = Math.hypot(o.home[0] - civ.home[0], o.home[1] - civ.home[1]);
        const scoutChance = 0.15 + (civ.personality.military * 0.08) + (civ.relations[o.id] > 20 ? 0.3 : 0) - d / 600;
        if (this.rng.chance(Math.max(0.05, scoutChance))) {
          const noise = () => 0.75 + this.rng.next() * 0.5;
          civ.intel[o.id] = { army: this.armyPower(g, o) * noise(), tech: o.techs.length * noise(), pop: this.pop(o) * noise(), seen: Math.floor(g.day) };
        }
        // relations drift: rivalry between military clans, friendship through trade
        civ.relations[o.id] = Math.max(-100, Math.min(100, civ.relations[o.id] + (civ.personality.military > 1.5 ? -0.6 : 0.1) + (civ.personality.economy > 1.5 ? 0.4 : 0)));
      }
      // adapt strategy to observed human strategy (the AI learns from what it sees, between cycles too)
      if (civ.id !== 0) {
        const hum = civ.intel[0];
        if (hum.seen >= 0 && hum.army > this.armyPower(g, civ) * 1.3) civ.personality.military = Math.min(3, civ.personality.military + 0.02);
        if (hum.tech > civ.techs.length + 2) civ.personality.tech = Math.min(3, civ.personality.tech + 0.02);
      }
    }
    this.makeQuests(g);
    this.civs[0].morale = Math.max(0, Math.min(100, this.civs[0].morale + ((this.civs[0].stock.food ?? 0) > this.pop(this.civs[0]) * 5 ? 1 : -2)));
  }

  death(g: Game, n: Npc, cause: string) {
    n.alive = false; n.body = null;
    if (n.partner) { const p = this.npcs.find((o) => o.id === n.partner); if (p) { p.partner = null; p.mood -= 30; p.memory.push(`Mourned ${n.name}`); } }
    if (n.famous || n.civ === 0) this.history.record(g, 'death', `${n.name} of the ${this.civs[n.civ].name} died of ${cause}.`);
  }
  collapse(g: Game, civ: Civ, why: string) {
    if (!civ.alive) return;
    civ.alive = false;
    this.history.record(g, 'collapse', `The ${civ.name} collapsed: ${why}.`);
    g.log('history', `The ${civ.name} have fallen (${why}).`, { important: true });
  }

  pop(civ: Civ) { return this.npcs.reduce((t, n) => t + (n.alive && n.civ === civ.id ? 1 : 0), 0); }
  housing(civ: Civ) { return 6 + civ.buildings.reduce((t, b) => t + (b.kind === 'hut' ? 4 : b.kind === 'longhouse' ? 10 : 0), 0); }
  ageYears(g: Game, n: Npc) { return (g.day - n.born) / g.daysPerYear; }

  armyPower(g: Game, civ: Civ): number {
    const eff = 1 + civ.techs.reduce((t, id) => t + (techById.get(id)?.effect.army ?? 0), 0);
    const def = 1 + civ.techs.reduce((t, id) => t + (techById.get(id)?.effect.defense ?? 0), 0);
    const weapons = Math.min(civ.soldiers, civ.stock.weapons ?? 0);
    let p = (civ.soldiers * 8 + weapons * 4 + civ.beasts * 18 + this.pop(civ) * 1.5) * eff * (ERAS[this.era - 1]?.warMult ?? 1) + civ.buildings.filter((b) => b.kind === 'watchtower').length * 15 * def;
    if (civ.id === 0) {
      for (const pl of g.players.values()) {
        let lv = 0; for (const s of Object.keys(pl.prog.xp)) lv += pl.prog.skillLevel(s as never);
        const gear = g.defense(pl) * 3 + (g.heldItem(pl)?.weapon?.dmg ?? 3) * 2;
        p += 8 + lv * 1.5 + gear * 0.5;
      }
      p += g.creatures.filter((c) => c.tamedBy && c.hp > 0).reduce((t, c) => t + c.sp.dmg * 2 + c.sp.hp / 20, 0);
    }
    return p * (0.6 + civ.morale / 250);
  }

  // ------------------------------------------------------------------ quests from real needs
  makeQuests(g: Game) {
    const civ = this.civs[0];
    this.quests = this.quests.filter((q) => !q.done || g.day - (q as { doneDay?: number }).doneDay! < 2);
    const open = this.quests.filter((q) => !q.done);
    if (open.length >= 4) return;
    const members = this.npcs.filter((n) => n.alive && n.civ === 0 && n.job !== 'child');
    if (!members.length) return;
    const giver = this.rng.pick(members);
    const pop = this.pop(civ);
    if ((civ.stock.food ?? 0) < pop * 6 && !open.some((q) => q.reason === 'food')) {
      const it = this.rng.pick(['cooked_meat', 'bread', 'baked_tuber', 'berries']);
      this.quests.push({ id: this.nextQuest++, civ: 0, giver: giver.id, kind: 'deliver', item: it, n: it === 'berries' ? 15 : 5, text: `${giver.name}: “The stores are nearly empty — ${pop} mouths and ${Math.floor(civ.stock.food ?? 0)} days of food. Bring ${ITEMS.get(it)!.name}.”`, reward: [['kibble', 4], ['seed_berry', 2]], favor: 10, done: false, reason: 'food' });
    }
    if (this.housing(civ) < pop + 1 && !open.some((q) => q.reason === 'housing')) this.quests.push({ id: this.nextQuest++, civ: 0, giver: giver.id, kind: 'build', target: 'hut', text: `${giver.name}: “My family sleeps in the rain. Could you raise a hut near the fire?”`, reward: [['leather', 4], ['amber', 1]], favor: 15, done: false, reason: 'housing' });
    const predator = g.creatures.find((c) => c.hp > 0 && c.sp.temper === 'aggressive' && !c.sp.boss && Math.hypot(c.x - civ.home[0], c.y - civ.home[1]) < 25);
    if (predator && !open.some((q) => q.reason === 'threat')) this.quests.push({ id: this.nextQuest++, civ: 0, giver: giver.id, kind: 'hunt', target: predator.sp.id, n: 1, text: `${giver.name}: “A ${predator.sp.name} prowls near the camp. It took a goat last night. Please, drive it off.”`, reward: [['bone_blade', 1], ['cooked_meat', 3]], favor: 20, done: false, reason: 'threat' });
    if (civ.researching && !open.some((q) => q.reason === 'research')) {
      const t = techById.get(civ.researching)!;
      const [id, n] = t.res[0];
      this.quests.push({ id: this.nextQuest++, civ: 0, giver: giver.id, kind: 'deliver', item: id, n, text: `${giver.name}: “The elders study ${t.name}. They need ${n} ${ITEMS.get(id)?.name ?? id}.”`, reward: [['relic_shard', 1]], favor: 12, done: false, reason: 'research' });
    }
    const unseen = g.world.meta.pois.find((p) => p.kind === 'ruin' && ![...g.players.values()].some((pl) => pl.prog.feats['ruin_' + p.name]));
    if (unseen && !open.some((q) => q.reason === 'explore')) this.quests.push({ id: this.nextQuest++, civ: 0, giver: giver.id, kind: 'explore', target: unseen.name, text: `${giver.name}: “My grandmother spoke of ${unseen.name}, to the ${dirWord(unseen.x - civ.home[0], unseen.y - civ.home[1])}. Will you read its glyphs?”`, reward: [['treasure_map', 1]], favor: 10, done: false, reason: 'explore' });
  }
  completeQuest(g: Game, p: Player, q: Quest, n: number) {
    if (q.n) { q.n -= n; if (q.n > 0) return; }
    q.done = true; (q as { doneDay?: number }).doneDay = g.day;
    for (const [id, k] of q.reward) add(p.inv, id, k);
    const giver = this.npcs.find((x) => x.id === q.giver);
    if (giver) { giver.opinion[p.id] = (giver.opinion[p.id] ?? 0) + q.favor; giver.memory.push(`${p.name} helped me`); }
    this.civs[0].morale = Math.min(100, this.civs[0].morale + 4);
    p.prog.gain('leading', q.favor, g, p);
    g.log('quest', `${p.name} completed: ${q.text.split('”')[0].split('“')[1] ?? 'a request'}`, { who: p.name });
    g.fx.push({ kind: 'quest', x: p.x, y: p.y, z: p.z + 2, t: g.t, data: { to: p.id, text: 'Quest complete!' } });
  }
  checkQuestEvents(g: Game, p: Player) {
    for (const q of this.quests) if (!q.done && q.kind === 'explore' && p.prog.feats['ruin_' + q.target]) this.completeQuest(g, p, q, 1);
  }

  /** Dialogue from real state: personality, needs, memories, opinions, civ situation. */
  dialogue(g: Game, npcId: number, p: Player): string[] {
    const n = this.npcs.find((x) => x.id === npcId); if (!n) return [];
    const civ = this.civs[n.civ];
    const op = n.opinion[p.id] ?? 0;
    const lines: string[] = [];
    const greet = n.civ !== p.civ ? (civ.relations[p.civ] < -30 ? 'You are not welcome here, outsider.' : `Greetings from the ${civ.name}.`) : op > 30 ? `${p.name}! Good to see you, friend.` : op < -10 ? 'Hm. What do you want?' : `Hello, ${p.title ?? 'survivor'}.`;
    lines.push(greet);
    const days = Math.floor(this.warCountdownDays(g));
    if (n.hunger < 40) lines.push('My belly aches. The stores are thin this season.');
    else if (n.traits.includes('greedy') && (civ.stock.food ?? 0) > 50) lines.push('We have food to spare — I could trade, for the right price.');
    if (days > 0 && days < g.daysPerYear) lines.push(n.job === 'soldier' ? `${days} days until the Great War. I sharpen my spear every night.` : `They say the Great War comes in ${days} days. Will we be ready?`);
    if (n.memory.length) lines.push(`(${n.memory[n.memory.length - 1]}.)`);
    lines.push(`I work as a ${n.job}. Someday I want to ${n.ambition}.`);
    const q = this.quests.find((x) => x.giver === n.id && !x.done);
    if (q) lines.push(q.text.split(': ').slice(1).join(': '));
    n.opinion[p.id] = op + 1;
    return lines;
  }

  // ------------------------------------------------------------------ embodied villagers near players
  stepBodies(g: Game, dt: number) {
    const players = [...g.players.values()].filter((p) => p.online);
    if (!players.length) return;
    const hour = g.calendar().hour;
    for (const civ of this.civs) {
      if (!civ.alive) continue;
      const near = players.some((p) => Math.hypot(p.x - civ.home[0], p.y - civ.home[1]) < 45);
      const members = this.npcs.filter((n) => n.alive && n.civ === civ.id);
      let shown = 0;
      for (const n of members) {
        if (!near || shown >= 14 || hour < 5.5 || hour > 21.5) { if (n.body && !n.body.hostile) n.body = null; if (!n.body) continue; }
        if (!n.body) {
          const a = this.rng.next() * Math.PI * 2;
          const x = civ.home[0] + 0.5 + Math.cos(a) * 3, y = civ.home[1] + 0.5 + Math.sin(a) * 3;
          n.body = { x, y, z: g.world.groundAt(Math.floor(x), Math.floor(y)) + 1, face: a, anim: 'idle', animT: 0, goal: null, task: 'idle', hp: 40, hostile: false, atk: 0 };
        }
        shown++;
        this.stepBody(g, civ, n, dt, players);
      }
    }
  }

  stepBody(g: Game, civ: Civ, n: Npc, dt: number, players: Player[]) {
    const b = n.body!;
    b.atk = Math.max(0, b.atk - dt);
    // under attack: fighters engage raiders, everyone else runs to the hearth
    if (!b.hostile) {
      let foe: Npc | null = null, fd = 12;
      for (const o of this.npcs) if (o.body?.hostile && o.alive && o.civ !== n.civ) { const d = Math.hypot(o.body.x - b.x, o.body.y - b.y); if (d < fd) { fd = d; foe = o; } }
      if (foe) {
        const fb = foe.body!;
        if (n.job === 'soldier' || n.job === 'hunter' || (n.job !== 'child' && n.job !== 'elder' && n.traits.includes('brave'))) {
          b.face = Math.atan2(fb.y - b.y, fb.x - b.x);
          if (fd > 1.2) this.walk(g, b, b.face, 2.4, dt);
          else if (b.atk <= 0) {
            b.atk = 1.1; b.anim = 'attack'; b.animT = g.t;
            fb.hp -= 5 * (0.6 + n.skill) * (ERAS[this.era - 1]?.warMult ?? 1);
            g.fx.push({ kind: 'dmg', x: fb.x, y: fb.y, z: fb.z + 2, t: g.t, data: Math.round(5 * (0.6 + n.skill)) });
            if (fb.hp <= 0) { this.death(g, foe, `defending ${civ.name}`); n.kills++; this.civs[foe.civ].soldiers = Math.max(0, this.civs[foe.civ].soldiers - 1); if (this.war?.active) this.civs[foe.civ].warScore -= 3; if (n.kills >= 3 && !n.famous) { n.famous = true; this.history.record(g, 'hero', `${n.name} became a hero of the ${civ.name}, felling ${n.kills} raiders.`); } }
          }
          return;
        }
        const hx = civ.home[0] + 0.5, hy = civ.home[1] + 0.5;
        if (Math.hypot(hx - b.x, hy - b.y) > 1.5) { b.face = Math.atan2(hy - b.y, hx - b.x); this.walk(g, b, b.face, 2.6, dt); }
        else b.anim = 'idle';
        return;
      }
    }
    // hostile raiders (Great War) hunt players and clan villagers
    if (b.hostile) {
      if (g.t - (b.since ?? g.t) > g.cfg.dayLengthSec / 12) { n.body = null; return; } // the war party falls back
      let tgt: { x: number; y: number } | null = null, td = 1e9, victim: Npc | null = null;
      for (const p of players) { const d = Math.hypot(p.x - b.x, p.y - b.y); if (p.hp > 0 && !p.buffs.spawnShield && d < td) { td = d; tgt = p; } }
      for (const o of this.npcs) if (o.body && !o.body.hostile && o.alive && o.civ !== n.civ) { const d = Math.hypot(o.body.x - b.x, o.body.y - b.y); if (d < td) { td = d; tgt = o.body; victim = o; } }
      if (tgt) {
        b.face = Math.atan2(tgt.y - b.y, tgt.x - b.x);
        if (td > 1.2) { this.walk(g, b, b.face, 2.6, dt); }
        else if (b.atk <= 0) {
          b.atk = 1.2; b.anim = 'attack'; b.animT = g.t;
          const dmg = 7 * (ERAS[this.era - 1]?.warMult ?? 1);
          if (victim) { const vb = victim.body!; vb.hp -= dmg; g.fx.push({ kind: 'dmg', x: vb.x, y: vb.y, z: vb.z + 2, t: g.t, data: Math.round(dmg) }); if (vb.hp <= 0) { this.death(g, victim, `an ${this.civs[n.civ].adj} raid`); g.log('war', `${victim.name} fell defending the camp.`, { important: true }); } }
          else { const p = tgt as Player; setTimeout0(() => { if (Math.hypot(p.x - b.x, p.y - b.y) < 1.8) g.damagePlayer(p, dmg, 'attack', b); }); }
        }
      }
      return;
    }
    if (!b.goal || Math.hypot(b.goal[0] - b.x, b.goal[1] - b.y) < 0.4) {
      if (b.goal) { b.task = n.job; b.anim = n.job === 'builder' || n.job === 'farmer' || n.job === 'gatherer' || n.job === 'crafter' ? 'attack' : 'idle'; b.animT = g.t; }
      if (this.rng.chance(0.02) || !b.goal) {
        // pick a work spot for the job: fields, forest edge, workbench, fire, or patrol ring for soldiers
        const spot = this.jobSpot(civ, n);
        b.goal = spot; b.task = 'walk'; b.path = undefined;
      }
    } else {
      // follow A* waypoints toward the goal (planned once per goal)
      if (!b.path) b.path = findPath(g.world, b.x, b.y, b.goal[0], b.goal[1]) ?? [];
      while (b.path.length && Math.hypot(b.path[0][0] - b.x, b.path[0][1] - b.y) < 0.35) b.path.shift();
      const wp = b.path[0] ?? b.goal;
      b.face = Math.atan2(wp[1] - b.y, wp[0] - b.x); this.walk(g, b, b.face, n.job === 'child' ? 2.2 : 1.7, dt);
    }
    if (b.anim === 'attack' && g.t - b.animT > 0.8) { b.animT = g.t; if (n.job === 'gatherer' && this.rng.chance(0.08)) this.gatherAt(g, civ, b); }
  }

  jobSpot(civ: Civ, n: Npc): [number, number] {
    const [hx, hy] = civ.home;
    const find = (k: string) => { const bs = civ.buildings.filter((b) => b.kind === k); return bs.length ? this.rng.pick(bs) : null; };
    const r = this.rng;
    const t = n.job === 'farmer' ? find('crop') : n.job === 'crafter' || n.job === 'builder' ? find('workbench') ?? find('hut') : n.job === 'scholar' ? find('totem') : n.job === 'trader' ? find('stall') ?? find('campfire') : null;
    if (t) return [t.x + 0.5 + (r.next() - 0.5) * 1.4, t.y + 1.3];
    if (n.job === 'soldier') { const a = r.next() * Math.PI * 2; return [hx + 0.5 + Math.cos(a) * 7, hy + 0.5 + Math.sin(a) * 7]; }
    if (n.job === 'gatherer' || n.job === 'hunter') { const a = r.next() * Math.PI * 2; return [hx + 0.5 + Math.cos(a) * 10, hy + 0.5 + Math.sin(a) * 10]; }
    return [hx + 0.5 + (r.next() - 0.5) * 6, hy + 0.5 + (r.next() - 0.5) * 6];
  }

  walk(g: Game, b: NonNullable<Npc['body']>, a: number, sp: number, dt: number) {
    const ox = b.x, oy = b.y;
    const e = { x: b.x, y: b.y, z: b.z, onGround: true };
    g.moveBody(e, Math.cos(a) * sp * dt, Math.sin(a) * sp * dt, 0.25, true);
    b.x = e.x; b.y = e.y; b.z = e.z;
    const fl = g.floorUnder(b.x, b.y, b.z, 0.2); b.z = b.z > fl ? Math.max(fl, b.z - 8 * dt) : fl;
    if (g.world.liquid(Math.floor(b.x), Math.floor(b.y), Math.floor(b.z))) { b.x = ox; b.y = oy; b.goal = null; }
    if (Math.hypot(b.x - ox, b.y - oy) < sp * dt * 0.2) { b.goal = null; b.path = undefined; }
    b.anim = 'walk';
  }

  gatherAt(g: Game, civ: Civ, b: NonNullable<Npc['body']>) {
    const w = g.world;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = Math.floor(b.x) + dx, y = Math.floor(b.y) + dy, z = w.surface(x, y) + 1;
      const d = w.decorAt(x, y, z);
      if (d && DECOR[d].harvest && !DECOR[d].tags && !DECOR[d].crop && DECOR[d].name !== 'stump') {
        const def = DECOR[d];
        for (const [id, a] of def.harvest!.drops) civ.stock[id] = (civ.stock[id] ?? 0) + a;
        w.setDecor(x, y, z, def.harvest!.becomes ? did(def.harvest!.becomes) : 0);
        g.fx.push({ kind: def.tall ? 'fell' : 'pop', x, y, z, t: g.t });
        return;
      }
    }
  }

  /** Players hitting villagers / raiders (melee). */
  hitNpcs(g: Game, p: Player, face: number, reach: number, dmg: number): number {
    let hits = 0;
    for (const n of this.npcs) {
      const b = n.body; if (!b || !n.alive) continue;
      if (!b.hostile && n.civ === p.civ) continue;
      const d = Math.hypot(b.x - p.x, b.y - p.y); if (d > reach + 0.3) continue;
      let da = Math.atan2(b.y - p.y, b.x - p.x) - face; da = Math.atan2(Math.sin(da), Math.cos(da)); if (Math.abs(da) > 1) continue;
      b.hp -= dmg; hits++;
      g.fx.push({ kind: 'dmg', x: b.x, y: b.y, z: b.z + 2, t: g.t, data: Math.round(dmg) });
      if (!b.hostile) { this.civs[n.civ].relations[p.civ] -= 10; n.opinion[p.id] = (n.opinion[p.id] ?? 0) - 30; }
      if (b.hp <= 0) {
        this.death(g, n, `battle with ${p.name}`);
        const civ = this.civs[n.civ]; civ.soldiers = Math.max(0, civ.soldiers - 1); civ.morale = Math.max(0, civ.morale - 2);
        p.prog.gain('combat', 15, g, p);
        if (this.war?.active) civ.warScore -= 3;
      }
    }
    return hits;
  }

  // ------------------------------------------------------------------ the Great War
  startWar(g: Game) {
    this.war = { active: true, start: g.day, end: g.day + this.warDays, battles: [], eliminated: [] };
    for (const c of this.civs) c.warScore = c.alive ? this.armyPower(g, c) : 0;
    this.history.record(g, 'war', `The Great War of cycle ${this.cycle} began. Every clan marched.`);
    g.log('war', '⚔ THE GREAT WAR HAS BEGUN! Defend Riverstone and break the rival clans.', { important: true });
  }

  warHour(g: Game) {
    const w = this.war!;
    const alive = this.civs.filter((c) => c.alive && !w.eliminated.includes(c.id));
    if (g.day >= w.end || alive.length <= 1) { this.endWar(g, alive); return; }
    // each clan picks a target: opportunistic (weakest by intel) or vengeful (most hated); humans are a favourite target
    for (const a of alive) {
      if (a.id === 0) continue;
      if (!this.rng.chance(0.35)) continue;
      const opts = alive.filter((o) => o.id !== a.id);
      let best = opts[0], bs = -1e9;
      for (const o of opts) {
        const s = -a.relations[o.id] * 0.02 + 10 / Math.max(1, a.intel[o.id].army || 10) + (o.id === 0 ? 0.6 : 0) + a.personality.military * 0.2 + this.rng.next() * 0.4;
        if (s > bs) { bs = s; best = o; }
      }
      this.battle(g, a, best);
    }
    // humanity's AI soldiers counter-attack when strong
    const hum = this.civs[0];
    if (hum.alive && this.rng.chance(0.25)) {
      const weakest = alive.filter((c) => c.id !== 0).sort((x, y) => x.warScore - y.warScore)[0];
      if (weakest) this.battle(g, hum, weakest);
    }
    for (const c of alive) if (c.warScore <= 0 || (c.soldiers <= 0 && c.morale <= 5)) { w.eliminated.push(c.id); this.history.record(g, 'war', `The ${c.name} were broken in the Great War.`); g.log('war', `The ${c.name} have been broken!`, { important: true }); }
  }

  battle(g: Game, a: Civ, d: Civ) {
    const pa = this.armyPower(g, a) * (0.8 + this.rng.next() * 0.4);
    const pd = this.armyPower(g, d) * (0.8 + this.rng.next() * 0.4) * (1.15 + d.techs.reduce((t, id) => t + (techById.get(id)?.effect.defense ?? 0), 0) * 0.3);
    const ratio = pa / Math.max(1, pa + pd);
    const lossA = Math.round((1 - ratio) * 3 * this.rng.next()), lossD = Math.round(ratio * 3 * this.rng.next());
    this.casualties(g, a, lossA); this.casualties(g, d, lossD);
    a.warScore += (ratio - 0.5) * 20; d.warScore -= (ratio - 0.5) * 20;
    a.morale = Math.max(0, Math.min(100, a.morale + (ratio - 0.5) * 12)); d.morale = Math.max(0, Math.min(100, d.morale - (ratio - 0.5) * 12));
    a.relations[d.id] -= 5; d.relations[a.id] -= 8;
    const text = `${a.adj} warriors ${ratio > 0.55 ? 'routed' : ratio < 0.45 ? 'were repulsed by' : 'clashed with'} the ${d.name}.`;
    this.war!.battles.push({ day: Math.floor(g.day), a: a.id, b: d.id, text });
    if (d.id === 0 || a.id === 0) g.log('war', text, { important: false });
    // physical raid on the human camp: real enemies the players can fight
    if (d.id === 0) this.raid(g, a, 2 + Math.round(a.personality.military));
  }
  casualties(g: Game, c: Civ, n: number) {
    for (let i = 0; i < n; i++) { const s = this.npcs.find((x) => x.alive && x.civ === c.id && x.job === 'soldier'); if (s) this.death(g, s, 'the Great War'); c.soldiers = Math.max(0, c.soldiers - 1); }
  }
  raid(g: Game, from: Civ, n: number) {
    const home = this.civs[0].home;
    const present = this.npcs.filter((x) => x.body?.hostile && x.alive).length;
    // war parties are real soldiers who march over; never more than six at the camp at once
    const soldiers = this.npcs.filter((x) => x.alive && x.civ === from.id && x.job === 'soldier' && !x.body?.hostile);
    const size = Math.min(n, soldiers.length, 6 - present);
    if (size <= 0) return;
    const a = Math.atan2(from.home[1] - home[1], from.home[0] - home[0]);
    for (let i = 0; i < size; i++) {
      const s = soldiers[i];
      const x = home[0] + Math.cos(a) * 14 + (this.rng.next() - 0.5) * 4, y = home[1] + Math.sin(a) * 14 + (this.rng.next() - 0.5) * 4;
      if (!g.world.inside(Math.floor(x), Math.floor(y))) continue;
      s.body = { x, y, z: g.world.groundAt(Math.floor(x), Math.floor(y)) + 1, face: a + Math.PI, anim: 'walk', animT: g.t, goal: null, task: 'raid', hp: 24 * (ERAS[this.era - 1]?.warMult ?? 1), hostile: true, atk: 0, since: g.t };
    }
    g.log('war', `${/^[AEIOU]/.test(from.adj) ? 'An' : 'A'} ${from.adj} war party is attacking Riverstone!`, { important: true });
  }
  endWar(g: Game, standing: Civ[]) {
    const w = this.war!; w.active = false;
    const ranking = standing.sort((x, y) => y.warScore - x.warScore);
    const winner = ranking[0] ?? this.civs[0];
    for (const c of this.civs) c.memory.wars.push({ cycle: this.cycle, won: c === winner, cause: this.armyPower(g, c) < this.armyPower(g, winner) * 0.6 ? 'army' : 'tech' });
    for (const n of this.npcs) if (n.body?.hostile) { n.body = null; n.alive = false; }
    const humans = winner.id === 0;
    this.history.record(g, 'war', humans ? `Humanity won the Great War of cycle ${this.cycle}. A new era dawns.` : `The ${winner.name} won the Great War of cycle ${this.cycle}. The world is torn back to its beginnings.`);
    g.log('war', humans ? '🏆 Humanity is victorious! The next era begins.' : `☠ The ${winner.name} won the Great War. The cycle resets...`, { important: true });
    this.pendingOutcome = { kind: humans ? 'advance' : 'reset', winner: winner.id, at: g.t + 20 };
    this.awardLegacy(g, humans);
  }

  awardLegacy(g: Game, won: boolean) {
    for (const p of g.players.values()) {
      const L = this.legacy[p.id] ??= { titles: [], traits: [], activeTraits: [], heirlooms: [], records: [], cosmetics: [] };
      const pr = p.prog;
      const gainT = (t: string) => { if (!L.titles.includes(t)) L.titles.push(t); };
      const gainTrait = (t: string) => { if (!L.traits.includes(t)) L.traits.push(t); };
      if (pr.skillLevel('taming') >= 6 || Object.keys(pr.feats).filter((k) => k.startsWith('tame_')).length >= 3) { gainT('Legendary Beast Tamer'); gainTrait('beast_affinity'); L.heirlooms.push(this.rng.pick(['egg_raptor', 'egg_trike'])); }
      if (pr.skillLevel('farming') >= 6) { gainT('Master Farmer'); gainTrait('green_thumb'); L.heirlooms.push('seed_gourd'); }
      if (pr.skillLevel('combat') >= 6) { gainT('Master Warrior'); gainTrait('iron_skin'); L.heirlooms.push('bone_blade'); }
      if (pr.skillLevel('crafting') >= 6) { gainT('Master Smith'); L.heirlooms.push('stone_hammer'); }
      if (pr.skillLevel('healing') >= 4) { gainT('Master Healer'); gainTrait('natural_immunity'); L.heirlooms.push('poultice'); }
      if (pr.skillLevel('exploring') >= 5) { gainT('Legendary Explorer'); gainTrait('keen_senses'); L.heirlooms.push('treasure_map'); }
      if (pr.skillLevel('building') >= 6) { gainT('Master Architect'); L.heirlooms.push('hut_kit'); }
      if (pr.feats.boss_rex) { gainT('Boss Slayer'); L.cosmetics.push('tyrant_trophy'); gainTrait('exceptional_endurance'); }
      if (pr.skillLevel('survival') >= 5) gainTrait('efficient_metabolism');
      if (pr.skillLevel('hunting') >= 6) gainTrait('night_vision');
      L.heirlooms = [...new Set(L.heirlooms)];
      L.activeTraits = L.traits.slice(0, g.cfg.legacyTraitSlots);
      L.records.push({ cycle: this.cycle, era: this.era, summary: `${won ? 'Victory' : 'Defeat'} — ${pr.title()}, ${Object.values(pr.xp).reduce((a, b) => a + (b ?? 0), 0).toFixed(0)} xp` });
    }
    // AI clans earn comparable legacies
    for (const c of this.civs) if (c.id !== 0) {
      const best = (Object.entries(c.memory.lastPriorities).sort((a, b) => b[1] - a[1])[0] ?? ['army'])[0];
      const key = 'legacy_' + (best === 'military' ? 'army' : best === 'food' ? 'food' : best === 'research' ? 'research' : 'growth');
      if (!c.legacy.includes(key)) c.legacy.push(key);
      if (c.legacy.length > 3) c.legacy.shift();
    }
  }

  resolveCycle(g: Game) {
    const o = this.pendingOutcome!; this.pendingOutcome = null;
    this.war = null;
    if (o.kind === 'advance') {
      this.era = Math.min(ERAS.length, this.era + 1);
      this.history.record(g, 'cycle', `The ${ERAS[this.era - 1].name} began.`);
      g.log('era', `Welcome to the ${ERAS[this.era - 1].name}! ${ERAS[this.era - 1].desc}`, { important: true });
      for (const c of this.civs) { c.alive = true; c.morale = 60; if (this.pop(c) < 4) for (let i = 0; i < 4; i++) this.birth(g, c, null, null, 18); }
    } else {
      this.history.record(g, 'cycle', `Cycle ${this.cycle} ended in defeat. The world began again.`);
      this.needsReset = true; // the host regenerates the world (material reset) and calls rebirth()
    }
    this.cycle++;
    this.cycleStartYear = g.calendar().year;
  }
  needsReset = false;

  /** After a world reset: re-found clans and hand players their legacy (traits + heirlooms). */
  rebirth(g: Game) {
    this.needsReset = false;
    const keepLegacy = this.civs.map((c) => [...c.legacy]);
    const keepMemory = this.civs.map((c) => c.memory);
    const keepPersonality = this.civs.map((c) => ({ ...c.personality }));
    this.npcs = []; this.quests = [];
    this.found(g);
    this.civs.forEach((c, i) => { c.legacy = keepLegacy[i]; c.memory = keepMemory[i]; c.personality = keepPersonality[i]; });
    for (const p of g.players.values()) this.onPlayerJoin(g, p);
  }
}

function dirWord(dx: number, dy: number) {
  const a = Math.atan2(dy, dx) * 180 / Math.PI; // world axes: +x screen down-right
  const dirs = ['south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east', 'east'];
  return dirs[(Math.round(a / 45) + 8) % 8];
}
// deterministic "next tick" helper (no timers inside the simulation)
const later: (() => void)[] = [];
function setTimeout0(f: () => void) { later.push(f); }
export function flushLater() { while (later.length) later.shift()!(); }
