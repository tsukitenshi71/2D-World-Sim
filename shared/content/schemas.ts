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

export const SpeciesSchema = z.object({
  id,
  name: z.string().min(1).max(48),
  /** Plural form for messages (defaults to name + "s"). */
  plural: z.string().max(48).optional(),
  description: z.string().max(400).default(''),
  /** Illustration template (client creature art) — custom sprite sheets arrive with the Content Studio. */
  art: z.string().max(48),
  /** Body length in tiles (drawing scale). */
  size: z.number().min(0.2).max(4),
  diet: z.enum(['herbivore', 'carnivore', 'omnivore']),
  /** Species ids this one hunts. */
  prey: z.array(id).default([]),
  /** Biome tags it prefers to live in and spawn on. */
  habitats: z.array(id).min(1),
  /** Walking speed in tiles per tick; running is 1.7×. */
  speed: z.number().min(0.005).max(0.5),
  lifespanDays: z.number().min(5).max(5000),
  maturityDays: z.number().min(1).max(1000),
  litter: z.tuple([z.number().int().min(1).max(12), z.number().int().min(1).max(12)]),
  breedCooldownDays: z.number().min(1).max(1000),
  /** Days it survives without eating. */
  starveDays: z.number().min(1).max(200),
  /** 0 solitary … 1 strongly herding. */
  herd: unit.default(0),
  /** Comfortable effective temperature range 0..1. */
  temperature: range.default([0, 1]),
  /** Animals spawned per 1000 suitable tiles when a world is populated. */
  density: z.number().min(0).max(50),
  maxPopulation: z.number().int().min(1).max(20000).default(1500),
  /** Distance (tiles) it notices predators/prey. */
  senseRange: z.number().min(1).max(30).default(8),
});
export type SpeciesDef = z.infer<typeof SpeciesSchema>;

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
  species: z.array(SpeciesSchema).default([]),
  generator: GeneratorSchema.optional(),
});
export type ContentPack = z.infer<typeof ContentPackSchema>;
export type ContentPackInput = z.input<typeof ContentPackSchema>;
