// Procedural terrain painter (v2). Paints a chunk into an RGBA buffer at a
// given resolution (pixels per tile):
//   ground pass  – per-pixel, domain-warped sampling of the tile grid, so biome
//                  borders and coastlines are organic curves instead of squares;
//                  slope lighting from interpolated height; shallow→deep water,
//                  foam, wet shores, snow, painterly ground texture
//   object pass  – (ppt ≥ 4) shaded trees, conifers, palms, acacias, cacti,
//                  mountain peaks with snowcaps, rocks, reeds… with soft
//                  shadows, drawn in depth order and allowed to overlap tiles.
// Everything is deterministic from the world seed, so chunk seams line up.
import type { ContentRegistry } from '../../../shared/content/registry.ts';
import { hash3 } from '../../../shared/rng.ts';
import { CHUNK, SEA_LEVEL, effectiveTemperature, landHeight01, type WorldGrid } from '../../../shared/world.ts';

export const TILE_PX = 8;
export const CHUNK_PX = CHUNK * TILE_PX;

type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];

export interface ArtEnv {
  /** -1 deep winter … +1 high summer */
  swing: number;
  seasonIndex: number;
  seedHash: number;
}

// ------------------------------------------------------------------ palettes
const WATER_SHALLOW = hex('#5cc2d6');
const WATER_MID = hex('#2f7fc8');
const WATER_DEEP = hex('#173f86');
const FRESH_SHALLOW = hex('#62b9da');
const FOAM = hex('#eaf7fb');
const ICE = hex('#d6ecf6');
const ICE_DARK = hex('#a9cfe3');
const SNOW = hex('#f4f8fc');
const SNOW_SHADE = hex('#c9d8ea');
const WET_SAND = hex('#c9b27a');
const DORMANT = hex('#a39f78');
const AUTUMN_GRASS = hex('#c9b04e');
const SPRING_GRASS = hex('#a8e06a');
const TRUNK = hex('#5b3b22');
const TRUNK_DARK = hex('#3c2616');
const SHADOW_K = 0.62;

// canopy palettes [outline, dark, mid, light]
const LEAVES: RGB[][][] = [
  [[hex('#1d4a22'), hex('#2f7a32'), hex('#4fa443'), hex('#86cf62')], [hex('#1d4a22'), hex('#2f7a32'), hex('#5aae48'), hex('#9adb6c')]], // spring
  [[hex('#173f1e'), hex('#286b2c'), hex('#3f9238'), hex('#6dbb4f')], [hex('#1a4420'), hex('#2d7330'), hex('#479a3c'), hex('#79c457')]], // summer
  [[hex('#5a2210'), hex('#a3421c'), hex('#d8742a'), hex('#f4b04a')], [hex('#52170f'), hex('#8f2a1d'), hex('#c4452c'), hex('#ea7b48')], [hex('#5c4410'), hex('#a77d1c'), hex('#dcb032'), hex('#f6da62')]], // autumn
  [[hex('#2b2018'), hex('#4a3828'), hex('#6a523a'), hex('#8a7058')]], // winter (bare)
];
const BLOSSOM: RGB[] = [hex('#7a3050'), hex('#d0688e'), hex('#f39ab8'), hex('#ffd3e2')];
const JUNGLE: RGB[] = [hex('#0d3518'), hex('#185f27'), hex('#26873a'), hex('#4fb552')];
const CONIFER: RGB[] = [hex('#102b1c'), hex('#1d4a30'), hex('#2c6942'), hex('#4a8c58')];
const ACACIA: RGB[] = [hex('#2f3a12'), hex('#55691f'), hex('#7d9330'), hex('#a8bb4a')];
const PALM: RGB[] = [hex('#1f4a1a'), hex('#2f7426'), hex('#4c9d36'), hex('#7cc653')];
const CACTUS: RGB[] = [hex('#1f4d2a'), hex('#2f6e3a'), hex('#469650'), hex('#6fbf6c')];
const SHRUB: RGB[] = [hex('#2e3a22'), hex('#4f6338'), hex('#6e8350'), hex('#93a86c')];
const ROCK: RGB[] = [hex('#3a3633'), hex('#615b55'), hex('#8c857d'), hex('#bab3a9')];
const BASALT: RGB[] = [hex('#141012'), hex('#2a2224'), hex('#3d3335'), hex('#5a4e50')];
const LAVA: RGB[] = [hex('#b3260f'), hex('#ff6a1a'), hex('#ffc23a')];
const FLOWERS: RGB[] = [hex('#ffe46a'), hex('#ffffff'), hex('#ff8fb8'), hex('#a7b8ff'), hex('#ff6b5a')];

