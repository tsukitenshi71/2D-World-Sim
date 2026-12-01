// The director runs the realm alongside the game rules: it places the Alliance
// Hearth and the rival camps, feeds day ticks to the realm, links player
// deposits/orders/war kills into it, and sends rival war beasts against the
// alliance during the 7-year war. Shared by the host and the offline demo.
import type { ContentRegistry } from '../content/registry.ts';
import type { ActionResult, Game, Player, RealmLink } from '../game/game.ts';
import type { TileWorld } from '../game/world.ts';
import { Rng, hashString } from '../rng.ts';
import { PROJECT_KINDS, Realm, depositValue, type ProjectKind, type RealmEvent, type RealmState, type RealmView } from './realm.ts';

/** Species each rival rides into war, by personality. */
const WAR_BEASTS: Record<string, string[]> = {
  militaristic: ['deinonychus', 'ceratosaurus', 'velociraptor'],
  expansionist: ['coelophysis', 'coelophysis', 'dilophosaurus'],
  industrious: ['chasmosaurus', 'zuniceratops', 'deinonychus'],
  cunning: ['velociraptor', 'dilophosaurus', 'stenonychosaurus'],
};
const MAX_WAR_BEASTS = 16;

export interface DirectorOptions {
  seed: string;
  daysPerYear: number;
  maintenanceMs: number;
  event(type: string, level: 'info' | 'important' | 'critical', text: string, data?: Record<string, unknown>): void;
}

export class Director implements RealmLink {
  readonly realm: Realm;
  readonly game: Game;
  hearth: { x: number; y: number };
  private opts: DirectorOptions;
  private rng: Rng;
  private lastDay = -1;
  /** bumps whenever the realm view changes */
  rev = 1;

  constructor(game: Game, saved: RealmState | null, era: number, opts: DirectorOptions) {
    this.game = game;
    this.opts = opts;
    this.rng = new Rng(hashString(`${opts.seed}:director`));
    this.hearth = game.placeHearth();
    if (saved && saved.v === 1) this.realm = new Realm(saved, opts.seed);
    else this.realm = Realm.create(opts.seed, era, 1, 0, this.hearth, findRivalCamps(game.world, game.reg, this.hearth, 4, opts.seed));
    game.realm = this;
    game.era = this.realm.state.era;
  }

  get era(): number {
    return this.realm.state.era;
  }

  get inMaintenance(): boolean {
    return this.realm.state.phase === 'maintenance';
  }

  // ---------------------------------------------------------------- RealmLink
  depositValue(itemIdx: number): Record<string, number> | null {
    const it = this.game.reg.items[itemIdx];
    return it ? (depositValue(it) as Record<string, number> | null) : null;
  }

  deposit(p: Player, totals: Record<string, number>): void {
    this.realm.deposit(totals);
    this.rev++;
    const parts = Object.entries(totals).filter(([, v]) => v > 0).map(([k, v]) => `${Math.round(v)} ${k}`);
    this.opts.event('realm.deposit', 'info', `${p.name} gave the alliance ${parts.join(', ')}.`, { player: p.name, ...totals });
  }

  project(kind: string, p: Player): ActionResult {
    if (!(PROJECT_KINDS as string[]).includes(kind)) return { ok: false, error: 'Unknown project' };
    const r = this.realm.project(kind as ProjectKind, p.name, this.lastDay);
    this.emit(r.events);
    this.rev++;
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }

  warKill(faction: number, p: Player): void {
    this.realm.beastKilled(faction);
    this.rev++;
    const f = this.realm.state.factions[faction];
    if (f) this.opts.event('realm.beast_slain', 'info', `${p.name} slew a war beast of the ${f.name}.`, { faction, player: p.name });
  }

  private emit(events: RealmEvent[]): void {
    for (const e of events) this.opts.event(e.type, e.level, e.text, e.data);
  }

