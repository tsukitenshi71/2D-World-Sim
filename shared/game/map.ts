// 1-pixel-per-tile map colouring: zoomed-out overview, minimap, widget, thumbnails.
import type { ContentRegistry } from '../content/registry.ts';
import type { TileWorld } from './world.ts';

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export interface MapPalette {
  floor: [number, number, number][];
  block: [number, number, number][];
  liquid: [number, number, number][];
  solid: Uint8Array;
}

export function mapPalette(reg: ContentRegistry): MapPalette {
  return {
    floor: reg.floors.map((f) => rgb(f.color)),
    block: reg.blocks.map((b) => (b.style === 'tree' ? rgb(b.colorAlt) : b.style === 'ore' || b.style === 'crystal' ? rgb(b.accent ?? b.color) : rgb(b.color))),
    liquid: reg.liquids.map((l) => rgb(l.color)),
    solid: reg.solid,
  };
}

/** Write one tile's map colour into out[o..o+3]. */
export function mapPixel(world: TileWorld, pal: MapPalette, i: number, out: Uint8Array | Uint8ClampedArray, o: number): void {
  const b = world.block[i]!;
  let c: [number, number, number];
  if (world.liquid[i]) c = pal.liquid[world.liquidType[i]!] ?? [40, 90, 200];
  else if (b && pal.block[b]) {
    c = pal.block[b]!;
    if (!pal.solid[b]) {
      const f = pal.floor[world.floor[i]!]!;
      c = [(c[0] + f[0]) / 2, (c[1] + f[1]) / 2, (c[2] + f[2]) / 2];
    }
  } else c = pal.floor[world.floor[i]!] ?? [0, 0, 0];
  out[o] = c[0];
  out[o + 1] = c[1];
  out[o + 2] = c[2];
  out[o + 3] = 255;
}

export function renderMap(world: TileWorld, reg: ContentRegistry, z = 0): Uint8Array {
  const pal = mapPalette(reg);
  const out = new Uint8Array(world.levelSize * 4);
  const off = z * world.levelSize;
  for (let i = 0; i < world.levelSize; i++) mapPixel(world, pal, off + i, out, i * 4);
  return out;
}