interface BiomeArt {
  style: string;
  water: boolean;
  fresh: boolean;
  lo: RGB;
  mid: RGB;
  hi: RGB;
}

interface Prep {
  reg: ContentRegistry;
  seed: number;
  biomes: BiomeArt[];
  warpX: Float32Array;
  warpY: Float32Array;
  patch: Float32Array;
}

// Periodic value-noise tables (256×256 at 8 px/tile scale) for warping and texture.
const TP = 256;
function noiseTable(seed: number, cells: [number, number][]): Float32Array {
  const t = new Float32Array(TP * TP);
  let norm = 0;
  for (const [cell, amp] of cells) {
    const period = TP / cell;
    const h = (a: number, b: number) => (hash3(((a % period) + period) % period, ((b % period) + period) % period, seed + cell) & 1023) / 1023;
    for (let y = 0; y < TP; y++) {
      for (let x = 0; x < TP; x++) {
        const gx = Math.floor(x / cell);
        const gy = Math.floor(y / cell);
        let fx = x / cell - gx;
        let fy = y / cell - gy;
        fx = fx * fx * (3 - 2 * fx);
        fy = fy * fy * (3 - 2 * fy);
        const top = h(gx, gy) + (h(gx + 1, gy) - h(gx, gy)) * fx;
        const bot = h(gx, gy + 1) + (h(gx + 1, gy + 1) - h(gx, gy + 1)) * fx;
        t[y * TP + x]! += (top + (bot - top) * fy) * amp;
      }
    }
    norm += amp;
  }
  for (let i = 0; i < t.length; i++) t[i]! /= norm;
  return t;
}

let prepCache: Prep | null = null;
function prep(reg: ContentRegistry, seed: number): Prep {
  if (prepCache && prepCache.reg === reg && prepCache.seed === seed) return prepCache;
  const biomes = reg.biomes.map((b): BiomeArt => {
    const mid = hex(b.color);
    const alt = hex(b.colorAlt);
    return {
      style: b.style, water: b.kind === 'water', fresh: b.tags.includes('fresh'),
      lo: mul(mix(alt, mid, 0.3), 0.84), mid, hi: mix(mid, [255, 250, 215], 0.16),
    };
  });
  prepCache = {
    reg, seed, biomes,
    warpX: noiseTable(seed + 11, [[32, 1], [8, 0.35]]),
    warpY: noiseTable(seed + 23, [[32, 1], [8, 0.35]]),
    patch: noiseTable(seed + 37, [[64, 1], [16, 0.6], [4, 0.25]]),
  };
  return prepCache;
}

const M = 2; // margin tiles around the chunk
const R = CHUNK + 2 * M;

