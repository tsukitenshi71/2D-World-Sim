// Procedural pixel-art tile painter. Each tile becomes an 8×8 pixel block drawn
// from its biome style, vegetation density, slope, season and neighbours.
// Purely data-driven from the content registry so new biomes need no code as
// long as they reuse an existing style (sprite-based styles come later).
import type { ContentRegistry } from '../../../shared/content/registry.ts';
import { hash3 } from '../../../shared/rng.ts';
import { CHUNK, SEA_LEVEL, effectiveTemperature, type WorldGrid } from '../../../shared/world.ts';

export const TILE_PX = 8;
export const CHUNK_PX = CHUNK * TILE_PX;

type RGB = [number, number, number];
const rgb = (hex: string): RGB => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

function sprite(rows: string[]): Int8Array {
  const out = new Int8Array(64).fill(-1);
  rows.forEach((row, y) => [...row].forEach((ch, x) => (out[y * 8 + x] = ch === '.' ? -1 : Number(ch))));
  return out;
}

const SPR = {
  tree: sprite(['..0000..', '.011110.', '01122110', '01222210', '01122110', '.011110.', '...33...', '...33...']),
  treeSmall: sprite(['........', '...00...', '..0120..', '.011220.', '.011110.', '..0110..', '...3....', '...3....']),
  bare: sprite(['........', '..3..3..', '...3.3..', '.3.33...', '..333...', '...33...', '...33...', '...33...']),
  conifer: sprite(['...00...', '..0120..', '..0110..', '.011210.', '.012210.', '01122110', '...33...', '...33...']),
  acacia: sprite(['........', '.000000.', '01122110', '.011110.', '...3....', '...3....', '..3.....', '........']),
  cactus: sprite(['........', '...0....', '.0.0....', '.000.0..', '...000..', '...0....', '...0....', '........']),
  rock: sprite(['........', '........', '...00...', '..0120..', '.011220.', '.011110.', '........', '........']),
  shrub: sprite(['........', '........', '........', '..010...', '.01210..', '..000...', '........', '........']),
  reeds: sprite(['........', '.1...1..', '.1.1.1..', '.1.1.1.1', '.0.1.0.1', '.0.0.0.0', '........', '........']),
};

// Season palettes for deciduous canopies: [outline, mid, light, trunk]
const LEAF: RGB[][] = [
  [rgb('#24502a'), rgb('#3f8a3c'), rgb('#6cbd55'), rgb('#5a3b22')], // spring
  [rgb('#1f4724'), rgb('#367a34'), rgb('#58a845'), rgb('#5a3b22')], // summer
  [rgb('#6a2a14'), rgb('#c0601e'), rgb('#e8a33a'), rgb('#5a3b22')], // autumn
  [rgb('#3c2c20'), rgb('#5a4430'), rgb('#7a6248'), rgb('#4a3020')], // winter
];
const AUTUMN_ALT: RGB[] = [rgb('#5c1c18'), rgb('#a8322a'), rgb('#d9573c'), rgb('#5a3b22')];
const JUNGLE: RGB[] = [rgb('#123d1c'), rgb('#1f6a2c'), rgb('#3c9a3e'), rgb('#4a3020')];
const CONIFER: RGB[] = [rgb('#183424'), rgb('#2c5a3a'), rgb('#3f7650'), rgb('#4a3020')];
const ACACIA: RGB[] = [rgb('#3c4a1c'), rgb('#6a7f2c'), rgb('#94a83e'), rgb('#5a3b22')];
const CACTUS: RGB[] = [rgb('#2f6b3a'), rgb('#3f8a48'), rgb('#3f8a48'), rgb('#3f8a48')];
const ROCK: RGB[] = [rgb('#4a4744'), rgb('#7d7873'), rgb('#a9a49e'), rgb('#4a4744')];
const SHRUB: RGB[] = [rgb('#3e4a30'), rgb('#6b7a4c'), rgb('#8d9c66'), rgb('#3e4a30')];
const REEDS: RGB[] = [rgb('#4f5f2a'), rgb('#7d8f3e'), rgb('#7d8f3e'), rgb('#7d8f3e')];
const SNOW: RGB = rgb('#f2f6fb');
const SNOW_SHADE: RGB = rgb('#d3deea');
const ICE: RGB = rgb('#cfe5f2');
const FOAM: RGB = rgb('#d8ecf7');
const LAVA: RGB[] = [rgb('#ff8a1e'), rgb('#ffd04a'), rgb('#d1361a')];
const FLOWERS: RGB[] = [rgb('#f4e36a'), rgb('#f3f0f5'), rgb('#e88fb4'), rgb('#9fb6ff')];

