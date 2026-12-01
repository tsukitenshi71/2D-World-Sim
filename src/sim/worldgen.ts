// Procedural world generation: island continent, terraced cliffs, climate biomes, rivers with waterfalls,
// lakes, a volcano with lava flows, caves with ores and crystals, ruins, dungeon gates and clustered flora.
import { World, BIOMES, type Biome } from './world.ts';
import { Rng, fbm2, noise2, vnoise3, hash2 } from './rng.ts';
import { bid, did, AIR, DECOR } from './content.ts';

export interface GenOptions {
  seed: number; size: number; height?: number; sea?: number;
  mountains?: number; // 0..2 relief multiplier
  wetness?: number;   // -1..1 shifts moisture
  heat?: number;      // -1..1 shifts temperature
  volcanoes?: number; rivers?: number; ruins?: number;
}

const BI = (b: Biome) => BIOMES.indexOf(b);
const sstep = (a: number, b: number, t: number) => { const x = Math.max(0, Math.min(1, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

export function generateWorld(o: GenOptions): World {
  const W = o.size, D = o.size, H = o.height ?? 48, sea = o.sea ?? 12;
  const seed = o.seed | 0;
  const rng = new Rng(seed ^ 0x51f15e);
  const w = new World(W, D, H, { seed, sea });
  const relief = o.mountains ?? 1;
  const N = W * D;
  const hf = new Float32Array(N);
  const temp = new Float32Array(N), moist = new Float32Array(N);
  const S = W / 192; // feature scale relative to the default size

  // ---------------------------------------------------------------- heights
  const volcanoes: { x: number; y: number; r: number; peak: number }[] = [];
  const nv = o.volcanoes ?? 1;
  for (let i = 0; i < nv; i++) {
    const a = rng.range(0, Math.PI * 2), d = rng.range(0.18, 0.3) * W;
    volcanoes.push({ x: W / 2 + Math.cos(a) * d, y: D / 2 + Math.sin(a) * d, r: 15 * S + rng.range(0, 5), peak: 22 + rng.range(0, 6) });
  }
  for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const nx = x / W - 0.5, ny = y / D - 0.5;
    const edge = Math.sqrt(nx * nx + ny * ny) * 2; // 0 center .. ~1.4 corners
    const cont = fbm2(x / (70 * S), y / (70 * S), seed, 4) * 0.6 + 0.5 - sstep(0.72, 1.12, edge) * 1.3;
    const hills = fbm2(x / (24 * S), y / (24 * S), seed + 7, 3) * 0.5;
    const ridge = 1 - Math.abs(noise2(x / (46 * S), y / (46 * S), seed + 13));
    const mmask = sstep(0.1, 0.55, fbm2(x / (90 * S), y / (90 * S), seed + 21, 2) + 0.15);
    let h = sea + cont * 16 + hills * 5 * (cont > 0 ? 1 : 0.3) + Math.pow(ridge, 3) * mmask * 22 * relief * sstep(0, 0.25, cont);
    // terraces: plateaus joined by short steep rises -> readable cliffs
    if (h > sea + 1.5) {
      const step = 3, t = (h - sea) / step, f = t - Math.floor(t);
      h = sea + step * (Math.floor(t) + sstep(0.55, 0.95, f));
    }
    for (const v of volcanoes) {
      const d = Math.hypot(x - v.x, y - v.y) / v.r;
      if (d < 1.6) {
        const cone = Math.max(0, 1 - d) ** 1.15 * v.peak;
        h = Math.max(h, sea + 2 + cone + (d < 1 ? 2 : 0) * (1 - d));
        if (d < 0.22) h -= (0.22 - d) * 22; // crater
      }
    }
    hf[i] = h;
    const lat = y / D; // north (0) cold, south (1) hot
    temp[i] = (lat - 0.45) * 1.6 + fbm2(x / (60 * S), y / (60 * S), seed + 31, 2) * 0.6 - Math.max(0, h - sea - 10) * 0.045 + (o.heat ?? 0) * 0.5;
    moist[i] = fbm2(x / (50 * S), y / (50 * S), seed + 41, 3) * 0.9 + (o.wetness ?? 0) * 0.5;
  }
  const hInt = new Int16Array(N);
  for (let i = 0; i < N; i++) hInt[i] = Math.max(1, Math.min(H - 6, Math.round(hf[i])));
  // remove needle spikes: a column far above all four neighbours is cut down to a 1-block step
  for (let pass = 0; pass < 2; pass++) for (let y = 1; y < D - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    const m = Math.max(hInt[i - 1], hInt[i + 1], hInt[i - W], hInt[i + W]);
    const m2 = Math.min(hInt[i - 1], hInt[i + 1], hInt[i - W], hInt[i + W]);
    if (hInt[i] > m + 1 || (hInt[i] > m2 + 4 && hInt[i] >= m)) hInt[i] = Math.min(hInt[i], m + 1, m2 + 3);
  }

  // ---------------------------------------------------------------- rivers
  const water = new Int16Array(N).fill(-1); // water surface level per column (-1 none)
  const isLava = new Uint8Array(N);
  const nr = Math.round((o.rivers ?? 7) * S);
  const sources: number[] = [];
  for (let tries = 0; tries < 4000 && sources.length < nr; tries++) {
    const x = rng.int(W), y = rng.int(D), i = y * W + x;
    if (hInt[i] < sea + 6 || hInt[i] > sea + 24) continue;
    if (volcanoes.some((v) => Math.hypot(x - v.x, y - v.y) < v.r * 1.3)) continue;
    if (sources.some((s) => Math.hypot((s % W) - x, Math.floor(s / W) - y) < 26 * S)) continue;
    sources.push(i);
  }
  const riverCols = new Uint8Array(N);
  for (const src of sources) {
    let x = src % W, y = Math.floor(src / W);
    let L = hInt[src];
    const visited = new Set<number>();
    for (let step = 0; step < W * 3; step++) {
      const i = y * W + x;
      visited.add(i);
      L = Math.min(L, hInt[i]);
      const width = step < 25 ? 0 : step < 70 ? 1 : 1.5;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        if (Math.hypot(dx, dy) > width + 0.01) continue;
        const xx = x + dx, yy = y + dy;
        if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= D - 1) continue;
        const j = yy * W + xx;
        if (hInt[j] >= L) { hInt[j] = L - 1; water[j] = Math.max(water[j], L); riverCols[j] = 1; }
      }
      if (L <= sea) break;
      // next step: lowest neighbour, with meander and a pull toward the coast
      let best = -1, bs = 1e9;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= D - 1) continue;
        const j = yy * W + xx;
        if (visited.has(j)) continue;
        const toEdge = Math.min(xx, yy, W - 1 - xx, D - 1 - yy) / W;
        const sc = Math.max(0, hInt[j] - L) * 3 + hInt[j] * 0.4 + toEdge * 30 + noise2(xx / 9, yy / 9, seed + src) * 3;
        if (sc < bs) { bs = sc; best = j; }
      }
      if (best < 0) break;
      x = best % W; y = Math.floor(best / W);
    }
  }

  // lakes: fill small depressions on land
  for (let i = 0; i < Math.round(10 * S * S); i++) {
    const cx = rng.int(W), cy = rng.int(D), c = cy * W + cx;
    const h0 = hInt[c];
    if (h0 <= sea + 1 || h0 > sea + 14) continue;
    if (volcanoes.some((v) => Math.hypot(cx - v.x, cy - v.y) < v.r * 1.4)) continue;
    const r = rng.range(3, 7) * Math.sqrt(S);
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 1 || y < 1 || x >= W - 1 || y >= D - 1) continue;
      const dd = Math.hypot(dx, dy * 1.2) / r + noise2(x / 4, y / 4, seed + 77) * 0.25;
      const j = y * W + x;
      if (dd < 1 && hInt[j] <= h0 + 1) { const depth = dd < 0.5 ? 2 : 1; hInt[j] = h0 - depth; water[j] = h0; }
    }
  }

  // banks: water may not stand next to lower dry ground; raise low banks or lower the water
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (let y = 1; y < D - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, lv = water[i];
      if (lv < 0) continue;
      for (const j of [i + 1, i - 1, i + W, i - W]) {
        if (water[j] >= 0 || hInt[j] >= lv || hInt[j] < sea) continue;
        if (lv - hInt[j] <= 2) { hInt[j] = lv; changed = true; }
        else { water[i] = hInt[i] + 1 <= hInt[j] ? hInt[j] : -1; if (water[i] >= 0 && water[i] <= hInt[i]) water[i] = -1; changed = true; break; }
      }
    }
    if (!changed) break;
  }

  // ---------------------------------------------------------------- biomes
  const biome = new Uint8Array(N);
  for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, h = hInt[i];
    let b: Biome;
    const t = temp[i], m = moist[i];
    const vol = volcanoes.some((v) => Math.hypot(x - v.x, y - v.y) < v.r * (1.25 + noise2(x / 6, y / 6, seed + 5) * 0.2));
    if (vol) b = 'volcanic';
    else if (h < sea) b = 'ocean';
    else if (h <= sea + 1 && nearOcean(hInt, W, D, x, y, sea, 3)) b = 'beach';
    else if (h > sea + 25) b = t < -0.3 ? 'snow' : 'mountain';
    else if (t < -0.5 && h > sea + 6) b = 'snow';
    else if (t > 0.3 && m < -0.18) b = 'desert';
    else if (m > 0.3 && h < sea + 5) b = 'wetland';
    else if (t > -0.02 && m > -0.12) b = 'jungle';
    else if (m > 0.05) b = 'forest';
    else b = 'grassland';
    if (riverCols[i] && b !== 'ocean') b = 'river';
    biome[i] = BI(b);
  }
  w.biome.set(biome);

  // ---------------------------------------------------------------- columns
  const g = {
    grass: bid('grass'), jgrass: bid('jungle_grass'), dry: bid('dry_grass'), dirt: bid('dirt'), sand: bid('sand'), rsand: bid('red_sand'),
    snow: bid('snow'), ice: bid('ice'), stone: bid('stone'), deep: bid('deepstone'), basalt: bid('basalt'), ash: bid('ash'), mud: bid('mud'),
    marsh: bid('marsh'), clay: bid('clay'), gravel: bid('gravel'), moss: bid('mossy_stone'), bed: bid('bedrock'), water: bid('water'), lava: bid('lava'),
    obs: bid('obsidian'),
  };
  for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, h = hInt[i], b = BIOMES[biome[i]];
    const cliff = steep(hInt, W, D, x, y, h);
    for (let z = 0; z <= h; z++) {
      let id: number;
      const depth = h - z;
      if (z === 0) id = g.bed;
      else if (z < h - 10 || z < 4) id = g.deep;
      else if (depth === 0) id = topBlock(b, cliff, x, y, seed, g, water[i] >= 0 ? water[i] - h : 0);
      else if (depth < (cliff ? 1 : 3)) id = subBlock(b, g);
      else id = b === 'volcanic' ? g.basalt : g.stone;
      w.setRaw(x, y, z, id);
    }
    if (h < sea) for (let z = h + 1; z <= sea; z++) w.setRaw(x, y, z, g.water);
    if (water[i] >= 0) for (let z = h + 1; z <= water[i]; z++) w.setRaw(x, y, z, g.water);
  }

  // volcano crater lava + lava flows
  for (const v of volcanoes) {
    const cx = Math.round(v.x), cy = Math.round(v.y);
    // lava fills the crater only up to just below its lowest rim column (never floats above the walls)
    let rimLow = 1e9;
    for (let a = 0; a < 32; a++) {
      const rx = Math.round(cx + Math.cos(a / 32 * Math.PI * 2) * v.r * 0.27), ry = Math.round(cy + Math.sin(a / 32 * Math.PI * 2) * v.r * 0.27);
      if (w.inside(rx, ry)) rimLow = Math.min(rimLow, hInt[ry * W + rx]);
    }
    const lavaTop = rimLow - 1;
    const rim = rimLow;
    for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) {
      const x = cx + dx, y = cy + dy; if (!w.inside(x, y)) continue;
      const j = y * W + x;
      if (Math.hypot(dx, dy) < v.r * 0.24 && hInt[j] < lavaTop) {
        for (let z = hInt[j] + 1; z <= lavaTop; z++) w.setRaw(x, y, z, g.lava);
        isLava[j] = 1;
      }
    }
    for (let k = 0; k < 3; k++) { // lava rivers down the slope
      const a = rng.range(0, Math.PI * 2);
      for (let d = v.r * 0.25; d < v.r * 1.15; d += 0.5) {
        const x = Math.round(cx + Math.cos(a + Math.sin(d * 0.3) * 0.25) * d), y = Math.round(cy + Math.sin(a + Math.sin(d * 0.3) * 0.25) * d);
        if (!w.inside(x, y)) break;
        const j = y * W + x;
        const top = hInt[j];
        w.setRaw(x, y, top, g.lava); isLava[j] = 1;
        for (const [ox, oy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) if (w.inside(x + ox, y + oy) && rng.chance(0.3)) w.setRaw(x + ox, y + oy, hInt[(y + oy) * W + x + ox], g.obs);
      }
    }
    w.meta.pois.push({ kind: 'volcano', x: cx, y: cy, z: rim, name: 'Mount Emberjaw' });
  }

  // ---------------------------------------------------------------- caves and ores
  const ore = {
    coal: bid('ore_coal'), copper: bid('ore_copper'), tin: bid('ore_tin'), iron: bid('ore_iron'), gold: bid('ore_gold'),
    crystal: bid('ore_crystal'), amber: bid('ore_amber'), flint: bid('ore_flint'),
  };
  for (let y = 1; y < D - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, h = hInt[i];
    const wet = water[i] >= 0 || h < sea;
    for (let z = 2; z < h - 2; z++) {
      const a = vnoise3(x / 14, y / 14, z / 7, seed + 3), b2 = vnoise3(x / 14, y / 14, z / 7, seed + 9);
      const tunnel = Math.abs(a - 0.5) < 0.05 && Math.abs(b2 - 0.5) < 0.09;
      const cavern = vnoise3(x / 22, y / 22, z / 9, seed + 15) > 0.74 && z < h - 5;
      if ((tunnel || cavern) && !(wet && z > h - 5)) {
        w.setRaw(x, y, z, z <= 3 ? g.lava : AIR);
        continue;
      }
      const cur = w.get(x, y, z);
      if (cur !== g.stone && cur !== g.deep && cur !== g.basalt) continue;
      const r = vnoise3(x / 3.2, y / 3.2, z / 2.5, seed + 33);
      const depth = h - z;
      if (r > 0.84) {
        const k = hash2(Math.floor(x / 3), Math.floor(y / 3) + z * 977, seed);
        let id = ore.coal;
        if (depth > 14 && k < 0.18) id = ore.gold;
        else if (depth > 10 && k < 0.4) id = ore.iron;
        else if (k < 0.32) id = ore.copper;
        else if (k < 0.48) id = ore.tin;
        else if (k < 0.58) id = ore.flint;
        else if (k < 0.66 && depth > 6) id = ore.crystal;
        else if (k < 0.72) id = ore.amber;
        w.setRaw(x, y, z, id);
      }
    }
  }
  w.recalcAllTops();

  // ---------------------------------------------------------------- ruins & dungeon gates
  const placeRuin = (cx: number, cy: number, name: string) => {
    const base = w.groundAt(cx, cy);
    const rb = bid('ruin_brick');
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy; if (!w.inside(x, y)) continue;
      const edge = Math.max(Math.abs(dx), Math.abs(dy)) === 4;
      const gz = w.groundAt(x, y);
      if (Math.abs(gz - base) > 2) continue;
      w.setRaw(x, y, base, rb); // floor
      for (let z = base + 1; z < H; z++) if (w.get(x, y, z) !== g.water) w.setRaw(x, y, z, AIR);
      if (edge && !(dx === 0 || dy === 0)) {
        const ht = 1 + Math.floor(hash2(x, y, seed + 5) * 3);
        for (let z = 1; z <= ht; z++) w.setRaw(x, y, base + z, rb);
      }
    }
    w.recalcAllTops();
    for (const [dx, dy] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) if (rng.chance(0.75)) w.setDecor(cx + dx, cy + dy, base + 1, did('ruin_pillar'), rng.int(2));
    w.setDecor(cx, cy, base + 1, did('ruin_altar'));
    w.meta.pois.push({ kind: 'ruin', x: cx, y: cy, z: base + 1, name });
  };
  const ruinNames = ['Halls of the Sunken Clan', 'Ashstone Sanctum', 'The Weeping Steps', 'Fernlight Shrine', 'Old Bonehearth'];
  let ruins = 0;
  for (let t = 0; t < 400 && ruins < (o.ruins ?? 3); t++) {
    const x = 8 + rng.int(W - 16), y = 8 + rng.int(D - 16);
    const b = w.biomeAt(x, y);
    if (b === 'ocean' || b === 'river' || b === 'volcanic' || b === 'beach') continue;
    if (w.meta.pois.some((p) => Math.hypot(p.x - x, p.y - y) < 30 * S)) continue;
    placeRuin(x, y, ruinNames[ruins % ruinNames.length]);
    ruins++;
  }
  // dungeon gates on mountain / cliff faces
  let gates = 0;
  for (let t = 0; t < 3000 && gates < 2; t++) {
    const x = 6 + rng.int(W - 12), y = 6 + rng.int(D - 12);
    const b = w.biomeAt(x, y);
    if (b === 'ocean' || b === 'river' || b === 'beach' || b === 'volcanic') continue;
    const z = w.groundAt(x, y);
    if (z < sea + 3 || (w.groundAt(x + 1, y) < z + 3 && w.groundAt(x, y + 1) < z + 3)) continue; // need a cliff behind (to +x)
    if (w.meta.pois.some((p) => Math.hypot(p.x - x, p.y - y) < 25 * S)) continue;
    w.setDecor(x, y, z + 1, did('dungeon_gate'));
    w.meta.pois.push({ kind: 'dungeon', x, y, z: z + 1, name: gates === 0 ? 'Maw of the Deep Root' : 'Frostfang Hollow', id: 'dungeon' + gates });
    gates++;
  }

  // ---------------------------------------------------------------- flora
  populateFlora(w, seed);

  // ---------------------------------------------------------------- spawn + civ sites
  w.meta.spawn = findSpawn(w, rng);
  w.meta.pois.push({ kind: 'human_camp', x: w.meta.spawn[0], y: w.meta.spawn[1], z: w.meta.spawn[2], name: 'Riverstone Camp' });
  const sites = findCivSites(w, rng, 4);
  sites.forEach((s, k) => w.meta.pois.push({ kind: 'civ_site', x: s[0], y: s[1], z: s[2], name: `site${k}`, id: String(k) }));
  for (let i = 0; i < N; i++) w.moisture[i] = water[i] >= 0 ? 255 : Math.max(0, Math.min(255, Math.round((moist[i] + 1) * 100)));
  return w;
}