/** Paint chunk (cx, cy) into `out` (CHUNK*ppt square, RGBA). */
export function paintChunk(
  grid: WorldGrid, reg: ContentRegistry, cx: number, cy: number, env: ArtEnv, out: Uint8ClampedArray, ppt = TILE_PX,
): void {
  const P = prep(reg, env.seedHash);
  const size = CHUNK * ppt;
  const W = grid.width;
  const L = grid.layers;
  const swing = env.swing;

  // Region arrays with margin (clamped at world edges).
  const hR = new Float32Array(R * R);
  const wR = new Float32Array(R * R);
  const bR = new Uint8Array(R * R);
  const tR = new Float32Array(R * R);
  const vR = new Float32Array(R * R);
  for (let ry = 0; ry < R; ry++) {
    const wy = Math.min(grid.height - 1, Math.max(0, cy * CHUNK + ry - M));
    for (let rx = 0; rx < R; rx++) {
      const wx = Math.min(W - 1, Math.max(0, cx * CHUNK + rx - M));
      const i = wy * W + wx;
      const k = ry * R + rx;
      const b = L.biome[i]!;
      bR[k] = b;
      hR[k] = L.height[i]!;
      wR[k] = P.biomes[b]!.water ? 1 : 0;
      tR[k] = effectiveTemperature(L.temperature[i]!, L.height[i]!) + swing * 0.12;
      vR[k] = L.vegetation[i]! / 255;
    }
  }
  // Smooth (Gouraud) slope lighting: shade per tile from central differences, interpolated per pixel.
  const sR = new Float32Array(R * R);
  for (let ry = 0; ry < R; ry++) {
    for (let rx = 0; rx < R; rx++) {
      const hx0 = hR[ry * R + Math.max(0, rx - 1)]!;
      const hx1 = hR[ry * R + Math.min(R - 1, rx + 1)]!;
      const hy0 = hR[Math.max(0, ry - 1) * R + rx]!;
      const hy1 = hR[Math.min(R - 1, ry + 1) * R + rx]!;
      const hh = hR[ry * R + rx]!;
      const relief = 0.016 + landHeight01(hh) * 0.02;
      const v = 1 - ((hx1 - hx0) + (hy1 - hy0)) * relief;
      sR[ry * R + rx] = v < 0.6 ? 0.6 : v > 1.32 ? 1.32 : v;
    }
  }
  const waterMask = new Uint8Array(size * size);

  // ------------------------------------------------------------ ground pass
  const inv = 1 / ppt;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      // world pixel coordinate at the fixed 8 px/tile texture scale
      const gx = ((cx * CHUNK * 8 + ((px + 0.5) * 8) / ppt) | 0) & (TP - 1);
      const gy = ((cy * CHUNK * 8 + ((py + 0.5) * 8) / ppt) | 0) & (TP - 1);
      const ti = gy * TP + gx;
      const wxn = P.warpX[ti]! - 0.5;
      const wyn = P.warpY[ti]! - 0.5;
      const sx = M + (px + 0.5) * inv + wxn * 0.8;
      const sy = M + (py + 0.5) * inv + wyn * 0.8;
      let u = sx - 0.5;
      let v = sy - 0.5;
      if (u < 0) u = 0;
      if (v < 0) v = 0;
      if (u > R - 1.001) u = R - 1.001;
      if (v > R - 1.001) v = R - 1.001;
      const i0 = u | 0;
      const j0 = v | 0;
      const fu = u - i0;
      const fv = v - j0;
      const k00 = j0 * R + i0;
      const k10 = k00 + 1;
      const k01 = k00 + R;
      const k11 = k01 + 1;
      const w00 = (1 - fu) * (1 - fv);
      const w10 = fu * (1 - fv);
      const w01 = (1 - fu) * fv;
      const w11 = fu * fv;
      const water = wR[k00]! * w00 + wR[k10]! * w10 + wR[k01]! * w01 + wR[k11]! * w11;
      const h = hR[k00]! * w00 + hR[k10]! * w10 + hR[k01]! * w01 + hR[k11]! * w11;
      const temp = tR[k00]! * w00 + tR[k10]! * w10 + tR[k01]! * w01 + tR[k11]! * w11;
      const isWater = water > 0.5;
      // dominant biome among corners of the matching kind
      let best = k00;
      let bw = -1;
      const pick = (k: number, w: number) => {
        if ((wR[k]! > 0.5) === isWater && w > bw) {
          bw = w;
          best = k;
        }
      };
      pick(k00, w00);
      pick(k10, w10);
      pick(k01, w01);
      pick(k11, w11);
      // Land biome borders use a stronger warp so patches look organic, not square.
      if (!isWater) {
        const bx = Math.min(R - 1, Math.max(0, (M + (px + 0.5) * inv + wxn * 2.6) | 0));
        const by = Math.min(R - 1, Math.max(0, (M + (py + 0.5) * inv + wyn * 2.6) | 0));
        const kb = by * R + bx;
        if (wR[kb]! < 0.5) best = kb;
      }
      const bi = bR[best]!;
      const art = P.biomes[bi]!;
      const pn = P.patch[ti]!; // painterly patch noise 0..1
      const fine = (hash3(cx * size + px, cy * size + py, env.seedHash) & 255) / 255;
      let col: RGB;
      const o = (py * size + px) * 4;

      if (isWater) {
        waterMask[py * size + px] = 1;
        const fresh = art.fresh;
        let depth = fresh ? 0.08 + Math.min(1, (water - 0.5) * 2) * 0.32 : Math.min(1, Math.max(0, (SEA_LEVEL - h) / (SEA_LEVEL * 0.75)));
        depth = Math.min(1, depth + (pn - 0.5) * 0.12);
        const frozen = (fresh && temp < 0.12) || temp < 0.03;
        if (frozen) {
          col = pn > 0.55 ? ICE : mix(ICE, ICE_DARK, (0.55 - pn) * 1.2);
          if (fine > 0.93) col = SNOW;
        } else {
          const shallow = fresh ? FRESH_SHALLOW : WATER_SHALLOW;
          col = depth < 0.3 ? mix(shallow, WATER_MID, depth / 0.3) : mix(WATER_MID, WATER_DEEP, Math.min(1, (depth - 0.3) / 0.6));
          // shoreline foam & bright shallows
          if (water < 0.56) col = mix(col, FOAM, (0.56 - water) / 0.06 * (0.55 + 0.45 * pn));
          else if (water < 0.66) col = mix(col, shallow, (0.66 - water) / 0.1 * 0.6);
          // gentle wave streaks
          const streak = Math.abs(((gy + pn * 40) % 24) - 12);
          if (ppt >= 4 && streak < 0.9 && pn > 0.45 && depth > 0.15) col = mix(col, FOAM, 0.18);
          col = mul(col, 0.97 + fine * 0.06);
        }
      } else {
        // painterly ground: lo/mid/hi bands from patch noise, plus fine grain
        const t = pn + (fine - 0.5) * 0.18;
        col = t < 0.42 ? mix(art.lo, art.mid, t / 0.42) : mix(art.mid, art.hi, Math.min(1, (t - 0.42) / 0.5));
        // forest floors are darker under the canopy
        const veg = vR[best]!;
        if (art.style === 'forest' || art.style === 'jungle' || art.style === 'conifer') col = mul(col, 0.86 - veg * 0.1);
        if (art.style === 'grass' || art.style === 'savanna' || art.style === 'tundra') {
          col = mix(col, mul(col, 0.88), veg * 0.5 * (1 - pn));
          // seasonal grass: golden in autumn, faded in winter, fresh in spring
          if (env.seasonIndex === 3) col = mix(col, DORMANT, 0.42);
          else if (env.seasonIndex === 2) col = mix(col, AUTUMN_GRASS, 0.22);
          else if (env.seasonIndex === 0) col = mix(col, SPRING_GRASS, 0.08);
          // blade texture up close
          if (ppt >= 8 && (fine > 0.9 || (fine < 0.05 && pn > 0.5))) col = mul(col, fine > 0.9 ? 0.86 : 1.1);
        }
        if (art.style === 'lava') {
          const crack = P.patch[((gy * 3) & (TP - 1)) * TP + ((gx * 3) & (TP - 1))]!;
          if (Math.abs(crack - 0.5) < 0.018 && h > SEA_LEVEL + 35) col = crack > 0.5 ? LAVA[1]! : LAVA[2]!;
        }
        if (art.style === 'swamp' && pn > 0.62 && fine > 0.35) col = mix(col, hex('#3f7e8c'), 0.65);
        // slope lighting (light from north-west)
        const shade = sR[k00]! * w00 + sR[k10]! * w10 + sR[k01]! * w01 + sR[k11]! * w11;
        // wet edge along water
        if (water > 0.36) col = mix(col, art.style === 'beach' || art.style === 'sand' || art.style === 'dunes' ? WET_SAND : mul(col, 0.8), (water - 0.36) / 0.14 * 0.7);
        // snow cover
        const snowLine = 0.16 + (pn - 0.5) * 0.05;
        if (temp < snowLine && art.style !== 'lava') {
          const s = Math.min(1, (snowLine - temp) / 0.03);
          col = mix(col, fine > 0.9 ? SNOW_SHADE : SNOW, s);
        }
        col = mul(col, shade);
      }
      out[o] = col[0] > 255 ? 255 : col[0];
      out[o + 1] = col[1] > 255 ? 255 : col[1];
      out[o + 2] = col[2] > 255 ? 255 : col[2];
      out[o + 3] = 255;
    }
  }

  // ------------------------------------------------------------ object pass
  if (ppt >= 4) paintObjects(grid, reg, P, cx, cy, env, out, ppt, waterMask, vR, tR);
  else paintMidCanopy(P, cx, cy, out, ppt, bR, vR, tR, waterMask, env);
}

