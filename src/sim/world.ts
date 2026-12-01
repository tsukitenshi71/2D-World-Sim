// Voxel world: W x D columns, H levels. Column-major storage so a column is contiguous.
import { BLOCKS, DECOR, AIR } from './content.ts';

export type Biome = 'ocean' | 'beach' | 'grassland' | 'jungle' | 'forest' | 'wetland' | 'desert' | 'volcanic' | 'snow' | 'mountain' | 'river';
export const BIOMES: Biome[] = ['ocean', 'beach', 'grassland', 'jungle', 'forest', 'wetland', 'desert', 'volcanic', 'snow', 'mountain', 'river'];

export interface WorldMeta {
  seed: number; W: number; D: number; H: number; sea: number;
  spawn: [number, number, number];
  pois: { kind: string; x: number; y: number; z: number; name: string; id?: string }[];
}

export class World {
  W: number; D: number; H: number;
  blocks: Uint8Array;
  top: Int16Array;          // highest non-air z per column (-1 if empty)
  decor = new Map<number, number>(); // cell index (col*H+z) -> decor id | (data << 16); z = the air cell it occupies
  biome: Uint8Array;
  moisture: Uint8Array;     // soil wetness for crops
  meta: WorldMeta;
  dirty = new Set<number>(); // changed column indices (for clients / persistence)
  version = 0;

  constructor(W: number, D: number, H: number, meta?: Partial<WorldMeta>) {
    this.W = W; this.D = D; this.H = H;
    this.blocks = new Uint8Array(W * D * H);
    this.top = new Int16Array(W * D).fill(-1);
    this.biome = new Uint8Array(W * D);
    this.moisture = new Uint8Array(W * D);
    this.meta = { seed: 0, W, D, H, sea: 10, spawn: [W / 2, D / 2, 20], pois: [], ...meta };
  }

  inside(x: number, y: number) { return x >= 0 && y >= 0 && x < this.W && y < this.D; }
  col(x: number, y: number) { return y * this.W + x; }

  get(x: number, y: number, z: number): number {
    if (x < 0 || y < 0 || x >= this.W || y >= this.D || z < 0) return z < 0 ? 1 : AIR;
    if (z >= this.H) return AIR;
    return this.blocks[(y * this.W + x) * this.H + z];
  }

  /** Raw set used by world generation (no bookkeeping). */
  setRaw(x: number, y: number, z: number, b: number) { this.blocks[(y * this.W + x) * this.H + z] = b; }

  set(x: number, y: number, z: number, b: number) {
    if (!this.inside(x, y) || z < 0 || z >= this.H) return;
    const c = this.col(x, y);
    this.blocks[c * this.H + z] = b;
    this.recalcTop(x, y);
    this.markDirty(x, y);
  }

  markDirty(x: number, y: number) {
    const c = this.col(x, y);
    this.dirty.add(c); this.version++;
  }

  recalcTop(x: number, y: number) {
    const c = this.col(x, y), base = c * this.H;
    let t = this.H - 1;
    while (t >= 0 && this.blocks[base + t] === AIR) t--;
    this.top[c] = t;
  }

  recalcAllTops() { for (let y = 0; y < this.D; y++) for (let x = 0; x < this.W; x++) this.recalcTop(x, y); }

  solid(x: number, y: number, z: number) { return BLOCKS[this.get(x, y, z)].solid; }
  liquid(x: number, y: number, z: number) { return BLOCKS[this.get(x, y, z)].liquid; }

  /** Highest solid block z (the ground) below or at `fromZ`. */
  groundAt(x: number, y: number, fromZ = this.H - 1): number {
    if (!this.inside(x, y)) return -1;
    const base = this.col(x, y) * this.H;
    for (let z = Math.min(fromZ, this.H - 1); z >= 0; z--) if (BLOCKS[this.blocks[base + z]].solid) return z;
    return -1;
  }

  /** Top surface (solid or liquid). */
  surface(x: number, y: number) { return this.inside(x, y) ? this.top[this.col(x, y)] : -1; }

  cell(x: number, y: number, z: number) { return (y * this.W + x) * this.H + z; }
  /** Decor id occupying air cell (x,y,z) (0 = none). */
  decorAt(x: number, y: number, z: number): number {
    if (!this.inside(x, y) || z < 0 || z >= this.H) return 0;
    return (this.decor.get(this.cell(x, y, z)) ?? 0) & 0xffff;
  }
  decorData(x: number, y: number, z: number): number { return ((this.decor.get(this.cell(x, y, z)) ?? 0) >>> 16) & 0xff; }
  setDecor(x: number, y: number, z: number, d: number, data = 0) {
    if (!this.inside(x, y) || z < 0 || z >= this.H) return;
    const k = this.cell(x, y, z);
    if (d) this.decor.set(k, d | ((data & 0xff) << 16)); else this.decor.delete(k);
    this.markDirty(x, y);
  }
  /** Decor standing on the column's surface. */
  surfaceDecor(x: number, y: number) { return this.decorAt(x, y, this.surface(x, y) + 1); }

  /** Whether a mover with feet at level z can occupy column (x,y). */
  blockedAt(x: number, y: number, z: number): boolean {
    if (!this.inside(x, y)) return true;
    if (this.solid(x, y, z) || this.solid(x, y, z + 1)) return true;
    const d = this.decorAt(x, y, z);
    if (d && DECOR[d].solid) return true;
    return false;
  }

  biomeAt(x: number, y: number): Biome { return BIOMES[this.biome[this.col(x, y)]] ?? 'grassland'; }

  // ------------------------------------------------------------ persistence
  serialize(): Uint8Array {
    const dec = new Uint32Array(this.decor.size * 2); let i = 0;
    for (const [k, v] of this.decor) { dec[i++] = k; dec[i++] = v; }
    const decCount = new Uint32Array([this.decor.size]);
    const parts = [this.blocks, this.biome, this.moisture, new Uint8Array(decCount.buffer), new Uint8Array(dec.buffer)];
    const metaBytes = new TextEncoder().encode(JSON.stringify(this.meta));
    const header = new Uint32Array([0x53455653, 2, this.W, this.D, this.H, metaBytes.length]);
    const total = 24 + metaBytes.length + parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(total);
    out.set(new Uint8Array(header.buffer), 0);
    out.set(metaBytes, 24);
    let o = 24 + metaBytes.length;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  static deserialize(buf: Uint8Array): World {
    const h = new Uint32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + 24));
    if (h[0] !== 0x53455653) throw new Error('not a Seventh Sun world');
    const [, , W, D, H, ml] = h;
    const meta = JSON.parse(new TextDecoder().decode(buf.subarray(24, 24 + ml)));
    const w = new World(W, D, H, meta);
    let o = 24 + ml;
    const take = (n: number) => { const s = buf.subarray(o, o + n); o += n; return s; };
    w.blocks.set(take(W * D * H));
    w.biome.set(take(W * D)); w.moisture.set(take(W * D));
    const n = new Uint32Array(take(4).slice().buffer)[0];
    const dec = new Uint32Array(take(n * 8).slice().buffer);
    for (let i = 0; i < n; i++) w.decor.set(dec[i * 2], dec[i * 2 + 1]);
    w.recalcAllTops();
    return w;
  }
}
