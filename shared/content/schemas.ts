// Validated, versioned content-pack schemas (v2: top-down 3/4 layered block world).
// Everything the engine knows about blocks, walls, items, recipes, biomes and
// creatures comes from packs like these — new content needs no code changes.
import { z } from 'zod';

export const CONTENT_SCHEMA_VERSION = 2;

const id = z.string().regex(/^[a-z][a-z0-9_]{1,47}$/, 'ids are lowercase snake_case, 2-48 chars');
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const unit = z.number().min(0).max(1);
const range = z.tuple([unit, unit]).refine(([a, b]) => a <= b, 'range min must be <= max');
const intRange = z.tuple([z.number().int().min(0), z.number().int().min(0)]).refine(([a, b]) => a <= b, 'range min must be <= max');

export const TOOL_TYPES = ['pickaxe', 'axe', 'hammer', 'hoe', 'any'] as const;
export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;

/** Procedural texture styles the client knows how to paint (sprite sheets can replace them later). */
/** Painter styles for blocks (things standing on a tile). */
export const BLOCK_STYLES = [
  'rock', 'ore', 'crystal', 'boulder', 'tree', 'bush', 'cactus', 'plant', 'flower', 'mushroom', 'wall', 'fence',
  'torch', 'workbench', 'furnace', 'chest', 'stairs_down', 'stairs_up', 'bedrock', 'glass', 'door', 'horsetail', 'fern',
] as const;
/** Painter styles for floors (the ground layer). */
export const FLOOR_STYLES = [
  'grass', 'dirt', 'sand', 'snow', 'ice', 'mud', 'jungle_grass', 'stone', 'cave', 'ash', 'planks', 'tiles', 'path', 'farmland', 'gravel',
] as const;

const DropSchema = z.object({ item: id, count: intRange.default([1, 1]), chance: unit.default(1) });

export const SPECIES_ROLES = ['apex', 'predator', 'pack_hunter', 'small_hunter', 'scavenger', 'grazer', 'giant_grazer', 'ambient', 'aquatic'] as const;

/** A sprite image inside a content pack, plus its attribution (required for every shipped asset). */
export const SpriteSchema = z.object({
  /** Path relative to the pack folder, e.g. "art/creatures/tyrannosaurus.png". */
  image: z.string().regex(/^[a-z0-9_\-/]+\.png$/, 'sprite paths are lowercase relative .png paths').refine((p) => !p.split('/').includes('..'), 'no ".." in sprite paths'),
  /** "single" = one side-view pose; "grid3x4" = 3 walk frames × 4 facings (up, right, down, left). */
  layout: z.enum(['single', 'grid3x4']).default('single'),
  /** Which way a "single" pose faces (the renderer mirrors it for the other side). */
  facing: z.enum(['left', 'right']).default('right'),
  /** The image already contains a ground shadow. */
  shadow: z.boolean().default(false),
  /** Draw scale relative to the image's native pixels (32 px = one tile). */
  scale: z.number().min(0.25).max(6).default(1),
  /** Multiply tint for variants (bosses, alphas) that reuse another species' art. */
  tint: hexColor.optional(),
  credit: z.string().min(1).max(200),
  license: z.string().min(1).max(60),
  source: z.string().max(300).optional(),
});
export type SpriteDef = z.infer<typeof SpriteSchema>;

