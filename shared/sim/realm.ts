// The realm: the players' alliance and four AI rival tribes born into the
// world with them. Rivals grow on their own every in-game day with a
// utility-scored strategy (gather, build, research, train) shaped by their
// personality. Every 7 years the war begins: all four rivals attack the
// alliance. If every rival is wiped out, the world advances to the next era;
// if the alliance falls, the world is destroyed and resets to era 1. Either
// way the world closes for an era-change maintenance window first.
//
// Pure and deterministic (seeded RNG, no wall clock except the maintenance
// deadline, which the host passes in).
import { Rng, hashString } from '../rng.ts';

export const CYCLE_YEARS = 7;
export const ERA_NAMES = ['Age of Dinosaurs', 'Continents Divide', 'Ice Age', 'First Farmers', 'Bronze Kingdoms', 'Iron Empires'];
export function eraName(era: number): string {
  return ERA_NAMES[era - 1] ?? `Era ${era}`;
}

export type Personality = 'militaristic' | 'expansionist' | 'industrious' | 'cunning';
export type Phase = 'growth' | 'war' | 'maintenance';
export type ProjectKind = 'hut' | 'farm' | 'workshop' | 'barracks' | 'walls' | 'tower' | 'train' | 'research';
export const PROJECT_KINDS: ProjectKind[] = ['hut', 'farm', 'workshop', 'barracks', 'walls', 'tower', 'train', 'research'];

export interface Resources {
  food: number;
  wood: number;
  stone: number;
  materials: number;
}

export interface Buildings {
  hut: number;
  farm: number;
  workshop: number;
  barracks: number;
  walls: number;
  tower: number;
}

export interface Faction {
  id: number;
  name: string;
  kind: 'alliance' | 'rival';
  personality: Personality | null;
  color: string;
  capital: { x: number; y: number };
  alive: boolean;
  pop: number;
  soldiers: number;
  tech: number;
  morale: number;
  res: Resources;
  buildings: Buildings;
  lastAction: string;
  /** fractional population growth carried between days */
  growth: number;
}

export interface RealmState {
  v: 1;
  era: number;
  cycle: number;
  /** absolute world day the current cycle (7 years of growth) started */
  cycleStartDay: number;
  phase: Phase;
  warStartDay: number | null;
  /** epoch ms when the era-change maintenance ends */
  maintenanceUntil: number | null;
  outcome: 'advance' | 'reset' | null;
  lastDay: number;
  factions: Faction[];
  history: { day: number; text: string; level: 'info' | 'important' | 'critical' }[];
  stats: { warsWon: number; warsLost: number; bestEra: number };
}

export interface ProjectDef {
  label: string;
  cost: Partial<Resources>;
  /** what it needs first */
  needs?: Partial<Buildings>;
  description: string;
}

export const PROJECTS: Record<ProjectKind, ProjectDef> = {
  hut: { label: 'Hut', cost: { wood: 30, stone: 10 }, description: '+5 population room.' },
  farm: { label: 'Gathering grounds', cost: { wood: 20, food: 10 }, description: 'Your people find 15% more food.' },
  workshop: { label: 'Workshop', cost: { wood: 40, stone: 30 }, description: 'Lets the tribe research better weapons.' },
  barracks: { label: 'War camp', cost: { wood: 50, stone: 40 }, description: 'Lets you train warriors (3 per camp per day).' },
  walls: { label: 'Palisade', cost: { wood: 40, stone: 20 }, description: 'Each palisade ring adds defense.' },
  tower: { label: 'Watchtower', cost: { wood: 30, stone: 50, materials: 10 }, needs: { walls: 1 }, description: 'Strong defense; spots raids early.' },
  train: { label: 'Train warriors', cost: { food: 30, materials: 5 }, needs: { barracks: 1 }, description: 'Turn villagers into warriors.' },
  research: { label: 'Research', cost: { food: 20, wood: 10, materials: 10 }, needs: { workshop: 1 }, description: '+1 tech: every warrior fights harder.' },
};