export interface ArtEnv {
  /** -1 deep winter … +1 high summer */
  swing: number;
  seasonIndex: number;
  seedHash: number;
}

interface Cache {
  reg: ContentRegistry;
  base: RGB[];
  alt: RGB[];
  style: string[];
  water: boolean[];
  fresh: boolean[];
}
let cache: Cache | null = null;
function prep(reg: ContentRegistry): Cache {
  if (cache?.reg === reg) return cache;
  cache = {
    reg,
    base: reg.biomes.map((b) => rgb(b.color)),
    alt: reg.biomes.map((b) => rgb(b.colorAlt)),
    style: reg.biomes.map((b) => b.style),
    water: reg.biomes.map((b) => b.kind === 'water'),
    fresh: reg.biomes.map((b) => b.tags.includes('fresh')),
  };
  return cache;
}

/** Paint chunk (cx, cy) into `out` (CHUNK_PX × CHUNK_PX RGBA). */
export function paintChunk(grid: WorldGrid, reg: ContentRegistry, cx: number, cy: number, env: ArtEnv, out: Uint8ClampedArray): void {
  const c = prep(reg);
  const W = grid.width;
  const { height, biome, vegetation, temperature } = grid.layers;
  const seed = env.seedHash;
  const season = env.seasonIndex;
  const swing = env.swing;

  const put = (px: number, py: number, col: RGB, k = 1) => {
    if (px >= CHUNK_PX || py >= CHUNK_PX) return; // never spill into the next row
    const o = (py * CHUNK_PX + px) * 4;
    out[o] = col[0] * k;
    out[o + 1] = col[1] * k;
    out[o + 2] = col[2] * k;
    out[o + 3] = 255;
  };
  const stamp = (ox: number, oy: number, spr: Int8Array, pal: RGB[], snowy: boolean) => {
    for (let p = 0; p < 64; p++) {
      const v = spr[p]!;
      if (v < 0) continue;
      const sx = p & 7;
      const sy = p >> 3;
      // Snow settles on the upper, lighter parts of sprites.
      const col = snowy && v >= 1 && v <= 2 && (sy < 4 || v === 2) ? SNOW : pal[v]!;
      put(ox + sx, oy + sy, col);
    }
  };

  for (let ty = 0; ty < CHUNK; ty++) {
    const wy = cy * CHUNK + ty;
    for (let tx = 0; tx < CHUNK; tx++) {
      const wx = cx * CHUNK + tx;
      const i = wy * W + wx;
      const b = biome[i]!;
      const h = height[i]!;
      const style = c.style[b]!;
      const base = c.base[b]!;
      const alt = c.alt[b]!;
      const ox = tx * TILE_PX;
      const oy = ty * TILE_PX;
      const hsh = hash3(wx, wy, seed);
      const veg = vegetation[i]! / 255;
      const temp = effectiveTemperature(temperature[i]!, h) + swing * 0.12;

      if (c.water[b]) {
        // ------------------------------------------------------------ water
        const depth = Math.max(0, SEA_LEVEL - h) / SEA_LEVEL;
        const dk = 1.06 - depth * 0.42;
        const frozen = (c.fresh[b] && temp < 0.12) || temp < 0.035;
        const left = wx > 0 && !c.water[biome[i - 1]!]!;
        const right = wx < W - 1 && !c.water[biome[i + 1]!]!;
        const up = wy > 0 && !c.water[biome[i - W]!]!;
        const down = wy < grid.height - 1 && !c.water[biome[i + W]!]!;
        for (let py = 0; py < 8; py++) {
          for (let px = 0; px < 8; px++) {
            const n = hash3(wx * 8 + px, wy * 8 + py, seed);
            let col: RGB = (n & 15) < 4 ? alt : base;
            let k = dk;
            if (frozen) {
              col = (n & 7) === 0 ? SNOW : ICE;
              k = 1;
            }
            const edge = (left && px < 1 + (n & 1)) || (right && px > 6 - (n & 1)) || (up && py < 1 + (n & 1)) || (down && py > 6 - (n & 1));
            if (edge && !frozen) {
              col = FOAM;
              k = 1;
            }
            put(ox + px, oy + py, col, k);
          }
        }
        if (!frozen && (hsh & 31) === 0) {
          // a little wave crest
          const py = 2 + ((hsh >> 5) & 3);
          const px = 1 + ((hsh >> 7) & 3);
          for (let k = 0; k < 3; k++) put(ox + px + k, oy + py - (k === 1 ? 1 : 0), FOAM, 0.95);
        }
        continue;
      }

      // -------------------------------------------------------------- land
      // Hillshade: light from the north-west.
      const hl = wx > 0 ? height[i - 1]! : h;
      const hu = wy > 0 ? height[i - W]! : h;
      const slope = (hl - h + (hu - h)) * -0.02;
      const shade = 1 + Math.max(-0.22, Math.min(0.22, slope));
      const snowy = temp < 0.16 && style !== 'lava';
      const snowCover = snowy ? Math.min(1, (0.16 - temp) / 0.04) : 0;
      // Lush/dry tint from vegetation for grassy styles.
      const lush = style === 'grass' || style === 'savanna' || style === 'tundra' ? 0.9 + (1 - veg) * 0.15 : 1;
      const k0 = shade * lush;

      for (let py = 0; py < 8; py++) {
        for (let px = 0; px < 8; px++) {
          const n = hash3((wx * 8 + px) >> 1, (wy * 8 + py) >> 1, seed);
          let col: RGB = (n & 7) < 3 ? alt : base;
          let k = k0;
          if (style === 'dunes' && ((px + py * 2 + (hsh & 7)) % 8 === 0)) k *= 0.9;
          if (style === 'snow' && (n & 15) === 0) col = SNOW_SHADE;
          if (style === 'rock' && (n & 7) === 0) k *= 0.85;
          if (style === 'lava') {
            const crack = hash3(wx * 8 + px, wy * 8 + py, seed + 1);
            if ((crack & 63) < 3 && h > SEA_LEVEL + 40) col = LAVA[crack % 3]!;
          }
          if (style === 'swamp' && (n & 15) < 3) col = [60, 110, 140];
          if (snowCover > 0 && (n & 15) < snowCover * 16) {
            col = (n & 31) === 0 ? SNOW_SHADE : SNOW;
            k = shade;
          }
          put(ox + px, oy + py, col, k);
        }
      }

      // Decorations
      const r = (hsh >>> 8) / 16777216; // 0..1
      const sx = ox + ((hsh >> 3) & 1) - 0;
      switch (style) {
        case 'forest':
          if (r < 0.15 + veg * 0.8) {
            const pal = season === 2 && (hsh & 3) === 0 ? AUTUMN_ALT : LEAF[season]!;
            const spr = season === 3 && !snowy ? SPR.bare : veg > 0.55 || (hsh & 1) ? SPR.tree : SPR.treeSmall;
            stamp(sx, oy, spr, pal, snowy);
          }
          break;
        case 'jungle':
          stamp(sx, oy, r < 0.25 + veg * 0.75 ? SPR.tree : SPR.treeSmall, JUNGLE, snowy);
          break;
        case 'conifer':
          if (r < 0.2 + veg * 0.8) stamp(sx, oy, SPR.conifer, CONIFER, snowy);
          break;
        case 'savanna':
          if (r < veg * 0.22) stamp(sx, oy, SPR.acacia, ACACIA, snowy);
          else if (r < 0.5) put(ox + (hsh & 7), oy + ((hsh >> 4) & 7), [200, 180, 90]);
          break;
        case 'dunes':
          if (r < 0.025 + veg * 0.2) stamp(sx, oy, SPR.cactus, CACTUS, false);
          break;
        case 'rock':
          if (r < 0.35) stamp(sx, oy, SPR.rock, ROCK, snowy);
          else if (r < 0.35 + veg * 0.5) stamp(sx, oy, SPR.conifer, CONIFER, snowy);
          break;
        case 'tundra':
          if (r < veg * 0.6) stamp(sx, oy, SPR.shrub, SHRUB, snowy);
          break;
        case 'swamp':
          if (r < veg * 0.6) stamp(sx, oy, SPR.reeds, REEDS, false);
          else if (r < veg * 0.8) stamp(sx, oy, SPR.treeSmall, LEAF[Math.min(season, 1)]!, snowy);
          break;
        case 'grass':
          if (r < veg * 0.12) stamp(sx, oy, SPR.treeSmall, LEAF[season]!, snowy);
          else if (!snowy && r < 0.6) {
            const gx = ox + (hsh & 7);
            const gy = oy + ((hsh >> 4) & 7);
            const flower = (season === 0 || season === 1) && (hsh & 31) < 3;
            put(gx, gy, flower ? FLOWERS[(hsh >> 9) & 3]! : [150, 196, 98], 1);
          }
          break;
        case 'beach':
          if ((hsh & 63) === 0) put(ox + 3, oy + 4, [245, 235, 220]);
          break;
        case 'lava':
          if (r < 0.15) stamp(sx, oy, SPR.rock, [rgb('#1c1618'), rgb('#3a3033'), rgb('#55484c'), rgb('#1c1618')], false);
          break;
      }
    }
  }
}
