// Procedural generation for the layered top-down world. Deterministic per seed.
import type { ContentRegistry } from '../content/registry.ts';
import { Simplex2 } from '../noise.ts';
import { Rng, hash3 } from '../rng.ts';
import { FULL, TileWorld, type WorldGenParams } from './world.ts';

export interface GenReport {
  ms: number;
  spawn: { x: number; y: number; z: number };
  features: number;
  stairs: number;
  landFraction: number;
}

const N4 = [1, 0, -1, 0, 0, 1, 0, -1];

export function generateWorld(params: WorldGenParams, reg: ContentRegistry, onProgress?: (stage: string) => void): { world: TileWorld; report: GenReport } {
  const t0 = performance.now();
  const { width: W, height: H, seed } = params;
  const levels = 1 + Math.max(0, Math.min(reg.worldgen.caves.length, params.caveLevels));
  const world = new TileWorld(W, H, levels);
  const LS = W * H;
  const rng = new Rng(`${seed}:world`);
  const g = reg.worldgen;
  const B = (id: string) => reg.blockIdx(id)!;
  const F = (id: string) => reg.floorIdx(id)!;
  const WATER = reg.liquidIdx(g.water)!;
  const BEDROCK = B(g.bedrock);
  const dim = Math.max(W, H);

  // ---------------------------------------------------------- surface terrain
  onProgress?.('surface');
  const nE = new Simplex2(`${seed}:elev`);
  const era = params.era ?? 1;
  const nT = new Simplex2(`${seed}:temp`);
  const nM = new Simplex2(`${seed}:moist`);
  const elev = new Float32Array(LS);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / dim;
      const v = y / dim;
      const fx = (2 * x) / W - 1;
      const fy = (2 * y) / H - 1;
      const edge = Math.max(Math.abs(fx), Math.abs(fy)) ** 6;
      let e = nE.fbm(u * 3.2, v * 3.2, 6) * 0.75 + nE.fbm(u * 9 + 40, v * 9, 3) * 0.2;
      e += Math.max(0, nE.ridged(u * 2.4 + 9, v * 2.4, 5) - 0.55) * 1.4; // mountain chains
      if (era <= 2) {
        // prehistoric Earth: one supercontinent (era 1) or Pangaea tearing apart (era 2), ringed by the world ocean
        e = e * 0.22 + (continentMask(fx, fy, era, nE) - 0.5) * 2.4;
      }
      e -= edge * 1.2; // ocean ring at the map edge
      elev[y * W + x] = e;
    }
  }
  const sorted = Float32Array.from(elev.filter((_, i) => i % 7 === 0)).sort();
  const q = (f: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(f * sorted.length)))]!;
  // Pangaea's world ocean (Panthalassa) covers far more of the map than later eras' seas
  // prehistoric eras: the coast follows the continent mask (the world ocean covers most of the map)
  const waterE = era <= 2 ? 0 : q(params.waterLevel);
  let mountainE = q(1 - params.mountains);
  if (era <= 2) {
    const land = sorted.filter((e) => e >= waterE);
    mountainE = land[Math.min(land.length - 1, Math.floor((1 - params.mountains * 0.7) * land.length))] ?? mountainE;
  }

  const isWater = new Uint8Array(LS);
  for (let i = 0; i < LS; i++) if (elev[i]! < waterE) isWater[i] = 1;

  // rivers: walk downhill from high ground to water
  const riverCount = Math.round((LS / 65536) * 3 * g.rivers);
  for (let r = 0, tries = 0; r < riverCount && tries < riverCount * 40; tries++) {
    let x = rng.int(4, W - 5);
    let y = rng.int(4, H - 5);
    const i0 = y * W + x;
    if (elev[i0]! < mountainE - (mountainE - waterE) * 0.35 || isWater[i0]) continue;
    const path: number[] = [];
    const seen = new Set<number>();
    for (let step = 0; step < 4000; step++) {
      const i = y * W + x;
      path.push(i);
      seen.add(i);
      if (isWater[i]) break;
      let best = -1;
      let bestE = Infinity;
      for (let k = 0; k < 8; k += 2) {
        const nx = x + N4[k]!;
        const ny = y + N4[k + 1]!;
        if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1) continue;
        const ni = ny * W + nx;
        if (seen.has(ni)) continue;
        const e = elev[ni]! + ((hash3(nx, ny, r) & 255) / 255) * 0.02;
        if (e < bestE) {
          bestE = e;
          best = ni;
        }
      }
      if (best < 0) break;
      // carve through local minima slowly so rivers reach the sea
      if (bestE > elev[i]!) elev[best] = elev[i]! - 0.001;
      x = best % W;
      y = Math.floor(best / W);
    }
    if (path.length < 20) continue;
    path.forEach((i, k) => {
      isWater[i] = 2;
      const wide = k > path.length * 0.4 ? 1 : 0;
      if (wide) {
        const xx = i % W;
        const yy = Math.floor(i / W);
        for (let d = 0; d < 8; d += 2) {
          const nx = xx + N4[d]!;
          const ny = yy + N4[d + 1]!;
          if (nx > 0 && ny > 0 && nx < W - 1 && ny < H - 1 && (hash3(nx, ny, k) & 3) === 0) isWater[ny * W + nx] = 2;
        }
      }
    });
    r++;
  }

  // distance to water (for shores and moisture)
  const dist = new Uint8Array(LS).fill(255);
  {
    const queue = new Int32Array(LS);
    let h = 0;
    let t = 0;
    for (let i = 0; i < LS; i++) if (isWater[i]) {
      dist[i] = 0;
      queue[t++] = i;
    }
    while (h < t) {
      const i = queue[h++]!;
      const d = dist[i]! + 1;
      if (d >= 255) continue;
      const x = i % W;
      const y = Math.floor(i / W);
      for (let k = 0; k < 8; k += 2) {
        const nx = x + N4[k]!;
        const ny = y + N4[k + 1]!;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (dist[ni]! > d) {
          dist[ni] = d;
          queue[t++] = ni;
        }
      }
    }
  }

  // biomes, floors, mountains, water
  const biomes = reg.biomes;
  const byPriority = biomes.map((b, k) => ({ b, k })).sort((a, c) => c.b.priority - a.b.priority);
  const shore = F(g.shore);
  const riverbed = F(g.riverbed);
  const mountainFloor = F(g.mountainFloor);
  const mountainRock = B(g.mountainRock);
  let land = 0;
  for (let y = 0; y < H; y++) {
    const lat = y / H;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const u = x / dim;
      const v = y / dim;
      const temp = Math.min(1, Math.max(0, 0.15 + lat * 0.8 + nT.fbm(u * 2.5, v * 2.5, 4) * 0.35 + params.temperatureOffset));
      const moist = Math.min(1, Math.max(0, 0.5 + nM.fbm(u * 3 + 70, v * 3, 4) * 0.6 + (dist[i]! < 8 ? 0.15 : 0) + params.moistureOffset));
      if (isWater[i]) {
        world.floor[i] = dist[i] === 0 && isWater[i] === 2 ? riverbed : elev[i]! < waterE - 0.12 ? riverbed : shore;
        world.liquid[i] = FULL;
        world.liquidType[i] = WATER;
        continue;
      }
      land++;
      let bk = byPriority[byPriority.length - 1]!.k;
      for (const { b, k } of byPriority) {
        if (temp >= b.temperature[0] && temp <= b.temperature[1] && moist >= b.moisture[0] && moist <= b.moisture[1]) {
          bk = k;
          break;
        }
      }
      world.biome[i] = bk;
      if (elev[i]! > mountainE) {
        world.floor[i] = mountainFloor;
        world.block[i] = mountainRock;
        continue;
      }
      const bdef = biomes[bk]!;
      world.floor[i] = dist[i]! <= 2 && bdef.floor !== 'snow' && elev[i]! < waterE + 0.05 ? shore : F(bdef.eraFloors?.find((f) => f.era === era)?.floor ?? bdef.floor);
    }
  }

  // surface features (trees, bushes, plants…) with spacing for big ones
  onProgress?.('features');
  let features = 0;
  const solid = reg.solid;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (world.block[i] || world.liquid[i] || world.biome[i] === 255) continue;
      const bdef = biomes[world.biome[i]!]!;
      if (world.floor[i] === shore && bdef.id !== 'jungle') continue;
      const r = (hash3(x, y, 77) & 0xffff) / 0xffff;
      let acc = 0;
      for (const ft of bdef.features) {
        if (ft.eras && !ft.eras.includes(era)) continue;
        acc += ft.chance;
        if (r < acc) {
          const b = B(ft.block);
          const big = reg.blocks[b]!.style === 'tree';
          // keep trees from touching each other directly so they read as individuals
          if (big && (world.block[i - 1] || world.block[i - W] || world.block[i - W - 1] || world.block[i - W + 1])) break;
          world.block[i] = b;
          features++;
          break;
        }
      }
    }
  }

  // ------------------------------------------------------------- cave levels
  let stairs = 0;
  const STAIRS_DOWN = B(g.stairsDown);
  const STAIRS_UP = B(g.stairsUp);
  for (let z = 1; z < levels; z++) {
    onProgress?.(`cave level ${z}`);
    const cave = g.caves[z - 1]!;
    const nC = new Simplex2(`${seed}:cave${z}`);
    const nW = new Simplex2(`${seed}:worm${z}`);
    const nL = new Simplex2(`${seed}:liq${z}`);
    const off = z * LS;
    const floorB = F(cave.floor);
    const rockB = B(cave.rock);
    const liq = cave.liquid ? reg.liquidIdx(cave.liquid.id)! : 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = off + y * W + x;
        world.floor[i] = floorB;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) {
          world.block[i] = BEDROCK;
          continue;
        }
        const u = x / 48;
        const v = y / 48;
        const c = nC.fbm(u, v, 4);
        const a = nW.noise(x / 40, y / 40);
        const b = nW.noise(x / 40 + 300, y / 40 + 300);
        const tunnel = a * a + b * b < 0.006;
        const open = c > 0.32 - cave.openness * 0.6 || tunnel;
        if (!open) world.block[i] = rockB;
        else if (liq && nL.fbm(x / 30, y / 30, 3) > 0.62 - cave.liquid!.chance * 0.5) {
          world.liquid[i] = FULL;
          world.liquidType[i] = liq;
        }
      }
    }
    // ore veins replace rock
    for (const ore of cave.ores) {
      const oreB = B(ore.block);
      const veins = Math.round((ore.frequency * LS) / 900);
      for (let v = 0; v < veins; v++) {
        let x = rng.int(1, W - 2);
        let y = rng.int(1, H - 2);
        for (let s = 0; s < ore.size; s++) {
          const i = off + y * W + x;
          if (world.block[i] === rockB) world.block[i] = oreB;
          x = Math.min(W - 2, Math.max(1, x + rng.int(-1, 1)));
          y = Math.min(H - 2, Math.max(1, y + rng.int(-1, 1)));
        }
      }
    }
    // features on open cave floor
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = off + y * W + x;
      if (world.block[i] || world.liquid[i]) continue;
      const r = (hash3(x, y, 900 + z) & 0xffff) / 0xffff;
      let acc = 0;
      for (const ft of cave.features) {
        acc += ft.chance;
        if (r < acc) {
          world.block[i] = B(ft.block);
          break;
        }
      }
    }
    // natural stairs between level z-1 and z
    const want = Math.max(2, Math.round(LS / 20000));
    for (let s = 0, tries = 0; s < want && tries < 4000; tries++) {
      const x = rng.int(4, W - 5);
      const y = rng.int(4, H - 5);
      const up = (z - 1) * LS + y * W + x;
      if (world.liquid[up]) continue;
      // on the surface, prefer mountain foothills (cave mouths); otherwise any open floor
      const upBlock = world.block[up]!;
      if (z === 1 ? upBlock !== 0 || world.floor[up] === shore : upBlock !== 0) continue;
      if (z === 1 && !nearBlock(world, x, y, 0, mountainRock, 3) && rng.next() > 0.15) continue;
      world.block[up] = STAIRS_DOWN;
      carveLanding(world, x, y, z, STAIRS_UP, solid);
      stairs++;
      s++;
    }
  }

  // ---------------------------------------------------------------- spawn
  let spawn = { x: W / 2 + 0.5, y: H / 2 + 0.5, z: 0 };
  outer: for (let r = 0; r < Math.max(W, H) / 2; r += 2) {
    for (let a = 0; a < 16; a++) {
      const x = Math.round(W / 2 + Math.cos((a / 16) * Math.PI * 2) * r);
      const y = Math.round(H / 2 + Math.sin((a / 16) * Math.PI * 2) * r);
      if (x < 3 || y < 3 || x >= W - 3 || y >= H - 3) continue;
      let ok = true;
      for (let dy = -2; dy <= 2 && ok; dy++) for (let dx = -2; dx <= 2 && ok; dx++) {
        const i = (y + dy) * W + x + dx;
        if (world.liquid[i] || world.block[i] === mountainRock) ok = false;
      }
      if (!ok) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const i = (y + dy) * W + x + dx;
        if (solid[world.block[i]!]) world.block[i] = 0;
      }
      spawn = { x: x + 0.5, y: y + 0.5, z: 0 };
      break outer;
    }
  }
  return { world, report: { ms: Math.round(performance.now() - t0), spawn, features, stairs, landFraction: land / LS } };
}

