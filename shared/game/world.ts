// Layered top-down block world (Stardew-style 3/4 view). Level 0 is the
// surface; levels 1..N are cave layers below it, joined by stairs/ladders.
// Per tile and level: floor (u16, the ground), block (u16, whatever stands
// on the tile: rock, ore, tree, wall, furniture…), liquid amount (u8) and
// liquid type (u8). Chunks of 32×32 tiles per level are the unit of saving,
// network streaming and render caching.

export const CHUNK = 32;
export const CHUNK_TILES = CHUNK * CHUNK;
/** Bytes per packed chunk: floor u16 + block u16 + liquid u8 + liquidType u8. */
export const CHUNK_BYTES = CHUNK_TILES * 6;
export const FULL = 255;

export const WORLD_PRESETS: Record<string, number> = { tiny: 128, small: 256, medium: 512, large: 1024 };

export interface WorldGenParams {
  seed: string;
  width: number;
  height: number;
  /** Number of cave levels below the surface (1..8). */
  caveLevels: number;
  waterLevel: number;
  mountains: number;
  temperatureOffset: number;
  moistureOffset: number;
  /** World era: 1 = Pangaea supercontinent, 2 = splitting continents, 3+ = modern-like continents. */
  era: number;
}

export function defaultGenParams(p: Partial<WorldGenParams> = {}): WorldGenParams {
  return {
    seed: p.seed ?? Math.random().toString(36).slice(2, 10),
    width: p.width ?? 256,
    height: p.height ?? 256,
    caveLevels: p.caveLevels ?? 3,
    waterLevel: p.waterLevel ?? 0.2,
    mountains: p.mountains ?? 0.09,
    temperatureOffset: p.temperatureOffset ?? 0,
    moistureOffset: p.moistureOffset ?? 0,
    era: p.era ?? 1,
  };
}

export class TileWorld {
  readonly width: number;
  readonly height: number;
  readonly levels: number;
  readonly chunksX: number;
  readonly chunksY: number;
  readonly floor: Uint16Array;
  readonly block: Uint16Array;
  readonly liquid: Uint8Array;
  readonly liquidType: Uint8Array;
  /** Biome index per surface tile (255 = water/none). */
  readonly biome: Uint8Array;

  constructor(width: number, height: number, levels: number) {
    if (width % CHUNK || height % CHUNK) throw new Error(`World size must be a multiple of ${CHUNK}`);
    if (levels < 1 || levels > 9) throw new Error('Worlds have 1..9 levels');
    this.width = width;
    this.height = height;
    this.levels = levels;
    this.chunksX = width / CHUNK;
    this.chunksY = height / CHUNK;
    const n = width * height * levels;
    this.floor = new Uint16Array(n);
    this.block = new Uint16Array(n);
    this.liquid = new Uint8Array(n);
    this.liquidType = new Uint8Array(n);
    this.biome = new Uint8Array(width * height).fill(255);
  }

  get levelSize(): number {
    return this.width * this.height;
  }

  get chunksPerLevel(): number {
    return this.chunksX * this.chunksY;
  }

  get totalChunks(): number {
    return this.chunksPerLevel * this.levels;
  }

  inBounds(x: number, y: number, z = 0): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height && z >= 0 && z < this.levels;
  }

  idx(x: number, y: number, z: number): number {
    return z * this.width * this.height + y * this.width + x;
  }

  /** Global chunk id (level-major). */
  chunkId(x: number, y: number, z: number): number {
    return z * this.chunksPerLevel + Math.floor(y / CHUNK) * this.chunksX + Math.floor(x / CHUNK);
  }

  chunkCoords(id: number): { cx: number; cy: number; z: number } {
    const z = Math.floor(id / this.chunksPerLevel);
    const r = id % this.chunksPerLevel;
    return { cx: r % this.chunksX, cy: Math.floor(r / this.chunksX), z };
  }

  packChunk(id: number): Uint8Array {
    const { cx, cy, z } = this.chunkCoords(id);
    const out = new Uint8Array(CHUNK_BYTES);
    const dv = new DataView(out.buffer);
    let k = 0;
    for (let ty = 0; ty < CHUNK; ty++) {
      const row = this.idx(cx * CHUNK, cy * CHUNK + ty, z);
      for (let tx = 0; tx < CHUNK; tx++, k++) {
        const i = row + tx;
        dv.setUint16(k * 2, this.floor[i]!, true);
        dv.setUint16(CHUNK_TILES * 2 + k * 2, this.block[i]!, true);
        out[CHUNK_TILES * 4 + k] = this.liquid[i]!;
        out[CHUNK_TILES * 5 + k] = this.liquidType[i]!;
      }
    }
    return out;
  }

  unpackChunk(id: number, data: Uint8Array): void {
    if (data.length !== CHUNK_BYTES) throw new Error('Chunk data has wrong size');
    const { cx, cy, z } = this.chunkCoords(id);
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let k = 0;
    for (let ty = 0; ty < CHUNK; ty++) {
      const row = this.idx(cx * CHUNK, cy * CHUNK + ty, z);
      for (let tx = 0; tx < CHUNK; tx++, k++) {
        const i = row + tx;
        this.floor[i] = dv.getUint16(k * 2, true);
        this.block[i] = dv.getUint16(CHUNK_TILES * 2 + k * 2, true);
        this.liquid[i] = data[CHUNK_TILES * 4 + k]!;
        this.liquidType[i] = data[CHUNK_TILES * 5 + k]!;
      }
    }
  }

  /** Remap tile indices after content packs changed (old palette → current registry). */
  remap(floorMap: Uint16Array, blockMap: Uint16Array, liqMap: Uint8Array): void {
    for (let i = 0; i < this.floor.length; i++) {
      this.floor[i] = floorMap[this.floor[i]!] ?? 0;
      this.block[i] = blockMap[this.block[i]!] ?? 0;
      this.liquidType[i] = liqMap[this.liquidType[i]!] ?? 0;
      if (!this.liquidType[i]) this.liquid[i] = 0;
    }
  }

  checksum(): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < this.floor.length; i += 3) {
      h ^= this.floor[i]! * 31 + this.block[i]! * 7 + this.liquid[i]!;
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }
}
