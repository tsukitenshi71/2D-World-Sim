// Tile inspection shared by the host and the offline demo.
import type { ContentRegistry } from './content/registry.ts';
import type { TileInfo, WorldMeta } from './protocol.ts';
import { dateFromTick, seasonalSwing } from './sim/clock.ts';
import { FLAG_COAST, FLAG_EDITED, SEA_LEVEL, effectiveTemperature, landHeight01, type WorldGrid } from './world.ts';

export function inspectTile(grid: WorldGrid, reg: ContentRegistry, meta: WorldMeta, x: number, y: number): TileInfo | null {
  if (!grid.inBounds(x, y)) return null;
  const i = grid.idx(x, y);
  const L = grid.layers;
  const h = L.height[i]!;
  const swing = seasonalSwing(dateFromTick(meta.tick, meta.calendar).yearProgress);
  const t = effectiveTemperature(L.temperature[i]!, h);
  const res = L.resource[i]!;
  return {
    x, y, biome: reg.biomes[L.biome[i]!]?.id ?? 'unknown', height: h,
    elevationMeters: h >= SEA_LEVEL ? Math.round(landHeight01(h) * 4800) : -Math.round(((SEA_LEVEL - h) / SEA_LEVEL) * 6000),
    temperatureC: Math.round((t * 65 - 25 + swing * 9) * 10) / 10,
    rainfall: Math.round((L.rainfall[i]! / 255) * 100), fertility: Math.round((L.fertility[i]! / 255) * 100),
    vegetation: Math.round((L.vegetation[i]! / 255) * 100),
    resource: res ? (reg.resources[res - 1]?.id ?? null) : null,
    coast: !!(L.flags[i]! & FLAG_COAST), edited: !!(L.flags[i]! & FLAG_EDITED),
  };
}