const RIVALS: { name: string; personality: Personality; color: string }[] = [
  { name: 'Red Claw Clan', personality: 'militaristic', color: '#d0483e' },
  { name: 'Ashen Tribe', personality: 'expansionist', color: '#9a8a78' },
  { name: 'Stonebound Clan', personality: 'industrious', color: '#5a8ad0' },
  { name: 'Night Whisper', personality: 'cunning', color: '#9a5ad0' },
];

const WEIGHTS: Record<Personality, Record<ProjectKind | 'gather', number>> = {
  militaristic: { gather: 1, hut: 0.9, farm: 0.8, workshop: 0.7, barracks: 1.5, walls: 0.6, tower: 0.5, train: 1.8, research: 0.8 },
  expansionist: { gather: 1.1, hut: 1.6, farm: 1.3, workshop: 0.7, barracks: 1, walls: 0.6, tower: 0.4, train: 1.1, research: 0.6 },
  industrious: { gather: 1.2, hut: 1, farm: 1.1, workshop: 1.5, barracks: 0.9, walls: 1, tower: 0.9, train: 0.9, research: 1.6 },
  cunning: { gather: 1, hut: 1, farm: 1, workshop: 1.1, barracks: 1.1, walls: 1.3, tower: 1.3, train: 1.2, research: 1.2 },
};

/** Stone-age limits per tribe. */
const MAX_BUILDINGS: Partial<Record<keyof Buildings, number>> = { workshop: 4, farm: 10, walls: 12, tower: 8 };

const emptyBuildings = (): Buildings => ({ hut: 0, farm: 0, workshop: 0, barracks: 0, walls: 0, tower: 0 });

/** Each project of a kind costs more than the last (research: per tech level). */
export function projectCost(f: Faction, k: ProjectKind): Partial<Resources> {
  const n = k === 'research' ? f.tech : k === 'train' ? 0 : f.buildings[k];
  const mult = 1 + n * (k === 'research' ? 0.35 : 0.25);
  const out: Partial<Resources> = {};
  for (const [key, v] of Object.entries(PROJECTS[k].cost)) out[key as keyof Resources] = Math.ceil((v ?? 0) * mult);
  return out;
}

export function popCap(f: Faction): number {
  return 12 + f.buildings.hut * 5;
}

/** Fighting power in the field. */
export function strength(f: Faction): number {
  const mil = f.personality === 'militaristic' ? 1.15 : f.personality === 'cunning' ? 1.05 : 1;
  return f.soldiers * (1 + Math.sqrt(f.tech) * 0.15) * mil * f.morale;
}

/** Power when defending the home camp. */
export function defense(f: Faction): number {
  return strength(f) + f.buildings.walls * 8 + f.buildings.tower * 14;
}

export interface DayContext {
  daysPerYear: number;
  /** combined fighting power of the alliance's living player characters */
  playerPower: number;
  now: number;
  maintenanceMs: number;
}

export interface RealmEvent {
  type: string;
  level: 'info' | 'important' | 'critical';
  text: string;
  data?: Record<string, unknown>;
}

export class Realm {
  state: RealmState;
  private rng: Rng;

  constructor(state: RealmState, seed: string) {
    this.state = state;
    this.rng = new Rng(hashString(`${seed}:realm:${state.cycle}`));
  }

