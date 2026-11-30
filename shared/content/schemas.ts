// Validated, versioned schemas for content packs. New content categories are
// added here as new optional arrays so older packs stay valid.
import { z } from 'zod';

export const CONTENT_SCHEMA_VERSION = 1;

const id = z.string().regex(/^[a-z][a-z0-9_]{1,47}$/, 'ids are lowercase snake_case, 2-48 chars');
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const unit = z.number().min(0).max(1);
const range = z.tuple([unit, unit]).refine(([a, b]) => a <= b, 'range min must be <= max');

/** Procedural pixel-art styles the renderer knows how to draw. Sprite-based tiles come later. */
export const TILE_STYLES = [
  'grass', 'forest', 'jungle', 'conifer', 'sand', 'dunes', 'rock', 'snow', 'ice',
  'water', 'deep_water', 'swamp', 'lava', 'savanna', 'tundra', 'beach',
] as const;

export const BiomeSchema = z.object({
  id,
  name: z.string().min(1).max(48),
  kind: z.enum(['land', 'water']),
  description: z.string().max(400).default(''),
  color: hexColor,
  colorAlt: hexColor,
  /** Natural surface colour used by the realistic renderer (defaults to color). */
  albedo: hexColor.optional(),
  style: z.enum(TILE_STYLES),
  tags: z.array(id).default([]),
  fertility: unit.default(0.5),
  maxVegetation: unit.default(0.5),
  movementCost: z.number().min(0.1).max(20).default(1),
  /** Climate conditions used when classifying generated or re-shaped terrain. */
  rules: z
    .object({ height: range.optional(), temperature: range.optional(), rainfall: range.optional() })
    .default({}),
  /** Higher priority rules are tested first. Biomes with placement=special are only placed by generator passes or painting. */
  priority: z.number().int().min(0).max(1000).default(0),
  placement: z.enum(['classified', 'special']).default('classified'),
});
export type BiomeDef = z.infer<typeof BiomeSchema>;

export const ResourceSchema = z.object({
  id,
  name: z.string().min(1).max(48),
  description: z.string().max(400).default(''),
  color: hexColor,
  /** 0..1 — how much of eligible terrain gets this resource. */
  abundance: unit,
  /** Noise scale: larger values make bigger, sparser veins. */
  veinScale: z.number().min(2).max(200).default(20),
  /** Biome tags this resource can appear under. Empty = any land. */
  biomeTags: z.array(id).default([]),
  minHeight: unit.default(0),
  underground: z.boolean().default(true),
});
export type ResourceDef = z.infer<typeof ResourceSchema>;

export const GeneratorSchema = z.object({
  shallowWater: id,
  deepWater: id,
  river: id,
  lake: id,
  beach: id,
  volcanic: id,
  fallbackLand: id,
});

export const ContentPackSchema = z.object({
  schemaVersion: z.literal(CONTENT_SCHEMA_VERSION),
  id,
  name: z.string().min(1).max(80),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  description: z.string().max(1000).default(''),
  biomes: z.array(BiomeSchema).default([]),
  resources: z.array(ResourceSchema).default([]),
  generator: GeneratorSchema.optional(),
});
export type ContentPack = z.infer<typeof ContentPackSchema>;
export type ContentPackInput = z.input<typeof ContentPackSchema>;