function nearOcean(h: Int16Array, W: number, D: number, x: number, y: number, sea: number, r: number) {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const xx = x + dx, yy = y + dy;
    if (xx >= 0 && yy >= 0 && xx < W && yy < D && h[yy * W + xx] < sea) return true;
  }
  return false;
}
function steep(h: Int16Array, W: number, D: number, x: number, y: number, z: number) {
  let m = 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const xx = x + dx, yy = y + dy;
    if (xx >= 0 && yy >= 0 && xx < W && yy < D) m = Math.max(m, z - h[yy * W + xx]);
  }
  return m >= 2;
}
type G = Record<string, number>;
function topBlock(b: Biome, cliff: boolean, x: number, y: number, seed: number, g: G, underwater: number): number {
  const n = noise2(x / 5, y / 5, seed + 99);
  if (underwater > 0) return b === 'volcanic' ? g.basalt : underwater > 2 ? g.sand : n > 0.3 ? g.gravel : n < -0.4 ? g.clay : g.sand;
  switch (b) {
    case 'ocean': return n > 0.2 ? g.sand : g.gravel;
    case 'beach': return g.sand;
    case 'river': return n > 0.35 ? g.gravel : g.sand;
    case 'jungle': return cliff && n > 0.2 ? g.moss : g.jgrass;
    case 'forest': return n > 0.55 ? g.dirt : g.grass;
    case 'wetland': return n > 0.3 ? g.mud : g.marsh;
    case 'desert': return n > 0.35 ? g.rsand : g.sand;
    case 'volcanic': return n > 0.0 ? g.ash : g.basalt;
    case 'snow': return cliff ? g.stone : n > 0.6 ? g.ice : g.snow;
    case 'mountain': return n > 0.25 ? g.stone : n > -0.2 ? g.grass : g.gravel;
    default: return n > 0.5 ? g.dry : g.grass;
  }
}
function subBlock(b: Biome, g: G): number {
  if (b === 'beach' || b === 'desert' || b === 'ocean' || b === 'river') return g.sand;
  if (b === 'volcanic') return g.basalt;
  if (b === 'wetland') return g.mud;
  if (b === 'snow' || b === 'mountain') return g.stone;
  return g.dirt;
}