/** Far zoom: speckled canopy so forests read as forests without individual trees. */
function paintMidCanopy(P: Prep, cx: number, cy: number, out: Uint8ClampedArray, ppt: number, bR: Uint8Array, vR: Float32Array, tR: Float32Array, waterMask: Uint8Array, env: ArtEnv): void {
  const size = CHUNK * ppt;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      if (waterMask[py * size + px]) continue;
      const k = (M + ((py / ppt) | 0)) * R + M + ((px / ppt) | 0);
      const art = P.biomes[bR[k]!]!;
      const veg = vR[k]!;
      const r = (hash3((cx * size + px) >> 1, (cy * size + py) >> 1, env.seedHash + 5) & 1023) / 1023;
      let pal: RGB[] | null = null;
      let dens = 0;
      if (art.style === 'forest') {
        pal = LEAVES[env.seasonIndex]![0]!;
        dens = 0.3 + veg * 0.5;
      } else if (art.style === 'jungle') {
        pal = JUNGLE;
        dens = 0.85;
      } else if (art.style === 'conifer') {
        pal = CONIFER;
        dens = 0.3 + veg * 0.5;
      } else if (art.style === 'swamp') {
        pal = SHRUB;
        dens = veg * 0.3;
      }
      if (!pal || r > dens) continue;
      const o = (py * size + px) * 4;
      const snowy = tR[k]! < 0.16;
      const c = snowy && r < dens * 0.4 ? SNOW : r < dens * 0.5 ? pal[1]! : pal[2]!;
      // blend so the canopy reads as texture, not static
      out[o] = (out[o]! + c[0] * 2) / 3;
      out[o + 1] = (out[o + 1]! + c[1] * 2) / 3;
      out[o + 2] = (out[o + 2]! + c[2] * 2) / 3;
    }
  }
}