function nearBlock(world: TileWorld, x: number, y: number, z: number, b: number, r: number): boolean {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (world.inBounds(x + dx, y + dy, z) && world.block[world.idx(x + dx, y + dy, z)] === b) return true;
  }
  return false;
}

/** Open a small landing on level z around (x, y) and place the up-stairs there. */
export function carveLanding(world: TileWorld, x: number, y: number, z: number, stairsUp: number, solid: Uint8Array): void {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!world.inBounds(x + dx, y + dy, z)) continue;
    if (x + dx <= 0 || y + dy <= 0 || x + dx >= world.width - 1 || y + dy >= world.height - 1) continue;
    const i = world.idx(x + dx, y + dy, z);
    if (solid[world.block[i]!]) world.block[i] = 0;
    world.liquid[i] = 0;
    world.liquidType[i] = 0;
  }
  world.block[world.idx(x, y, z)] = stairsUp;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Land mask (0 ocean .. 1 inland) for prehistoric eras in map space (-1..1).
 * Era 1: Pangaea, a single C-shaped supercontinent wrapped around the Tethys Sea, which cuts in from the east.
 * Era 2: the same landmass tearing apart: the Atlantic rift opens north–south and the Tethys pushes through to the west.
 */
export function continentMask(fx: number, fy: number, era: number, n: Simplex2): number {
  const wx = fx + n.fbm(fx * 1.6 + 17, fy * 1.6 - 4, 4) * 0.22;
  const wy = fy + n.fbm(fx * 1.6 - 31, fy * 1.6 + 9, 4) * 0.22;
  // an off-centre, slightly tilted landmass stretching from pole to pole
  const r = Math.hypot((wx + 0.08) * 1.15, wy * 0.82);
  let m = smooth(0.86, 0.56, r);
  const ang = Math.atan2(wy + 0.05, wx + 0.05);
  // Tethys Sea: a wide wedge of ocean cutting deep into the east coast
  const wedge = smooth(0.55, 0.18, Math.abs(ang)) * smooth(era === 1 ? 0.12 : -0.2, era === 1 ? 0.36 : 0.0, r);
  m -= wedge * 1.4;
  if (era >= 2) {
    // the young Atlantic: a winding rift splitting the west from the rest
    const riftX = -0.2 + Math.sin(wy * 2.4 + 1) * 0.1;
    m -= smooth(0.1, 0.03, Math.abs(wx - riftX)) * 1.4;
  }
  return Math.max(0, Math.min(1, m));
}