interface FloraRule { d: string; p: number; cluster?: number; spacing?: number; water?: boolean }
const FLORA: Partial<Record<Biome, FloraRule[]>> = {
  jungle: [
    { d: 'jungle_tree', p: 0.06, spacing: 3 }, { d: 'broadleaf', p: 0.015, spacing: 2 }, { d: 'fern_tree', p: 0.035, spacing: 1 }, { d: 'cycad', p: 0.03, spacing: 1 },
    { d: 'palm', p: 0.015, spacing: 2 }, { d: 'fern', p: 0.22, cluster: 0.4 }, { d: 'jungle_flower', p: 0.06, cluster: 0.5 },
    { d: 'bush', p: 0.04 }, { d: 'herb', p: 0.012 }, { d: 'tall_grass', p: 0.08 }, { d: 'pebbles', p: 0.01 },
  ],
  grassland: [
    { d: 'broadleaf', p: 0.012, spacing: 2 }, { d: 'tall_grass', p: 0.16, cluster: 0.3 }, { d: 'flowers', p: 0.08, cluster: 0.4 },
    { d: 'bush', p: 0.03 }, { d: 'boulder', p: 0.008, spacing: 1 }, { d: 'pebbles', p: 0.015 }, { d: 'sticks', p: 0.012 }, { d: 'herb', p: 0.008 },
    { d: 'cycad', p: 0.008, spacing: 1 },
  ],
  forest: [
    { d: 'conifer', p: 0.09, spacing: 2 }, { d: 'broadleaf', p: 0.03, spacing: 2 }, { d: 'fern', p: 0.14, cluster: 0.3 },
    { d: 'bush', p: 0.03 }, { d: 'mushroom', p: 0.01 }, { d: 'sticks', p: 0.02 }, { d: 'flowers', p: 0.02 }, { d: 'boulder', p: 0.006 },
  ],
  wetland: [
    { d: 'reeds', p: 0.2, cluster: 0.4 }, { d: 'fern', p: 0.1 }, { d: 'cycad', p: 0.03, spacing: 1 }, { d: 'fern_tree', p: 0.03, spacing: 2 },
    { d: 'tall_grass', p: 0.08 }, { d: 'herb', p: 0.02 },
  ],
  beach: [{ d: 'palm', p: 0.04, spacing: 2 }, { d: 'pebbles', p: 0.02 }, { d: 'sticks', p: 0.01 }, { d: 'bones', p: 0.004 }],
  river: [{ d: 'reeds', p: 0.08 }, { d: 'pebbles', p: 0.03 }],
  desert: [{ d: 'cactus', p: 0.025, spacing: 1 }, { d: 'desert_shrub', p: 0.035 }, { d: 'boulder', p: 0.008 }, { d: 'bones', p: 0.008 }],
  volcanic: [{ d: 'dead_tree', p: 0.03, spacing: 1 }, { d: 'ember_vent', p: 0.012 }, { d: 'boulder', p: 0.015 }, { d: 'pebbles', p: 0.02 }],
  snow: [{ d: 'snow_pine', p: 0.06, spacing: 2 }, { d: 'snow_rock', p: 0.012 }],
  mountain: [{ d: 'conifer', p: 0.02, spacing: 2 }, { d: 'boulder', p: 0.025 }, { d: 'pebbles', p: 0.03 }, { d: 'flowers', p: 0.01 }],
};