// ---------------------------------------------------------------- objects
function paintObjects(
  grid: WorldGrid, reg: ContentRegistry, P: Prep, cx: number, cy: number, env: ArtEnv, out: Uint8ClampedArray, ppt: number,
  waterMask: Uint8Array, vR: Float32Array, tR: Float32Array,
): void {
  const size = CHUNK * ppt;
  const s = ppt / 8;
  const season = env.seasonIndex;
  const L = grid.layers;
  const W = grid.width;

  const put = (x: number, y: number, c: RGB) => {
    x |= 0;
    y |= 0;
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const o = (y * size + x) * 4;
    out[o] = c[0];
    out[o + 1] = c[1];
    out[o + 2] = c[2];
  };
  const darken = (x: number, y: number, k: number) => {
    x |= 0;
    y |= 0;
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const o = (y * size + x) * 4;
    out[o] = out[o]! * k;
    out[o + 1] = out[o + 1]! * k;
    out[o + 2] = out[o + 2]! * (k + 0.06);
  };
  const shadow = (x: number, y: number, rx: number, ry: number) => {
    for (let yy = -Math.ceil(ry); yy <= Math.ceil(ry); yy++)
      for (let xx = -Math.ceil(rx); xx <= Math.ceil(rx); xx++)
        if ((xx * xx) / (rx * rx) + (yy * yy) / (ry * ry) <= 1) darken(x + xx, y + yy, SHADOW_K);
  };
  /** Toon-shaded blob (canopy, bush, rock): light from upper-left, dark rim. */
  const blob = (x: number, y: number, rx: number, ry: number, pal: RGB[], snowy: boolean, seed: number) => {
    const ix = Math.ceil(rx);
    const iy = Math.ceil(ry);
    for (let yy = -iy; yy <= iy; yy++) {
      for (let xx = -ix; xx <= ix; xx++) {
        const d = (xx * xx) / (rx * rx) + (yy * yy) / (ry * ry);
        if (d > 1) continue;
        // bumpy edge
        if (d > 0.72 && (hash3(xx + 64, yy + 64, seed) & 3) === 0) continue;
        const l = 0.55 - (xx / rx) * 0.32 - (yy / ry) * 0.42 + ((hash3(xx, yy, seed + 1) & 15) - 7) * 0.012;
        let c = d > 0.8 ? pal[0]! : l > 0.78 ? pal[3]! : l > 0.5 ? pal[2]! : pal[1]!;
        if (snowy && yy < -ry * 0.15 && l > 0.45) c = l > 0.7 ? SNOW : SNOW_SHADE;
        put(x + xx, y + yy, c);
      }
    }
  };
  const trunk = (x: number, y0: number, y1: number, w: number) => {
    for (let y = y0; y <= y1; y++) for (let k = 0; k < w; k++) put(x + k, y, k === 0 ? TRUNK : TRUNK_DARK);
  };

  const deciduous = (x: number, y: number, r: number, h: number, snowy: boolean) => {
    shadow(x + r * 0.55, y + 0.4 * s, r * 1.05, r * 0.42);
    if (season === 3 && !snowy) {
      // bare winter tree
      trunk(x, y - r * 1.6, y, Math.max(1, Math.round(s)));
      for (let k = 0; k < 3; k++) {
        const dir = (h >> k) & 1 ? 1 : -1;
        for (let t = 0; t < r * 0.9; t++) put(x + dir * t, y - r * 0.9 - k * r * 0.35 - t * 0.7, TRUNK_DARK);
      }
      return;
    }
    trunk(x, y - r * 0.6, y, Math.max(1, Math.round(s * 1.2)));
    const variants = LEAVES[season]!;
    let pal = variants[h % variants.length]!;
    if (season === 0 && (h & 15) === 0) pal = BLOSSOM;
    blob(x + 0.5, y - r * 1.15, r, r * 0.92, pal, snowy, h);
    if (r > 2.5) blob(x - r * 0.45, y - r * 1.45, r * 0.6, r * 0.55, pal, snowy, h + 7);
  };
  const conifer = (x: number, y: number, hgt: number, snowy: boolean, seed: number) => {
    const w = hgt * 0.42;
    shadow(x + w * 0.7, y + 0.3 * s, w * 1.1, w * 0.4);
    trunk(x, y - hgt * 0.12, y, Math.max(1, Math.round(s)));
    const tiers = 3;
    for (let yy = 0; yy < hgt; yy++) {
      const f = yy / hgt; // 0 top → 1 bottom
      const tier = (f * tiers) % 1;
      const half = w * (0.25 + 0.75 * f) * (0.55 + 0.45 * tier);
      for (let xx = -Math.ceil(half); xx <= Math.ceil(half); xx++) {
        if (Math.abs(xx) > half) continue;
        const edge = Math.abs(xx) > half - 1;
        const lit = xx < 0;
        let c = edge ? CONIFER[0]! : lit ? (tier < 0.35 ? CONIFER[3]! : CONIFER[2]!) : CONIFER[1]!;
        if (snowy && tier < 0.4 && !edge) c = lit ? SNOW : SNOW_SHADE;
        if (!edge && (hash3(xx, yy, seed) & 7) === 0) c = CONIFER[lit ? 2 : 0]!;
        put(x + xx, y - hgt * 0.12 - (hgt - yy), c);
      }
    }
  };
  const acacia = (x: number, y: number, r: number, snowy: boolean, seed: number) => {
    shadow(x + r * 0.4, y + 0.3 * s, r * 1.2, r * 0.35);
    for (let t = 0; t < r * 1.3; t++) put(x + (t > r * 0.7 ? (t - r * 0.7) * 0.6 : 0), y - t, TRUNK);
    blob(x + r * 0.3, y - r * 1.45, r * 1.35, r * 0.48, ACACIA, snowy, seed);
  };
  const palm = (x: number, y: number, r: number, seed: number) => {
    shadow(x + r * 0.6, y + 0.3 * s, r * 0.9, r * 0.35);
    const lean = (seed & 1 ? 1 : -1) * 0.3;
    let tx = x;
    let ty = y;
    for (let t = 0; t < r * 1.8; t++) {
      tx = x + lean * t * (t / (r * 1.8));
      ty = y - t;
      put(tx, ty, (t | 0) % 3 === 0 ? TRUNK_DARK : TRUNK);
    }
    for (let f = 0; f < 5; f++) {
      const ang = -Math.PI / 2 + (f - 2) * 0.75;
      for (let t = 0; t < r * 1.25; t++) {
        const fx = tx + Math.cos(ang) * t;
        const fy = ty + Math.sin(ang) * t * 0.6 + (t * t) / (r * 3.2);
        put(fx, fy, t < r * 0.4 ? PALM[3]! : PALM[2]!);
        put(fx, fy + 1, PALM[0]!);
      }
    }
  };
  const cactus = (x: number, y: number, hgt: number, seed: number) => {
    shadow(x + 2 * s, y + 0.3 * s, 2.2 * s, 0.8 * s);
    const w = Math.max(2, Math.round(1.6 * s));
    for (let t = 0; t < hgt; t++) for (let k = 0; k < w; k++) put(x + k, y - t, k === 0 ? CACTUS[3]! : CACTUS[1]!);
    const armY = y - hgt * 0.55;
    const side = seed & 1 ? 1 : -1;
    for (let t = 0; t < 2.5 * s; t++) put(x + (side > 0 ? w + t : -1 - t), armY, CACTUS[2]!);
    for (let t = 0; t < hgt * 0.35; t++) put(x + (side > 0 ? w + 2.5 * s : -1 - 2.5 * s), armY - t, CACTUS[side > 0 ? 1 : 3]!);
  };
  const peak = (x: number, y: number, w: number, hgt: number, snowLine: number, seed: number) => {
    // soft base shadow on the right
    for (let yy = 0; yy < hgt; yy++) {
      const f = yy / hgt; // 0 at summit
      const half = w * (0.08 + 0.92 * f) + ((hash3(yy, 3, seed) & 3) - 1.5) * 0.3 * s;
      const ridge = Math.sin(yy * 0.7 + seed) * 0.6 * s * f;
      for (let xx = Math.floor(-half); xx <= Math.ceil(half); xx++) {
        const right = xx > ridge;
        const edge = Math.abs(xx) >= half - 0.8;
        let c: RGB;
        const sl = snowLine + ((hash3(xx, 7, seed) & 7) - 3.5) * 0.015;
        if (f < sl) c = right ? SNOW_SHADE : SNOW;
        else c = right ? ROCK[1]! : (hash3(xx, yy, seed) & 7) === 0 ? ROCK[2]! : ROCK[3]!;
        if (edge) c = f < snowLine ? ICE_DARK : ROCK[0]!;
        put(x + xx, y - hgt + yy, c);
      }
    }
  };
  const rock = (x: number, y: number, r: number, pal: RGB[], snowy: boolean, seed: number) => {
    shadow(x + r * 0.5, y + 0.2 * s, r, r * 0.4);
    blob(x, y - r * 0.5, r, r * 0.7, pal, snowy, seed);
  };
  const reeds = (x: number, y: number, seed: number) => {
    for (let k = 0; k < 4; k++) {
      const hh = (3 + (hash3(k, seed, 9) & 3)) * s;
      for (let t = 0; t < hh; t++) put(x + k * 1.3 * s, y - t, t > hh - 2 ? hex('#8a6a3a') : SHRUB[2]!);
    }
  };

  // Iterate tiles (with margin, objects may overhang) in depth order.
  const MO = 2;
  const x0 = cx * CHUNK - MO;
  const y0 = cy * CHUNK - MO;
  for (let ty = y0; ty < cy * CHUNK + CHUNK + MO; ty++) {
    if (ty < 0 || ty >= grid.height) continue;
    for (let tx = x0; tx < cx * CHUNK + CHUNK + MO; tx++) {
      if (tx < 0 || tx >= W) continue;
      const i = ty * W + tx;
      const bi = L.biome[i]!;
      const art = P.biomes[bi]!;
      if (art.water) continue;
      const hsh = hash3(tx, ty, env.seedHash + 101);
      const r1 = (hsh & 1023) / 1023;
      const r2 = ((hsh >>> 10) & 1023) / 1023;
      const r3 = ((hsh >>> 20) & 1023) / 1023;
      const veg = L.vegetation[i]! / 255;
      const temp = effectiveTemperature(L.temperature[i]!, L.height[i]!) + env.swing * 0.12;
      const snowy = temp < 0.16;
      // pixel anchor in chunk space
      const ax = (tx - cx * CHUNK + 0.2 + r2 * 0.6) * ppt;
      const ay = (ty - cy * CHUNK + 0.45 + r3 * 0.5) * ppt;
      // don't stand objects in the water near coasts
      const mx = ax | 0;
      const my = ay | 0;
      if (mx >= 0 && my >= 0 && mx < size && my < size && waterMask[my * size + mx]) continue;
      const lh = landHeight01(L.height[i]!);
      switch (art.style) {
        case 'forest': {
          if (r1 > 0.25 + veg * 0.8) break;
          deciduous(ax, ay, (2.6 + r2 * 1.4) * s, hsh, snowy);
          if (veg > 0.6 && r3 > 0.45) deciduous(ax + (r3 > 0.7 ? -3 : 3) * s, ay - 2.5 * s, (2.2 + r1) * s, hsh >>> 3, snowy);
          break;
        }
        case 'jungle':
          deciduousJungle(ax, ay, (3.4 + r2 * 1.6) * s, hsh, snowy);
          if (r3 > 0.5) palm(ax - 2 * s, ay - 3 * s, (3 + r1) * s, hsh);
          break;
        case 'conifer':
          if (r1 < 0.3 + veg * 0.75) conifer(ax, ay, (7 + r2 * 4) * s, snowy, hsh);
          if (veg > 0.65 && r3 > 0.55) conifer(ax + 3.5 * s, ay - 2 * s, (6 + r1 * 3) * s, snowy, hsh >>> 2);
          break;
        case 'grass':
          if (r1 < veg * 0.1) deciduous(ax, ay, (2.2 + r2) * s, hsh, snowy);
          else if (!snowy && r1 < 0.55) {
            const gx = ax;
            const gy = ay;
            const flower = (season === 0 || season === 1) && r3 < 0.25;
            put(gx, gy, flower ? FLOWERS[hsh % FLOWERS.length]! : mix(art.hi, [255, 255, 200], 0.15));
            put(gx + s, gy - s, mix(art.hi, [255, 255, 200], 0.3));
            if (flower && s >= 1) put(gx + 1, gy, FLOWERS[(hsh >>> 3) % FLOWERS.length]!);
          }
          break;
        case 'savanna':
          if (r1 < veg * 0.28) acacia(ax, ay, (2.6 + r2) * s, snowy, hsh);
          else if (r1 < 0.6) put(ax, ay, hex('#d8c36a'));
          break;
        case 'dunes':
        case 'sand':
          if (r1 < 0.035 + veg * 0.2) cactus(ax, ay, (5 + r2 * 3) * s, hsh);
          else if (r1 < 0.06) rock(ax, ay, 1.6 * s, ROCK, false, hsh);
          break;
        case 'beach':
          if (temp > 0.55 && r1 < 0.06) palm(ax, ay, (3 + r2) * s, hsh);
          else if (r1 < 0.08) put(ax, ay, hex('#fff4e0'));
          break;
        case 'rock': {
          if (lh > 0.5 && r1 < 0.3) {
            const hgt = (8 + lh * 14 + r2 * 8) * s;
            peak(ax, ay + 2 * s, hgt * 0.75, hgt, snowy ? 0.55 : lh > 0.75 ? 0.35 : 0.0, hsh);
          } else if (r1 < 0.4) rock(ax, ay, (1.8 + r2 * 1.5) * s, ROCK, snowy, hsh);
          else if (r1 < 0.4 + veg * 0.6) conifer(ax, ay, (5 + r2 * 3) * s, snowy, hsh);
          break;
        }
        case 'snow':
          if (lh > 0.55 && r1 < 0.28) {
            const hgt = (9 + lh * 12 + r2 * 6) * s;
            peak(ax, ay + 2 * s, hgt * 0.75, hgt, 0.7, hsh);
          } else if (r1 < 0.08) rock(ax, ay, 1.6 * s, ROCK, true, hsh);
          break;
        case 'tundra':
          if (r1 < veg * 0.55) rock(ax, ay, (1.4 + r2) * s, SHRUB, snowy, hsh);
          else if (r1 < veg * 0.7) rock(ax, ay, 1.4 * s, ROCK, snowy, hsh);
          break;
        case 'swamp':
          if (r1 < veg * 0.5) reeds(ax - 2 * s, ay, hsh);
          else if (r1 < veg * 0.75) deciduous(ax, ay, (2.2 + r2) * s, hsh, snowy);
          break;
        case 'lava':
          if (lh > 0.45 && r1 < 0.25) {
            const hgt = (8 + lh * 10) * s;
            peak(ax, ay + 2 * s, hgt * 0.8, hgt, 0, hsh);
            // glowing crater
            for (let k = -1; k <= 1; k++) put(ax + k * s, ay + 2 * s - hgt, LAVA[2]!);
          } else if (r1 < 0.3) rock(ax, ay, (1.6 + r2) * s, BASALT, false, hsh);
          break;
      }
    }
  }
  void reg;
  void vR;
  void tR;

  function deciduousJungle(x: number, y: number, r: number, h: number, snowy: boolean) {
    shadow(x + r * 0.5, y + 0.4 * s, r * 1.1, r * 0.45);
    trunk(x, y - r * 0.5, y, Math.max(1, Math.round(s * 1.4)));
    blob(x, y - r * 1.05, r, r * 0.9, JUNGLE, snowy, h);
    blob(x + r * 0.55, y - r * 1.35, r * 0.65, r * 0.55, JUNGLE, snowy, h + 3);
  }
}