  static create(seed: string, era: number, cycle: number, day: number, allianceCapital: { x: number; y: number }, rivalCapitals: { x: number; y: number }[]): Realm {
    const faction = (id: number, name: string, kind: Faction['kind'], personality: Personality | null, color: string, capital: { x: number; y: number }): Faction => ({
      id, name, kind, personality, color, capital, alive: true, pop: kind === 'alliance' ? 10 : 10, soldiers: kind === 'alliance' ? 2 : 2, tech: 0, morale: 1,
      res: { food: 40, wood: 30, stone: 10, materials: 0 }, buildings: emptyBuildings(), lastAction: 'settling in', growth: 0,
    });
    const factions = [faction(0, 'Alliance of Players', 'alliance', null, '#e8c24a', allianceCapital)];
    RIVALS.forEach((r, k) => factions.push(faction(k + 1, r.name, 'rival', r.personality, r.color, rivalCapitals[k] ?? allianceCapital)));
    return new Realm({
      v: 1, era, cycle, cycleStartDay: day, phase: 'growth', warStartDay: null, maintenanceUntil: null, outcome: null, lastDay: day, factions, history: [],
      stats: { warsWon: 0, warsLost: 0, bestEra: era },
    }, seed);
  }

  get alliance(): Faction {
    return this.state.factions[0]!;
  }

  get rivals(): Faction[] {
    return this.state.factions.slice(1);
  }

  warDay(daysPerYear: number): number {
    return this.state.cycleStartDay + CYCLE_YEARS * daysPerYear;
  }

  private log(day: number, text: string, level: 'info' | 'important' | 'critical', out: RealmEvent[], type: string, data?: Record<string, unknown>): void {
    this.state.history.unshift({ day, text, level });
    if (this.state.history.length > 60) this.state.history.pop();
    out.push({ type, level, text, data });
  }

  // ------------------------------------------------------------------ economy
  private canAfford(f: Faction, k: ProjectKind): boolean {
    const p = PROJECTS[k];
    for (const [key, v] of Object.entries(projectCost(f, k))) if ((f.res[key as keyof Resources] ?? 0) < (v ?? 0)) return false;
    for (const [key, v] of Object.entries(p.needs ?? {})) if ((f.buildings[key as keyof Buildings] ?? 0) < (v ?? 0)) return false;
    if (k === 'train' && (f.pop - f.soldiers < 3 || f.soldiers >= f.pop * 0.45)) return false;
    if (k === 'research' && f.tech >= f.buildings.workshop * 5) return false;
    const max = MAX_BUILDINGS[k as keyof Buildings];
    if (max !== undefined && f.buildings[k as keyof Buildings] >= max) return false;
    return true;
  }

  private build(f: Faction, k: ProjectKind): void {
    for (const [key, v] of Object.entries(projectCost(f, k))) f.res[key as keyof Resources] -= v ?? 0;
    if (k === 'train') f.soldiers += Math.max(0, Math.min(f.buildings.barracks * 3, Math.floor(f.pop * 0.45) - f.soldiers));
    else if (k === 'research') f.tech += 1;
    else f.buildings[k]++;
  }

  /** A player-led project for the alliance. */
  project(k: ProjectKind, by: string, day: number): { ok: boolean; error?: string; events: RealmEvent[] } {
    const f = this.alliance;
    const events: RealmEvent[] = [];
    if (this.state.phase === 'maintenance') return { ok: false, error: 'The world is closed for era-change maintenance', events };
    if (!PROJECTS[k]) return { ok: false, error: 'Unknown project', events };
    if (!this.canAfford(f, k)) return { ok: false, error: this.missing(f, k), events };
    this.build(f, k);
    this.log(day, `${by} ordered: ${PROJECTS[k].label}.`, 'info', events, 'realm.project', { project: k, player: by });
    return { ok: true, events };
  }

  missing(f: Faction, k: ProjectKind): string {
    const p = PROJECTS[k];
    for (const [key, v] of Object.entries(p.needs ?? {})) if ((f.buildings[key as keyof Buildings] ?? 0) < (v ?? 0)) return `Needs a ${PROJECTS[key as ProjectKind]?.label ?? key} first`;
    if (k === 'research' && f.tech >= f.buildings.workshop * 5) return 'Each workshop supports 5 tech levels: build another workshop';
    const max = MAX_BUILDINGS[k as keyof Buildings];
    if (max !== undefined && f.buildings[k as keyof Buildings] >= max) return `This era allows at most ${max}`;
    if (k === 'train' && (f.pop - f.soldiers < 3 || f.soldiers >= f.pop * 0.45)) return 'Not enough villagers to train (warriors can be at most 45% of your people)';
    const short = Object.entries(projectCost(f, k)).filter(([key, v]) => (f.res[key as keyof Resources] ?? 0) < (v ?? 0)).map(([key, v]) => `${Math.ceil((v ?? 0) - f.res[key as keyof Resources])} ${key}`);
    return `Not enough: ${short.join(', ')}`;
  }