export function populateFlora(w: World, seed: number) {
  const rng = new Rng(seed ^ 0xf10a);
  const water = bid('water');
  const tallAt = new Uint8Array(w.W * w.D);
  for (let y = 1; y < w.D - 1; y++) for (let x = 1; x < w.W - 1; x++) {
    const z = w.surface(x, y);
    if (z < 0) continue;
    const top = w.get(x, y, z);
    const b = w.biomeAt(x, y);
    if (top === water) {
      // lilies on shallow calm water
      if ((b === 'wetland' || b === 'jungle' || b === 'grassland' || b === 'forest' || b === 'river') && w.get(x, y, z - 1) !== water && rng.chance(0.08))
        w.setDecor(x, y, z + 1, did('lily'), rng.int(3));
      continue;
    }
    if (w.liquid(x, y, z) || w.decorAt(x, y, z + 1)) continue;
    const rules = FLORA[b]; if (!rules) continue;
    const cl = (fbm2(x / 7, y / 7, seed + 404, 2) + 1) / 2; // clustering field
    for (const r of rules) {
      const p = r.p * (r.cluster ? 0.3 + cl * 2 * r.cluster + (cl > 0.55 ? 1 : 0) : 0.6 + cl * 0.8);
      if (!rng.chance(p)) continue;
      const def = DECOR[did(r.d)];
      if (def.tall || r.spacing) {
        const sp = r.spacing ?? 1;
        let ok = true;
        for (let dy = -sp; dy <= sp && ok; dy++) for (let dx = -sp; dx <= sp; dx++) if (w.inside(x + dx, y + dy) && tallAt[(y + dy) * w.W + x + dx]) { ok = false; break; }
        if (!ok) continue;
        tallAt[y * w.W + x] = 1;
      }
      w.setDecor(x, y, z + 1, def.id, rng.int(def.variants));
      break;
    }
  }
  // cave flora: crystals, glowcaps and bones on cave floors
  for (let y = 1; y < w.D - 1; y++) for (let x = 1; x < w.W - 1; x++) {
    const top = w.surface(x, y);
    for (let z = 3; z < top - 2; z++) {
      if (w.get(x, y, z) !== AIR || !w.solid(x, y, z - 1) || w.get(x, y, z + 1) !== AIR) continue;
      const r = hash2(x * 7 + z, y * 13, seed + 808);
      if (r < 0.03) w.setDecor(x, y, z, did('crystal_cluster'), rng.int(2));
      else if (r < 0.09) w.setDecor(x, y, z, did('mushroom'), rng.int(3));
      else if (r < 0.11) w.setDecor(x, y, z, did('bones'), rng.int(3));
      else if (r < 0.14) w.setDecor(x, y, z, did('pebbles'), rng.int(3));
    }
  }
}

