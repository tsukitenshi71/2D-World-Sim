// Simulation systems (Layer 1: deterministic world rules). Each system runs
// every `interval` ticks. Randomness is derived from (world seed, tick) so a
// world replays identically from any saved state.
import type { ContentRegistry } from '../content/registry.ts';
import { hash3, hashString, naturalVegetation } from '../rng.ts';
import type { WorldGrid } from '../world.ts';
import { dateFromTick, type CalendarSettings } from './clock.ts';

export interface SimContext {
  grid: WorldGrid;
  reg: ContentRegistry;
  tick: number;
  seedHash: number;
  calendar: CalendarSettings;
  /** Mark a tile changed so it is saved and sent to clients. */
  touch(i: number): void;
  emit(type: string, severity: 'info' | 'important' | 'critical', message: string, data?: Record<string, unknown>): void;
}

export interface SimSystem {
  id: string;
  interval: number;
  run(ctx: SimContext): void;
}

/** Plants regrow toward each biome's natural density (recovery after edits/damage). */
export const vegetationSystem: SimSystem = {
  id: 'vegetation',
  interval: 5,
  run(ctx) {
    const { grid, reg, tick, seedHash } = ctx;
    const veg = grid.layers.vegetation;
    const biome = grid.layers.biome;
    const fert = grid.layers.fertility;
    const samples = Math.max(64, Math.floor(grid.size / 400));
    for (let k = 0; k < samples; k++) {
      const i = hash3(tick, k, seedHash) % grid.size;
      const def = reg.biomes[biome[i]!]!;
      const target = naturalVegetation(def.maxVegetation, i % grid.width, (i / grid.width) | 0, seedHash);
      const v = veg[i]!;
      if (v === target) continue;
      if (v < target) {
        const step = 4 + (fert[i]! >> 5);
        veg[i] = Math.min(target, v + step);
      } else {
        veg[i] = Math.max(target, v - 6);
      }
      ctx.touch(i);
    }
  },
};

/** Emits calendar events (new seasons and years). */
export const calendarSystem: SimSystem = {
  id: 'calendar',
  interval: 1,
  run(ctx) {
    const prev = dateFromTick(ctx.tick - 1, ctx.calendar);
    const cur = dateFromTick(ctx.tick, ctx.calendar);
    if (cur.year !== prev.year) ctx.emit('calendar.new_year', 'info', `Year ${cur.year} begins.`, { year: cur.year });
    else if (cur.seasonIndex !== prev.seasonIndex) ctx.emit('calendar.season', 'info', `${cur.season} arrives.`, { season: cur.season, year: cur.year });
  },
};

export const DEFAULT_SYSTEMS: SimSystem[] = [calendarSystem, vegetationSystem];

export function seedHashOf(seed: string): number {
  return hashString(seed);
}