  /** Players hand resources to the alliance. */
  deposit(r: Partial<Resources>): void {
    const f = this.alliance;
    for (const [k, v] of Object.entries(r)) f.res[k as keyof Resources] += v ?? 0;
  }

  /** A rival war beast was killed by a player. */
  beastKilled(faction: number): void {
    const f = this.state.factions[faction];
    if (!f || f.kind !== 'rival') return;
    f.soldiers = Math.max(0, f.soldiers - 2);
    f.morale = Math.max(0.3, f.morale - 0.02);
  }

  private economy(f: Faction): void {
    const workers = Math.max(0, f.pop - f.soldiers);
    f.res.food += workers * 0.8 * (1 + f.buildings.farm * 0.15) - f.pop * 0.4;
    f.res.wood += workers * 0.25;
    f.res.stone += workers * 0.15;
    f.res.materials += workers * 0.05 + f.buildings.workshop * 0.2;
    if (f.res.food < f.pop && f.soldiers > f.pop * 0.3) f.soldiers = Math.floor(f.pop * 0.3); // warriors go back to hunting and gathering
    if (f.res.food < 0) {
      f.res.food = 0;
      f.pop = Math.max(0, f.pop - 1);
      if (f.soldiers > f.pop) f.soldiers = f.pop;
    } else if (f.res.food > f.pop * 2 && f.pop < popCap(f)) {
      f.growth += 0.08 + Math.min(f.pop, 200) * 0.0004;
      if (f.growth >= 1) {
        const n = Math.floor(f.growth);
        f.growth -= n;
        f.pop = Math.min(popCap(f), f.pop + n);
      }
    }
  }

  /** Utility AI: score every affordable project, pick the best. */
  private rivalTurn(f: Faction, daysToWar: number): void {
    const w = WEIGHTS[f.personality ?? 'industrious'];
    const urgency = daysToWar < 365 ? 2.5 : daysToWar < 730 ? 1.5 : 1;
    const hungry = f.res.food < f.pop * 3;
    const scores: [ProjectKind | 'gather', number][] = [['gather', (hungry ? 3 : 0.6) * w.gather]];
    for (const k of PROJECT_KINDS) {
      if (!this.canAfford(f, k)) continue;
      if (hungry && PROJECTS[k].cost.food) continue; // never spend the last food
      let need = 1;
      if (k === 'hut') need = f.pop / popCap(f) > 0.8 ? 2 : 0.3;
      if (k === 'farm') need = f.res.food < f.pop * 3 ? 1.8 : 0.4;
      if (k === 'workshop') need = f.buildings.workshop < 2 ? 1.2 : 0.3;
      if (k === 'barracks') need = f.buildings.barracks < 1 + Math.floor(f.pop / 25) ? 1.3 * urgency : 0.2;
      if (k === 'train') need = (f.soldiers < f.pop * 0.35 ? 1.4 : 0.4) * urgency;
      if (k === 'research') need = 1;
      if (k === 'walls' || k === 'tower') need = 0.6 * urgency;
      scores.push([k, need * w[k] * (0.85 + this.rng.next() * 0.3)]);
    }
    scores.sort((a, b) => b[1] - a[1]);
    const pick = scores[0]![0];
    if (pick === 'gather') {
      f.res.food += f.pop * 0.3;
      f.res.wood += f.pop * 0.2;
      f.res.stone += f.pop * 0.1;
      f.lastAction = 'gathering';
    } else {
      this.build(f, pick);
      f.lastAction = PROJECTS[pick].label.toLowerCase();
    }
  }