function findSpawn(w: World, rng: Rng): [number, number, number] {
  let best: [number, number, number] = [w.W >> 1, w.D >> 1, w.groundAt(w.W >> 1, w.D >> 1) + 1], bs = -1e9;
  for (let t = 0; t < 2500; t++) {
    const x = Math.floor(w.W * 0.25 + rng.int(Math.floor(w.W * 0.5))), y = Math.floor(w.D * 0.3 + rng.int(Math.floor(w.D * 0.5)));
    const b = w.biomeAt(x, y);
    if (b !== 'grassland' && b !== 'jungle' && b !== 'forest') continue;
    const z = w.groundAt(x, y);
    if (w.liquid(x, y, z + 1)) continue;
    if (w.meta.pois.some((q) => q.kind === 'volcano' && Math.hypot(q.x - x, q.y - y) < 40)) continue;
    let flat = 0, waterNear = 0, jungle = 0;
    for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
      if (!w.inside(x + dx, y + dy)) continue;
      const s = w.surface(x + dx, y + dy);
      if (w.liquid(x + dx, y + dy, s)) waterNear++;
      else if (Math.abs(w.groundAt(x + dx, y + dy) - z) <= 1) flat++;
      if (w.biomeAt(x + dx, y + dy) === 'jungle') jungle++;
    }
    // keep the view open: penalise terrain in front of the camera (+x+y) that would hide the camp
    let wall = 0;
    for (let d = 1; d <= 20; d++) for (let dx = Math.max(0, Math.floor(d / 2) - 2); dx <= Math.min(d, Math.ceil(d / 2) + 2); dx++) {
      const h = w.surface(x + dx, y + d - dx);
      if (h > z + 1 + d / 2) wall++;
    }
    const sc = flat + Math.min(waterNear, 12) * 2 + jungle * 0.3 - Math.hypot(x - w.W / 2, y - w.D / 2) * 0.3 - wall * 3;
    if (sc > bs) { bs = sc; best = [x, y, z + 1]; }
  }
  return best;
}

function findCivSites(w: World, rng: Rng, n: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  const sp = w.meta.spawn;
  for (let k = 0; k < n; k++) {
    let best: [number, number, number] | null = null, bs = -1e9;
    for (let t = 0; t < 1500; t++) {
      const x = 10 + rng.int(w.W - 20), y = 10 + rng.int(w.D - 20);
      const b = w.biomeAt(x, y);
      if (b === 'ocean' || b === 'river' || b === 'volcanic' || b === 'beach' || b === 'snow') continue;
      const z = w.groundAt(x, y);
      if (w.liquid(x, y, z + 1)) continue;
      let flat = 0;
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (w.inside(x + dx, y + dy) && Math.abs(w.surface(x + dx, y + dy) - z) <= 1 && !w.liquid(x + dx, y + dy, w.surface(x + dx, y + dy))) flat++;
      const dmin = Math.min(Math.hypot(x - sp[0], y - sp[1]), ...out.map((o) => Math.hypot(x - o[0], y - o[1])));
      const sc = flat * 1.5 + Math.min(dmin, w.W * 0.45);
      if (sc > bs) { bs = sc; best = [x, y, z + 1]; }
    }
    if (best) out.push(best);
  }
  return out;
}
