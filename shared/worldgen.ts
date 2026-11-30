// Procedural world generation. Pure and deterministic: same params + same
// content registry => identical world (verified by tests).
import { Simplex2 } from './noise.ts';
import { Rng, hash3, hashString, naturalVegetation } from './rng.ts';
import type { ContentRegistry } from './content/registry.ts';
import {
  FLAG_COAST, MAX_HEIGHT, SEA_LEVEL, WorldGrid, effectiveTemperature, landHeight01, type WorldGenParams,
} from './world.ts';

export interface GenerateOptions {
  /** Optional imported grayscale heightmap (width*height bytes, 0 = deepest). */
  heightmap?: Uint8Array;
  onProgress?: (stage: string, fraction: number) => void;
}

export interface GenerateReport {
  ms: number;
  rivers: number;
  lakes: number;
  volcanoes: number;
  landFraction: number;
}

const N4 = [1, 0, -1, 0, 0, 1, 0, -1];

export function generateWorld(
  params: WorldGenParams,
  reg: ContentRegistry,
  opts: GenerateOptions = {},
): { grid: WorldGrid; report: GenerateReport } {
  const t0 = performance.now();
  const { width: W, height: H, seed } = params;
  const grid = new WorldGrid(W, H);
  const N = W * H;
  const rng = new Rng(`${seed}:gen`);
  const nHeight = new Simplex2(`${seed}:height`);
  const nDetail = new Simplex2(`${seed}:detail`);
  const nRidge = new Simplex2(`${seed}:ridge`);
  const nClimate = new Simplex2(`${seed}:climate`);
  const nRain = new Simplex2(`${seed}:rain`);
  const seedHash = hashString(seed);
  const progress = opts.onProgress ?? (() => {});
  const dim = Math.max(W, H);
  // Octave count scales with resolution so small maps stay fast and big maps get detail.
  const oct = Math.min(8, Math.max(5, Math.round(Math.log2(dim)) - 2));

  // ---- 1. Elevation -------------------------------------------------------
  progress('elevation', 0);
  const elev = new Float32Array(N);
  if (opts.heightmap) {
    if (opts.heightmap.length !== N) throw new Error('Heightmap size does not match world size');
    for (let i = 0; i < N; i++) {
      const x = i % W;
      const y = (i / W) | 0;
      elev[i] = opts.heightmap[i]! / 255 + nDetail.noise(x / 9, y / 9) * 0.015;
    }
  } else {
    for (let y = 0; y < H; y++) {
      const v = y / dim;
      const fy = (2 * y) / H - 1;
      for (let x = 0; x < W; x++) {
        const u = x / dim;
        const fx = (2 * x) / W - 1;
        const edge = Math.max(Math.abs(fx), Math.abs(fy));
        const edgeFall = edge ** 4;
        const radial = Math.sqrt(fx * fx + fy * fy) / Math.SQRT2;
        let e: number;
        switch (params.shape) {
          case 'pangaea':
            e = nHeight.fbm(u * 2.6, v * 2.6, oct) * 0.55 + (0.55 - radial * 1.25) - edgeFall * 0.3;
            break;
          case 'archipelago':
            e = nHeight.fbm(u * 5.5, v * 5.5, oct) * 0.85 + nDetail.fbm(u * 14, v * 14, 3) * 0.2 - edgeFall * 0.45;
            break;
          case 'islands':
            e = nHeight.fbm(u * 8.5, v * 8.5, oct) * 0.9 - edgeFall * 0.5;
            break;
          default:
            e = nHeight.fbm(u * 2.4, v * 2.4, oct) * 0.8 + nDetail.fbm(u * 7 + 31, v * 7 + 17, 4) * 0.25 - edgeFall * 0.55;
        }
        // Mountain chains: ridged noise masked to some regions.
        const mask = nRidge.fbm(u * 1.7 + 50, v * 1.7 + 50, 3);
        if (mask > 0) e += nRidge.ridged(u * 4.5, v * 4.5, 5) * 0.55 * Math.min(1, mask * 2.2) * Math.max(0, e + 0.3);
        elev[y * W + x] = e;
      }
    }
  }

  // Sea level from the requested water ratio (quantile of a sample).
  const sample: number[] = [];
  const stride = Math.max(1, Math.floor(N / 40000));
  for (let i = 0; i < N; i += stride) sample.push(elev[i]!);
  sample.sort((a, b) => a - b);
  const q = (f: number) => sample[Math.min(sample.length - 1, Math.max(0, Math.floor(f * sample.length)))]!;
  const minE = sample[0]!;
  const maxE = sample[sample.length - 1]!;
  const seaE = q(Math.min(0.9, Math.max(0.05, params.waterRatio)));
  const hgt = grid.layers.height;
  for (let i = 0; i < N; i++) {
    const e = elev[i]!;
    let h: number;
    if (e < seaE) h = ((e - minE) / Math.max(1e-6, seaE - minE)) * (SEA_LEVEL - 1);
    else h = SEA_LEVEL + Math.pow((e - seaE) / Math.max(1e-6, maxE - seaE), 1.35) * (MAX_HEIGHT - SEA_LEVEL);
    hgt[i] = Math.max(0, Math.min(MAX_HEIGHT, Math.round(h)));
  }
  progress('elevation', 1);

  // ---- 2. Volcanoes -------------------------------------------------------
  const volcanic = new Uint8Array(N);
  const volcanoTarget = params.volcanoes >= 0 ? params.volcanoes : Math.round((N / 260000) * 2 + rng.next());
  let volcanoes = 0;
  const vscale = Math.max(0.6, dim / 512);
  for (let attempt = 0; attempt < volcanoTarget * 60 && volcanoes < volcanoTarget; attempt++) {
    const cx = rng.int(8, W - 9);
    const cy = rng.int(8, H - 9);
    if (landHeight01(hgt[cy * W + cx]!) < 0.2) continue;
    const r = rng.range(4, 9) * vscale;
    const R = Math.ceil(r * 1.4);
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (!grid.inBounds(x, y)) continue;
        const d = Math.sqrt(dx * dx + dy * dy);
        const wobble = 0.75 + 0.5 * (nDetail.noise(x / 4, y / 4) * 0.5 + 0.5);
        if (d > r * wobble) continue;
        const i = y * W + x;
        if (hgt[i]! < SEA_LEVEL) continue;
        volcanic[i] = 1;
        const cone = SEA_LEVEL + 95 - (d / r) * 70;
        hgt[i] = Math.min(MAX_HEIGHT, Math.max(hgt[i]!, Math.round(cone)));
      }
    }
    volcanoes++;
  }

  // Pre-rain field used to pick river sources (wet highlands).
  const rainField = (x: number, y: number) => 0.5 + nRain.fbm(x / dim * 3.5 + 400, y / dim * 3.5, 5) * 0.55;

  // ---- 3. Rivers & lakes --------------------------------------------------
  progress('rivers', 0);
  const river = new Uint8Array(N);
  const lake = new Uint8Array(N);
  const stamp = new Uint32Array(N);
  let landTiles = 0;
  for (let i = 0; i < N; i++) if (hgt[i]! >= SEA_LEVEL) landTiles++;
  const riverTarget = Math.round((landTiles / 10000) * params.riverDensity * 1.6);
  let rivers = 0;
  let lakes = 0;
  const isWet = (i: number) => hgt[i]! < SEA_LEVEL || river[i] === 1 || lake[i] === 1;
  for (let attempt = 1; attempt <= riverTarget * 25 && rivers < riverTarget; attempt++) {
    const sx = rng.int(2, W - 3);
    const sy = rng.int(2, H - 3);
    let cur = sy * W + sx;
    if (hgt[cur]! < SEA_LEVEL || volcanic[cur] || landHeight01(hgt[cur]!) < 0.22 || rainField(sx, sy) < 0.42) continue;
    if (isWet(cur)) continue;
    const path: number[] = [];
    let ended: 'joined' | 'lake' | 'stuck' = 'stuck';
    for (let step = 0; step < 6000; step++) {
      path.push(cur);
      stamp[cur] = attempt;
      const x = cur % W;
      const y = (cur / W) | 0;
      let best = -1;
      let bestH = Infinity;
      let joined = false;
      for (let k = 0; k < 8; k += 2) {
        const nx = x + N4[k]!;
        const ny = y + N4[k + 1]!;
        if (!grid.inBounds(nx, ny)) continue;
        const ni = ny * W + nx;
        if (stamp[ni] === attempt) continue;
        if (isWet(ni)) {
          joined = true;
          break;
        }
        const jitter = (hash3(nx, ny, attempt) & 255) / 255 * 0.9;
        const nh = hgt[ni]! + jitter;
        if (nh < bestH) {
          bestH = nh;
          best = ni;
        }
      }
      if (joined) {
        ended = 'joined';
        break;
      }
      if (best < 0) break;
      if (bestH > hgt[cur]! + 1.5) {
        // Local minimum: fill a lake.
        const lakeTiles = floodLake(grid, cur, hgt[cur]! + 2, 30 + rng.int(0, 140), lake, isWet);
        if (lakeTiles > 0) {
          lakes++;
          ended = 'lake';
        }
        break;
      }
      cur = best;
    }
    if (ended === 'stuck' || path.length < 14) continue;
    rivers++;
    const wideFrom = path.length > 90 ? Math.floor(path.length * 0.55) : Infinity;
    for (let p = 0; p < path.length; p++) {
      const i = path[p]!;
      river[i] = 1;
      volcanic[i] = 0;
      if (p >= wideFrom) {
        const x = i % W;
        const y = (i / W) | 0;
        const next = path[Math.min(path.length - 1, p + 1)]!;
        const horizontal = Math.abs(next - i) === 1;
        const wx = horizontal ? x : x + 1;
        const wy = horizontal ? y + 1 : y;
        if (grid.inBounds(wx, wy) && hgt[wy * W + wx]! >= SEA_LEVEL) river[wy * W + wx] = 1;
      }
    }
  }
  progress('rivers', 1);

  // ---- 4. Distance to fresh/salt water ------------------------------------
  const dist = waterDistance(grid, (i) => isWet(i));

  // ---- 5. Climate & classification -----------------------------------------
  progress('climate', 0);
  const temp = grid.layers.temperature;
  const rain = grid.layers.rainfall;
  const biome = grid.layers.biome;
  const fert = grid.layers.fertility;
  const veg = grid.layers.vegetation;
  const flags = grid.layers.flags;
  const g = reg.gen;
  for (let y = 0; y < H; y++) {
    const lat = Math.abs(y / H - 0.5) * 2;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const u = x / dim;
      const v = y / dim;
      let t = 1.02 - Math.pow(lat, 1.25) * 0.98 + nClimate.fbm(u * 3 + 200, v * 3 + 200, 4) * 0.13 + params.temperatureOffset;
      t = clamp01(t);
      temp[i] = Math.round(t * 255);
      const moist = 0.24 * (1 - Math.min(dist[i]! / 28, 1));
      const hadley = 0.16 * Math.exp(-(((lat - 0.42) / 0.12) ** 2)); // dry subtropical belts
      const r = clamp01(rainField(x, y) + moist - hadley + params.rainfallOffset);
      rain[i] = Math.round(r * 255);

      const h = hgt[i]!;
      let b: number;
      if (h < SEA_LEVEL) b = h < SEA_LEVEL * 0.6 ? g.deepWater : g.shallowWater;
      else if (lake[i]) b = g.lake;
      else if (river[i]) b = g.river;
      else if (volcanic[i]) b = g.volcanic;
      else b = reg.classifyLand(landHeight01(h), effectiveTemperature(temp[i]!, h), r);
      biome[i] = b;
    }
  }
  progress('climate', 1);

  // ---- 6. Coasts and beaches ------------------------------------------------
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (hgt[i]! < SEA_LEVEL || reg.isWater(biome[i]!)) continue;
      let coast = false;
      for (let k = 0; k < 8; k += 2) {
        const nx = x + N4[k]!;
        const ny = y + N4[k + 1]!;
        if (grid.inBounds(nx, ny) && hgt[ny * W + nx]! < SEA_LEVEL) coast = true;
      }
      if (!coast) continue;
      flags[i]! |= FLAG_COAST;
      const bdef = reg.biomes[biome[i]!]!;
      const cold = effectiveTemperature(temp[i]!, hgt[i]!) < 0.25;
      if (!cold && bdef.placement === 'classified' && landHeight01(hgt[i]!) < 0.07) biome[i] = g.beach;
    }
  }

  // ---- 7. Fertility, vegetation, resources ---------------------------------
  progress('resources', 0);
  for (let i = 0; i < N; i++) {
    const bdef = reg.biomes[biome[i]!]!;
    if (bdef.kind === 'water') {
      fert[i] = 0;
      veg[i] = 0;
      continue;
    }
    const near = dist[i]! < 5 ? 0.18 : 0;
    fert[i] = Math.round(clamp01(bdef.fertility * (0.6 + 0.5 * (rain[i]! / 255)) + near) * 255);
    veg[i] = naturalVegetation(bdef.maxVegetation, i % W, (i / W) | 0, seedHash);
  }
  placeResources(grid, reg, seed);
  progress('resources', 1);

  let land = 0;
  for (let i = 0; i < N; i++) if (!reg.isWater(biome[i]!)) land++;
  return {
    grid,
    report: { ms: Math.round(performance.now() - t0), rivers, lakes, volcanoes, landFraction: land / N },
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function floodLake(
  grid: WorldGrid, start: number, level: number, maxTiles: number, lake: Uint8Array, isWet: (i: number) => boolean,
): number {
  const W = grid.width;
  const hgt = grid.layers.height;
  const queue = [start];
  const seen = new Set<number>([start]);
  const tiles: number[] = [];
  while (queue.length && tiles.length < maxTiles) {
    const i = queue.shift()!;
    tiles.push(i);
    const x = i % W;
    const y = (i / W) | 0;
    for (let k = 0; k < 8; k += 2) {
      const nx = x + N4[k]!;
      const ny = y + N4[k + 1]!;
      if (!grid.inBounds(nx, ny)) continue;
      const ni = ny * W + nx;
      if (seen.has(ni) || isWet(ni) || hgt[ni]! > level) continue;
      seen.add(ni);
      queue.push(ni);
    }
  }
  if (tiles.length < 4) return 0;
  for (const i of tiles) lake[i] = 1;
  return tiles.length;
}

/** Multi-source BFS distance (capped at 255) from tiles where isSource(i). */
export function waterDistance(grid: WorldGrid, isSource: (i: number) => boolean): Uint8Array {
  const W = grid.width;
  const N = grid.size;
  const dist = new Uint8Array(N).fill(255);
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < N; i++) {
    if (isSource(i)) {
      dist[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++]!;
    const d = dist[i]! + 1;
    if (d >= 255) continue;
    const x = i % W;
    const y = (i / W) | 0;
    for (let k = 0; k < 8; k += 2) {
      const nx = x + N4[k]!;
      const ny = y + N4[k + 1]!;
      if (!grid.inBounds(nx, ny)) continue;
      const ni = ny * W + nx;
      if (dist[ni]! <= d) continue;
      dist[ni] = d;
      queue[tail++] = ni;
    }
  }
  return dist;
}

function placeResources(grid: WorldGrid, reg: ContentRegistry, seed: string): void {
  const W = grid.width;
  const N = grid.size;
  const { biome, height, resource } = grid.layers;
  const fields = reg.resources.map((r) => {
    const noise = new Simplex2(`${seed}:res:${r.id}`);
    const sample: number[] = [];
    const rng = new Rng(`${seed}:resq:${r.id}`);
    for (let s = 0; s < 3000; s++) sample.push(noise.fbm(rng.range(0, 4000) / r.veinScale, rng.range(0, 4000) / r.veinScale, 2));
    sample.sort((a, b) => a - b);
    const thr = sample[Math.floor((1 - r.abundance) * (sample.length - 1))]!;
    return { r, noise, thr, tags: new Set(r.biomeTags) };
  });
  const biomeTags = reg.biomes.map((b) => new Set(b.tags));
  for (let i = 0; i < N; i++) {
    const b = biome[i]!;
    if (reg.isWater(b)) continue;
    const x = i % W;
    const y = (i / W) | 0;
    const lh = landHeight01(height[i]!);
    let best = 0;
    let bestMargin = 0;
    for (let k = 0; k < fields.length; k++) {
      const f = fields[k]!;
      if (lh < f.r.minHeight) continue;
      if (f.tags.size) {
        let ok = false;
        for (const t of f.tags) if (biomeTags[b]!.has(t)) ok = true;
        if (!ok) continue;
      }
      const v = f.noise.fbm(x / f.r.veinScale, y / f.r.veinScale, 2);
      const margin = v - f.thr;
      if (margin > bestMargin) {
        bestMargin = margin;
        best = k + 1;
      }
    }
    resource[i] = best;
  }
}