  // ------------------------------------------------------------------ day tick
  /** Advance the realm to `day`. Returns events for the world history. */
  tick(day: number, ctx: DayContext): RealmEvent[] {
    const out: RealmEvent[] = [];
    const s = this.state;
    if (s.phase === 'maintenance') return out;
    while (s.lastDay < day) {
      s.lastDay++;
      this.dayTick(s.lastDay, ctx, out);
      if ((s.phase as Phase) === 'maintenance') break;
    }
    return out;
  }

  private dayTick(day: number, ctx: DayContext, out: RealmEvent[]): void {
    const s = this.state;
    const warAt = this.warDay(ctx.daysPerYear);
    for (const f of s.factions) if (f.alive) this.economy(f);
    for (const f of this.rivals) if (f.alive && s.phase === 'growth' && (day + f.id) % 4 === 0) this.rivalTurn(f, warAt - day);
    if (s.phase === 'growth') {
      const left = warAt - day;
      if (left === ctx.daysPerYear || left === 30 || left === 7 || left === 1) {
        this.log(day, left === 1 ? 'The rival tribes gather their warriors. War begins tomorrow!' : `War begins in ${left} days.`, left <= 7 ? 'critical' : 'important', out, 'realm.war_warning', { days: left });
      }
      if (day >= warAt) {
        s.phase = 'war';
        s.warStartDay = day;
        this.log(day, `The ${CYCLE_YEARS}-year war has begun: all four rival tribes march on the alliance!`, 'critical', out, 'realm.war_started');
      }
      return;
    }
    if (s.phase === 'war') this.battleDay(day, ctx, out);
  }

  private battleDay(day: number, ctx: DayContext, out: RealmEvent[]): void {
    const s = this.state;
    const a = this.alliance;
    const alive = this.rivals.filter((f) => f.alive);
    const allianceDef = defense(a) + ctx.playerPower;
    let incoming = 0;
    for (const r of alive) incoming += strength(r) * (0.8 + this.rng.next() * 0.4);
    // each rival fights the share of the alliance's defense facing it
    for (const r of alive) {
      const share = incoming > 0 ? (strength(r) / Math.max(1, incoming)) * allianceDef : allianceDef / alive.length;
      const lossR = Math.min(r.soldiers, Math.ceil(share * 0.12 * (0.8 + this.rng.next() * 0.4)));
      r.soldiers -= lossR;
      r.morale = Math.max(0.3, r.morale - 0.015);
      if (r.soldiers <= 0) {
        // undefended: the alliance (and its players) sack the camp
        const raid = Math.max(2, Math.ceil(strength(a) * 0.3 + ctx.playerPower * 0.15));
        r.pop = Math.max(0, r.pop - raid);
        if (r.pop <= 0) {
          r.alive = false;
          this.log(day, `${r.name} has been wiped out!`, 'critical', out, 'realm.rival_destroyed', { faction: r.id });
        }
      }
    }
    // the alliance takes the hits that got through
    const through = Math.max(0, incoming - allianceDef * 0.6);
    const lossA = Math.min(a.soldiers, Math.ceil(incoming * 0.08));
    a.soldiers -= lossA;
    if (through > 0) {
      if (a.buildings.tower > 0 && this.rng.chance(0.3)) a.buildings.tower--;
      else if (a.buildings.walls > 0 && this.rng.chance(0.4)) a.buildings.walls--;
      a.pop = Math.max(0, a.pop - Math.ceil(through * 0.08));
    }
    const remaining = this.rivals.filter((f) => f.alive).length;
    if (!remaining) return this.finish('advance', day, ctx, out);
    if (a.pop <= 0) return this.finish('reset', day, ctx, out);
    if ((day - (s.warStartDay ?? day)) % 3 === 0) {
      this.log(day, `War, day ${day - (s.warStartDay ?? day) + 1}: ${remaining} rival tribe${remaining === 1 ? '' : 's'} still fighting. The alliance has ${a.soldiers} warriors and ${a.pop} people.`, 'important', out, 'realm.war_report');
    }
  }

