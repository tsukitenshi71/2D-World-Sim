// World data model: a tile grid stored as one typed array per layer, split
// into fixed-size chunks for persistence, network sync and level-of-detail.

export const CHUNK = 32;
/** Height byte at which land begins. Below = submerged. */
export const SEA_LEVEL = 100;
export const MAX_HEIGHT = 255;

/** Layer names in canonical order — this order is the on-disk/network chunk layout. */
export const LAYERS = ['height', 'biome', 'temperature', 'rainfall', 'fertility', 'resource', 'vegetation', 'flags'] as const;
export type LayerName = (typeof LAYERS)[number];
/** Layers every client keeps a full copy of (the rest are fetched on inspection). */
export const CLIENT_LAYERS = ['height', 'biome', 'vegetation', 'flags', 'temperature'] as const satisfies readonly LayerName[];

export const FLAG_COAST = 1;
export const FLAG_EDITED = 2;

export const WORLD_SHAPES = ['continents', 'pangaea', 'archipelago', 'islands'] as const;
export type WorldShape = (typeof WORLD_SHAPES)[number];

export interface WorldGenParams {
  seed: string;
  width: number;
  height: number;
  shape: WorldShape;
  /** Fraction of the map that is water, 0.2..0.85 */
  waterRatio: number;
  /** Global temperature offset, -0.3..0.3 */
  temperatureOffset: number;
  /** Global rainfall offset, -0.3..0.3 */
  rainfallOffset: number;
  /** Rivers per 10k land tiles */
  riverDensity: number;
  volcanoes: number;
}

export const WORLD_SIZES: Record<string, [number, number]> = {
  tiny: [128, 128],
  small: [256, 256],
  medium: [512, 512],
  large: [1024, 1024],
  huge: [2048, 2048],
};

export function defaultGenParams(partial: Partial<WorldGenParams> = {}): WorldGenParams {
  return {
    seed: partial.seed ?? Math.random().toString(36).slice(2, 10),
    width: partial.width ?? 512,
    height: partial.height ?? 512,
    shape: partial.shape ?? 'continents',
    waterRatio: partial.waterRatio ?? 0.55,
    temperatureOffset: partial.temperatureOffset ?? 0,
    rainfallOffset: partial.rainfallOffset ?? 0,
    riverDensity: partial.riverDensity ?? 1,
    volcanoes: partial.volcanoes ?? -1,
  };
}

export class WorldGrid {
  readonly width: number;
  readonly height: number;
  readonly chunksX: number;
  readonly chunksY: number;
  readonly layers: Record<LayerName, Uint8Array>;

  constructor(width: number, height: number, layers?: Partial<Record<LayerName, Uint8Array>>) {
    if (width % CHUNK !== 0 || height % CHUNK !== 0) throw new Error(`World size must be a multiple of ${CHUNK}`);
    this.width = width;
    this.height = height;
    this.chunksX = width / CHUNK;
    this.chunksY = height / CHUNK;
    const n = width * height;
    const l = {} as Record<LayerName, Uint8Array>;
    for (const name of LAYERS) {
      const given = layers?.[name];
      if (given && given.length !== n) throw new Error(`Layer ${name} has wrong length`);
      l[name] = given ?? new Uint8Array(n);
    }
    this.layers = l;
  }

  get size(): number {
    return this.width * this.height;
  }

  idx(x: number, y: number): number {
    return y * this.width + x;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  chunkOf(i: number): number {
    const x = i % this.width;
    const y = (i / this.width) | 0;
    return ((y / CHUNK) | 0) * this.chunksX + ((x / CHUNK) | 0);
  }

  /** Pack a chunk's tiles: LAYERS.length * CHUNK*CHUNK bytes, layer-major. */
  packChunk(cx: number, cy: number, layerNames: readonly LayerName[] = LAYERS): Uint8Array {
    const per = CHUNK * CHUNK;
    const out = new Uint8Array(per * layerNames.length);
    layerNames.forEach((name, li) => {
      const src = this.layers[name];
      for (let ty = 0; ty < CHUNK; ty++) {
        const row = (cy * CHUNK + ty) * this.width + cx * CHUNK;
        out.set(src.subarray(row, row + CHUNK), li * per + ty * CHUNK);
      }
    });
    return out;
  }

  unpackChunk(cx: number, cy: number, data: Uint8Array, layerNames: readonly LayerName[] = LAYERS): void {
    const per = CHUNK * CHUNK;
    if (data.length !== per * layerNames.length) throw new Error('Chunk data has wrong size');
    layerNames.forEach((name, li) => {
      const dst = this.layers[name];
      for (let ty = 0; ty < CHUNK; ty++) {
        const row = (cy * CHUNK + ty) * this.width + cx * CHUNK;
        dst.set(data.subarray(li * per + ty * CHUNK, li * per + ty * CHUNK + CHUNK), row);
      }
    });
  }

  /** Simple deterministic checksum of all layers (tests / desync detection). */
  checksum(): number {
    let h = 0x811c9dc5;
    for (const name of LAYERS) {
      const a = this.layers[name];
      for (let i = 0; i < a.length; i += 7) {
        h ^= a[i]!;
        h = Math.imul(h, 0x01000193);
      }
    }
    return h >>> 0;
  }
}

/** Effective temperature (0..1) at a tile: stored sea-level temperature minus elevation lapse. */
export function effectiveTemperature(baseTemp: number, height: number): number {
  const land = Math.max(0, height - SEA_LEVEL) / (MAX_HEIGHT - SEA_LEVEL);
  return Math.max(0, baseTemp / 255 - land * 0.55);
}

export function landHeight01(height: number): number {
  return Math.max(0, height - SEA_LEVEL) / (MAX_HEIGHT - SEA_LEVEL);
}