export const BlockSchema = z.object({
  id,
  name: z.string().min(1).max(48),
  description: z.string().max(400).default(''),
  style: z.enum(BLOCK_STYLES),
  color: hexColor,
  colorAlt: hexColor,
  /** Ore / highlight colour for ore, crystal and decoration styles. */
  accent: hexColor.optional(),
  solid: z.boolean().default(true),
  /** How much light the block stops (0 transparent … 1 opaque). */
  opacity: unit.default(1),
  /** Light emitted, 0..1, and its colour. */
  light: unit.default(0),
  lightColor: hexColor.default('#ffd9a0'),
  /** Hit points; each swing deals the tool's damage. */
  durability: z.number().min(1).max(10000).default(40),
  tool: z.enum(TOOL_TYPES).default('pickaxe'),
  /** Minimum tool tier able to break it. */
  minTier: z.number().int().min(0).max(20).default(0),
  unbreakable: z.boolean().default(false),
  /** Visual height in tiles (3/4 view): rocks ~1, walls ~1.4, trees ~3. */
  height: z.number().min(0).max(8).default(1),
  /** Style variant (e.g. tree species: oak, pine, palm, jungle, birch). */
  variant: z.string().max(32).optional(),
  drops: z.array(DropSchema).optional(),
  /** Crafting station capability (e.g. "workbench", "furnace"). */
  station: id.optional(),
  /** Travels between levels: +1 = down, -1 = up. */
  stairs: z.number().int().min(-1).max(1).optional(),
});
export type BlockDef = z.infer<typeof BlockSchema>;

export const FloorSchema = z.object({
  id,
  name: z.string().min(1).max(48),
  style: z.enum(FLOOR_STYLES),
  color: hexColor,
  colorAlt: hexColor,
  accent: hexColor.optional(),
  durability: z.number().min(1).max(10000).default(30),
  tool: z.enum(TOOL_TYPES).default('hammer'),
  drops: z.array(DropSchema).optional(),
  /** Walking speed multiplier. */
  speed: z.number().min(0.2).max(2).default(1),
  /** Natural floors are generated; built floors are placed by players/NPCs. */
  natural: z.boolean().default(true),
});
export type FloorDef = z.infer<typeof FloorSchema>;

export const LiquidSchema = z.object({
  id,
  name: z.string().min(1).max(48),
  color: hexColor,
  /** 0..1 opacity of the liquid surface when drawn. */
  alpha: unit.default(0.65),
  light: unit.default(0),
  /** Damage per second to creatures inside. */
  damage: z.number().min(0).max(1000).default(0),
  /** Movement drag inside (0 none … 1 heavy). */
  drag: unit.default(0.5),
});
export type LiquidDef = z.infer<typeof LiquidSchema>;

export const ItemSchema = z.object({
  id,
  name: z.string().min(1).max(48),
  description: z.string().max(400).default(''),
  category: z.enum(['block', 'wall', 'tool', 'weapon', 'material', 'food', 'furniture', 'light', 'armor', 'misc']),
  maxStack: z.number().int().min(1).max(9999).default(999),
  rarity: z.enum(RARITIES).default('common'),
  value: z.number().int().min(0).default(1),
  places: id.optional(),
  placesFloor: id.optional(),
  tool: z
    .object({
      type: z.enum(['pickaxe', 'axe', 'hammer', 'hoe']),
      tier: z.number().int().min(0).max(20),
      /** Damage dealt to blocks per swing. */
      power: z.number().min(1).max(1000),
      /** Swings per second. */
      speed: z.number().min(0.5).max(10).default(3),
      /** Reach in tiles. */
      reach: z.number().min(2).max(12).default(5),
    })
    .optional(),
  food: z.object({ hunger: z.number().min(0).max(100), health: z.number().min(0).max(100).default(0) }).optional(),
  /** Melee weapon stats (tools without this deal a little damage based on their power). */
  weapon: z.object({ damage: z.number().min(1).max(500), speed: z.number().min(0.3).max(5).default(1.6), reach: z.number().min(1).max(6).default(1.8) }).optional(),
  /** Worn armour: damage taken is reduced by defense / (defense + 20). */
  armor: z.object({ defense: z.number().min(0).max(200), warmth: z.number().min(0).max(10).default(0) }).optional(),
  /** Icon drawing hint for non-block items. */
  icon: z.string().max(48).optional(),
  color: hexColor.optional(),
});
export type ItemDef = z.infer<typeof ItemSchema>;