  private finish(outcome: 'advance' | 'reset', day: number, ctx: DayContext, out: RealmEvent[]): void {
    const s = this.state;
    s.outcome = outcome;
    s.phase = 'maintenance';
    s.maintenanceUntil = ctx.now + ctx.maintenanceMs;
    if (outcome === 'advance') {
      s.stats.warsWon++;
      this.log(day, `Victory! Every rival tribe is gone. The world will rise into the ${eraName(s.era + 1)}.`, 'critical', out, 'realm.victory', { nextEra: s.era + 1 });
    } else {
      s.stats.warsLost++;
      this.log(day, 'The alliance has fallen. The rivals destroy the world; it will be reborn from the beginning.', 'critical', out, 'realm.defeat');
    }
    this.log(day, 'The world closes for era-change maintenance.', 'critical', out, 'realm.maintenance', { until: s.maintenanceUntil });
  }

  /** The era the next world should have once maintenance ends. */
  nextEra(): number {
    return this.state.outcome === 'advance' ? this.state.era + 1 : 1;
  }

  /** For debugging and tests: jump to the war. */
  startWarNow(day: number, daysPerYear: number): void {
    this.state.cycleStartDay = day - CYCLE_YEARS * daysPerYear;
  }

  view(day: number, daysPerYear: number): RealmView {
    const s = this.state;
    return {
      era: s.era, eraName: eraName(s.era), cycle: s.cycle, phase: s.phase, day, warDay: this.warDay(daysPerYear),
      daysToWar: Math.max(0, this.warDay(daysPerYear) - day), warStartDay: s.warStartDay, maintenanceUntil: s.maintenanceUntil, outcome: s.outcome,
      nextEraName: s.outcome ? eraName(this.nextEra()) : null,
      factions: s.factions.map((f) => ({
        id: f.id, name: f.name, kind: f.kind, personality: f.personality, color: f.color, capital: f.capital, alive: f.alive,
        pop: Math.round(f.pop), cap: popCap(f), soldiers: Math.round(f.soldiers), tech: f.tech, strength: Math.round(strength(f)), defense: Math.round(defense(f)),
        buildings: { ...f.buildings }, lastAction: f.lastAction,
        res: f.kind === 'alliance' ? { food: Math.floor(f.res.food), wood: Math.floor(f.res.wood), stone: Math.floor(f.res.stone), materials: Math.floor(f.res.materials) } : null,
      })),
      history: s.history.slice(0, 30),
      stats: s.stats,
    };
  }
}

export interface RealmView {
  era: number;
  eraName: string;
  cycle: number;
  phase: Phase;
  day: number;
  warDay: number;
  daysToWar: number;
  warStartDay: number | null;
  maintenanceUntil: number | null;
  outcome: 'advance' | 'reset' | null;
  nextEraName: string | null;
  factions: {
    id: number; name: string; kind: 'alliance' | 'rival'; personality: Personality | null; color: string; capital: { x: number; y: number }; alive: boolean;
    pop: number; cap: number; soldiers: number; tech: number; strength: number; defense: number; buildings: Buildings; lastAction: string;
    res: Resources | null;
  }[];
  history: RealmState['history'];
  stats: RealmState['stats'];
}

/** What a deposited item is worth to the alliance. */
export function depositValue(item: { id: string; category: string; food?: { hunger: number } }): Partial<Resources> | null {
  if (item.food) return { food: Math.max(1, Math.round(item.food.hunger / 3)) };
  if (item.id === 'wood' || item.id === 'fiber') return { wood: 1 };
  if (item.id === 'stone' || item.id === 'basalt_chunk') return { stone: 1 };
  if (item.category === 'material') return { materials: 1 };
  return null;
}