  // ---------------------------------------------------------------- clock
  /** Call as the world clock advances. */
  onClock(day: number, now: number): void {
    if (day === this.lastDay) return;
    const first = this.lastDay < 0;
    this.lastDay = day;
    if (first && this.realm.state.lastDay > day) this.realm.state.lastDay = day; // world restored from an older snapshot
    const events = this.realm.tick(day, { daysPerYear: this.opts.daysPerYear, playerPower: this.game.playerPower(), now, maintenanceMs: this.opts.maintenanceMs });
    this.emit(events);
    if (events.length || !first) this.rev++;
    if (this.realm.state.phase === 'war') this.sendWarBeasts();
    if (this.realm.state.phase !== 'war') this.recallWarBeasts();
  }

  /** Each war day, every rival still standing sends a war band at the alliance. */
  private sendWarBeasts(): void {
    const cs = this.game.creatures;
    let have = 0;
    for (const c of cs.list.values()) if (c.faction >= 0) have++;
    for (const f of this.realm.rivals) {
      if (!f.alive || f.soldiers <= 0 || have >= MAX_WAR_BEASTS) continue;
      const kinds = WAR_BEASTS[f.personality ?? 'militaristic']!;
      const n = Math.min(4, Math.ceil(f.soldiers / 8), MAX_WAR_BEASTS - have);
      // arrive from the direction of their camp, ~24 tiles out from the hearth
      const dx = f.capital.x - this.hearth.x;
      const dy = f.capital.y - this.hearth.y;
      const d = Math.hypot(dx, dy) || 1;
      const ox = this.hearth.x + (dx / d) * 24;
      const oy = this.hearth.y + (dy / d) * 24;
      for (let k = 0; k < n; k++) {
        const sp = this.game.reg.speciesIdx(kinds[this.rng.int(0, kinds.length - 1)]!);
        if (sp === undefined) continue;
        const def = this.game.reg.species[sp]!;
        for (let t = 0; t < 30; t++) {
          const x = ox + this.rng.range(-4, 4);
          const y = oy + this.rng.range(-4, 4);
          if (!cs.canStand(def, x, y, 0)) continue;
          const c = cs.spawn(sp, x, y, 0, { faction: f.id, stage: this.rng.chance(0.2) ? 2 : 0 });
          c.homeX = this.hearth.x + 0.5;
          c.homeY = this.hearth.y + 1.5;
          c.state = 'return';
          c.tx = c.homeX;
          c.ty = c.homeY;
          have++;
          break;
        }
      }
    }
  }

  private recallWarBeasts(): void {
    for (const c of [...this.game.creatures.list.values()]) if (c.faction >= 0) this.game.creatures.remove(c);
  }

  view(day: number): RealmView {
    return this.realm.view(day, this.opts.daysPerYear);
  }

  save(): RealmState {
    return this.realm.state;
  }
}

/** Rival camps: dry land far from the hearth and from each other. */
export function findRivalCamps(world: TileWorld, reg: ContentRegistry, hearth: { x: number; y: number }, n: number, seed: string): { x: number; y: number }[] {
  const rng = new Rng(hashString(`${seed}:camps`));
  const cands: { x: number; y: number }[] = [];
  for (let t = 0; t < 3000 && cands.length < 400; t++) {
    const x = rng.int(4, world.width - 5);
    const y = rng.int(4, world.height - 5);
    const i = world.idx(x, y, 0);
    if (world.liquid[i]! > 0 || reg.solid[world.block[i]!] || world.biome[y * world.width + x] === 255) continue;
    cands.push({ x, y });
  }
  const out: { x: number; y: number }[] = [];
  for (let k = 0; k < n; k++) {
    let best = cands[0] ?? hearth;
    let bd = -1;
    for (const c of cands) {
      const d = Math.min(Math.hypot(c.x - hearth.x, c.y - hearth.y), ...out.map((o) => Math.hypot(c.x - o.x, c.y - o.y)));
      if (d > bd) {
        bd = d;
        best = c;
      }
    }
    out.push(best);
  }
  return out;
}