export const RecipeSchema = z.object({
  id,
  output: z.object({ item: id, count: z.number().int().min(1).max(999).default(1) }),
  inputs: z.array(z.object({ item: id, count: z.number().int().min(1).max(999) })).min(1),
  /** Required nearby station capability (blocks with `station`). Omit for hand crafting. */
  station: id.optional(),
  /** First world era in which this recipe is known (metal tools come long after the stone age). */
  minEra: z.number().int().min(1).max(20).default(1),
});
export type RecipeDef = z.infer<typeof RecipeSchema>;

export const SurfaceBiomeSchema = z.object({
  id,
  name: z.string().min(1).max(48),
  floor: id,
  /** Ground used instead of `floor` in particular eras (e.g. fern moss before grasses evolved). */
  eraFloors: z.array(z.object({ era: z.number().int().min(1).max(20), floor: id })).optional(),
  /** Climate window this biome claims (0..1 temperature and moisture). */
  temperature: range,
  moisture: range,
  priority: z.number().int().min(0).max(1000).default(0),
  /** Block objects scattered on the biome with a per-tile chance (trees, bushes, boulders, plants). */
  features: z.array(z.object({ block: id, chance: unit, eras: z.array(z.number().int().min(1).max(20)).optional() })).default([]),
  sky: hexColor.optional(),
});
export type SurfaceBiomeDef = z.infer<typeof SurfaceBiomeSchema>;

export const CaveLevelSchema = z.object({
  name: z.string().min(1).max(48),
  floor: id,
  rock: id,
  /** 0 mostly solid … 1 mostly open caverns. */
  openness: unit.default(0.42),
  ores: z.array(z.object({ block: id, frequency: unit, size: z.number().int().min(1).max(40) })).default([]),
  liquid: z.object({ id, chance: unit }).optional(),
  features: z.array(z.object({ block: id, chance: unit })).default([]),
  /** Ambient light 0 dark … 1 bright. */
  ambient: unit.default(0.05),
});
export type CaveLevelDef = z.infer<typeof CaveLevelSchema>;

export const WorldGenSchema = z.object({
  water: id,
  lava: id.optional(),
  shore: id,
  riverbed: id,
  mountainFloor: id,
  mountainRock: id,
  bedrock: id,
  stairsDown: id,
  stairsUp: id,
  /** 0..1 share of the surface that is water. */
  waterLevel: unit.default(0.22),
  /** 0..1 share of the surface that is mountain rock. */
  mountains: unit.default(0.12),
  rivers: z.number().min(0).max(5).default(1),
  caves: z.array(CaveLevelSchema).max(8).default([]),
});

export const SpeciesSchema = z.object({
  id,
  name: z.string().min(1).max(48),
  plural: z.string().max(48).optional(),
  description: z.string().max(400).default(''),
  art: z.string().max(48),
  size: z.number().min(0.2).max(6),
  diet: z.enum(['herbivore', 'carnivore', 'omnivore']),
  prey: z.array(id).default([]),
  habitats: z.array(id).min(1),
  speed: z.number().min(0.005).max(1),
  lifespanDays: z.number().min(5).max(5000),
  maturityDays: z.number().min(1).max(1000),
  litter: z.tuple([z.number().int().min(1).max(12), z.number().int().min(1).max(12)]),
  breedCooldownDays: z.number().min(1).max(1000),
  starveDays: z.number().min(1).max(200),
  herd: unit.default(0),
  temperature: range.default([0, 1]),
  density: z.number().min(0).max(50),
  maxPopulation: z.number().int().min(1).max(20000).default(1500),
  senseRange: z.number().min(1).max(40).default(8),
  /** World eras the species lives in (1 = Age of Dinosaurs on Pangaea, 2 = split continents, 3 = Ice Age, 4 = first farming…).
   *  Omitted = every era. */
  eras: z.array(z.number().int().min(1).max(20)).min(1).optional(),
  /** Behaviour archetype the AI framework maps to a behaviour profile. */
  role: z.enum(SPECIES_ROLES).optional(),
  /** A unique, world-level boss creature (few per world, special loot, announced events). */
  boss: z.boolean().default(false),
  aquatic: z.boolean().default(false),
  /** Spawns on land next to water (crocs, frogs, turtles). */
  nearWater: z.boolean().default(false),
  flying: z.boolean().default(false),
  nocturnal: z.boolean().default(false),
  /** World levels it lives on: 0 = surface, 1.. = cave levels. */
  levels: z.array(z.number().int().min(0).max(8)).min(1).default([0]),
  /** How it treats players: passive (flees), defensive (fights back), territorial (attacks when close), aggressive (hunts). */
  temper: z.enum(['passive', 'defensive', 'territorial', 'aggressive']).optional(),
  /** Group size when spawned (pack/herd). */
  group: z.tuple([z.number().int().min(1).max(60), z.number().int().min(1).max(60)]).default([1, 1]),
  /** Real-world period and body length, shown in the bestiary. */
  period: z.string().max(80).optional(),
  lengthM: z.number().min(0.05).max(60).optional(),
  /** Pixel-art sprite shipped inside the content pack (path relative to the pack folder). */
  sprite: SpriteSchema.optional(),
  /** Loot when killed or butchered. */
  drops: z.array(DropSchema).default([]),
});
export type SpeciesDef = z.infer<typeof SpeciesSchema>;

