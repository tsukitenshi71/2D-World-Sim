// Overview colouring shared by the server (thumbnails) and the client (minimap,
// zoomed-out view, widget). Detailed pixel art is drawn client-side.
import type { ContentRegistry } from '../content/registry.ts';
import { SEA_LEVEL, effectiveTemperature, type WorldGrid } from '../world.ts';

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Overview colour for a biome: the natural surface colour when the pack defines one. */
export function biomeRgb(b: { color: string; albedo?: string }): [number, number, number] {
  return hexToRgb(b.albedo ?? b.color);
}

export interface OverviewOptions {
  /** -1 winter .. 1 summer; enables seasonal snow cover when < 0. */
  seasonSwing?: number;
  hillshade?: boolean;
}

/** Colour of one tile for the 1-pixel-per-tile overview. Writes into out at offset o. */
export function overviewPixel(
  grid: WorldGrid, reg: ContentRegistry, rgb: [number, number, number][], i: number, out: Uint8Array | Uint8ClampedArray, o: number, opts: OverviewOptions = {},
): void {
  const { height, biome, temperature, vegetation } = grid.layers;
  const b = biome[i]!;
  const def = reg.biomes[b];
  let [r, g, bl] = rgb[b] ?? [255, 0, 255];
  const h = height[i]!;
  if (def?.kind === 'water') {
    // Deeper water is darker.
    const depth = Math.max(0, SEA_LEVEL - h) / SEA_LEVEL;
    const k = 1.08 - depth * 0.45;
    r *= k;
    g *= k;
    bl *= k;
    if (opts.seasonSwing !== undefined && def.id !== 'ocean' && def.id !== 'deep_ocean') {
      const t = effectiveTemperature(temperature[i]!, h) + opts.seasonSwing * 0.12;
      if (t < 0.12) [r, g, bl] = [200, 225, 240];
    }
  } else {
    const veg = vegetation[i]! / 255;
    const k = 0.92 + 0.12 * (1 - veg);
    r *= k;
    g *= k;
    bl *= k;
    if (opts.hillshade !== false) {
      const x = i % grid.width;
      const y = (i / grid.width) | 0;
      const nw = x > 0 && y > 0 ? height[i - grid.width - 1]! : h;
      const shade = Math.max(-0.25, Math.min(0.25, (nw - h) * -0.025));
      r *= 1 + shade;
      g *= 1 + shade;
      bl *= 1 + shade;
    }
    if (opts.seasonSwing !== undefined) {
      const t = effectiveTemperature(temperature[i]!, h) + opts.seasonSwing * 0.12;
      if (t < 0.16) {
        const s = Math.min(1, (0.16 - t) / 0.05);
        r = r + (240 - r) * s;
        g = g + (245 - g) * s;
        bl = bl + (250 - bl) * s;
      }
    }
  }
  out[o] = r > 255 ? 255 : r;
  out[o + 1] = g > 255 ? 255 : g;
  out[o + 2] = bl > 255 ? 255 : bl;
  out[o + 3] = 255;
}

export function renderOverview(grid: WorldGrid, reg: ContentRegistry, opts: OverviewOptions = {}): Uint8ClampedArray {
  const rgb = reg.biomes.map(biomeRgb);
  const out = new Uint8ClampedArray(grid.size * 4);
  for (let i = 0; i < grid.size; i++) overviewPixel(grid, reg, rgb, i, out, i * 4, opts);
  return out;
}