export const SKILL_BRANCHES = ['gathering', 'hunting', 'crafting', 'building', 'survival'] as const;
export type SkillBranch = (typeof SKILL_BRANCHES)[number];

/** Perk effects add up across unlocked skills. Multipliers are fractions (+0.15 = 15 % more). */
export const SkillEffectsSchema = z.object({
  gatherSpeed: z.number().min(-1).max(5).optional(),
  damage: z.number().min(-1).max(5).optional(),
  maxHp: z.number().min(-100).max(500).optional(),
  maxStamina: z.number().min(-100).max(500).optional(),
  hungerRate: z.number().min(-0.9).max(2).optional(),
  defense: z.number().min(0).max(100).optional(),
  yieldChance: z.number().min(0).max(1).optional(),
  craftRefund: z.number().min(0).max(0.9).optional(),
  regen: z.number().min(0).max(5).optional(),
  tameChance: z.number().min(0).max(1).optional(),
});
export type SkillEffects = z.infer<typeof SkillEffectsSchema>;

export const SkillSchema = z.object({
  id,
  name: z.string().min(1).max(48),
  description: z.string().max(300).default(''),
  branch: z.enum(SKILL_BRANCHES),
  /** Skill points it costs. */
  cost: z.number().int().min(1).max(10).default(1),
  /** Minimum level in its branch. */
  level: z.number().int().min(0).max(50).default(0),
  requires: z.array(id).default([]),
  effects: SkillEffectsSchema.default({}),
  /** Grid position in the tree view (column = tier). */
  tier: z.number().int().min(0).max(10).default(0),
});
export type SkillDef = z.infer<typeof SkillSchema>;

export const ContentPackSchema = z.object({
  schemaVersion: z.literal(CONTENT_SCHEMA_VERSION),
  id,
  name: z.string().min(1).max(80),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  description: z.string().max(1000).default(''),
  blocks: z.array(BlockSchema).default([]),
  floors: z.array(FloorSchema).default([]),
  liquids: z.array(LiquidSchema).default([]),
  items: z.array(ItemSchema).default([]),
  recipes: z.array(RecipeSchema).default([]),
  biomes: z.array(SurfaceBiomeSchema).default([]),
  species: z.array(SpeciesSchema).default([]),
  skills: z.array(SkillSchema).default([]),
  worldgen: WorldGenSchema.optional(),
  /** Items a new character starts with. */
  starterKit: z.array(z.object({ item: id, count: z.number().int().min(1).max(9999) })).optional(),
});
export type ContentPack = z.infer<typeof ContentPackSchema>;
export type ContentPackInput = z.input<typeof ContentPackSchema>;
