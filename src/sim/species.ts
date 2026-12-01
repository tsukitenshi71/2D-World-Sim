// Creature species (data). Behaviour comes from the shared creature AI driven by these parameters.
import type { Biome } from './world.ts';
import type { Drop } from './content.ts';

export type Diet = 'herbivore' | 'carnivore' | 'omnivore' | 'piscivore';
export type Temper = 'skittish' | 'passive' | 'defensive' | 'territorial' | 'aggressive';
export type Social = 'solitary' | 'pair' | 'herd' | 'pack' | 'flock';
export type TameMethod = 'feed' | 'trust' | 'egg' | 'rescue' | 'none';
export type Job = 'mount' | 'cargo' | 'farm' | 'gather' | 'guard' | 'hunt' | 'war' | 'scout' | 'fly';

export interface Species {
  id: string; name: string; sprite: string; size: number; // size: collision radius in tiles
  hp: number; speed: number; dmg: number; reach: number; atkMs: number; armor?: number;
  diet: Diet; temper: Temper; social: Social; groupSize: [number, number];
  habitat: Biome[]; night?: boolean; aquatic?: boolean; flying?: boolean; rarity: number; // spawn weight
  prey?: string[]; foods: string[];      // item ids it eats / is tamed with
  tame: TameMethod; tameEffort: number;  // feeds / trust points needed
  jobs: Job[]; rideSpeed?: number; carry?: number;
  lifespanDays: number; adultDays: number; litter: [number, number]; gestDays: number;
  drops: Drop[]; xp: number; boss?: boolean; legendary?: boolean;
  sense: number;  // detection radius (tiles)
  lore: string;
  priorities?: Behavior[]; // utility/behaviour-tree selector order (Content Studio editable)
  sprite_pack?: string;
}
export type Behavior = 'orders' | 'threat' | 'hunt' | 'thirst' | 'hunger' | 'sleep' | 'breed' | 'herd' | 'wander';
export const DEFAULT_PRIORITIES: Behavior[] = ['orders', 'threat', 'hunt', 'thirst', 'hunger', 'sleep', 'breed', 'herd', 'wander'];

export const SPECIES: Species[] = [
  { id: 'compy', name: 'Skitterjaw', sprite: 'compy', size: 0.25, hp: 12, speed: 4.2, dmg: 2, reach: 0.8, atkMs: 600, diet: 'carnivore', temper: 'skittish', social: 'flock', groupSize: [4, 8],
    habitat: ['jungle', 'grassland', 'forest', 'beach'], rarity: 4, foods: ['raw_meat', 'raw_fish'], tame: 'feed', tameEffort: 3, jobs: ['gather', 'scout'],
    lifespanDays: 120, adultDays: 6, litter: [2, 4], gestDays: 3, drops: [['raw_meat', 1, 1], ['feather', 0, 2]], xp: 4, sense: 7,
    lore: 'Tiny scavengers that follow larger hunters. Tamed flocks fetch small items and squawk at danger.' },
  { id: 'raptor', name: 'Ember Raptor', sprite: 'raptor', size: 0.4, hp: 46, speed: 5.0, dmg: 9, reach: 1.3, atkMs: 900, diet: 'carnivore', temper: 'aggressive', social: 'pack', groupSize: [2, 4],
    habitat: ['jungle', 'forest', 'grassland'], rarity: 2, prey: ['compy', 'para'], foods: ['raw_meat', 'cooked_meat', 'kibble'], tame: 'egg', tameEffort: 6, jobs: ['mount', 'hunt', 'war'], rideSpeed: 7.5,
    lifespanDays: 400, adultDays: 10, litter: [1, 3], gestDays: 5, drops: [['raw_meat', 2, 3], ['hide', 1, 2], ['claw', 0, 1, 0.5], ['feather', 1, 3], ['fang', 0, 2, 0.6]], xp: 22, sense: 11,
    lore: 'Clever pack hunters. Adults never accept a rider; raise one from an egg and it will die for you.' },
  { id: 'trike', name: 'Sunfrill Horned', sprite: 'trike', size: 0.75, hp: 160, speed: 2.6, dmg: 16, reach: 1.8, atkMs: 1500, armor: 3, diet: 'herbivore', temper: 'defensive', social: 'herd', groupSize: [2, 5],
    habitat: ['grassland', 'jungle', 'forest'], rarity: 2, foods: ['berries', 'fern_frond', 'grain', 'kibble'], tame: 'trust', tameEffort: 10, jobs: ['mount', 'cargo', 'farm', 'war'], rideSpeed: 4.2, carry: 40,
    lifespanDays: 900, adultDays: 18, litter: [1, 2], gestDays: 8, drops: [['raw_meat', 4, 6], ['hide', 2, 4], ['horn', 1, 2]], xp: 45, sense: 8,
    lore: 'Gentle unless the herd is threatened. Feed one by hand, day after day, and it learns your scent.' },
  { id: 'stego', name: 'Plateback', sprite: 'stego', size: 0.75, hp: 190, speed: 2.2, dmg: 20, reach: 2.0, atkMs: 1700, armor: 4, diet: 'herbivore', temper: 'defensive', social: 'herd', groupSize: [1, 4],
    habitat: ['forest', 'grassland', 'wetland'], rarity: 1.5, foods: ['fern_frond', 'berries', 'tuber'], tame: 'trust', tameEffort: 12, jobs: ['cargo', 'guard', 'farm'], carry: 60,
    lifespanDays: 900, adultDays: 20, litter: [1, 2], gestDays: 9, drops: [['raw_meat', 4, 6], ['hide', 2, 4], ['scale', 2, 4]], xp: 50, sense: 7,
    lore: 'Its tail spikes break bones. A tamed plateback guards fields better than any fence.' },
  { id: 'ankylo', name: 'Clubtail', sprite: 'ankylo', size: 0.7, hp: 220, speed: 1.8, dmg: 22, reach: 1.8, atkMs: 1800, armor: 8, diet: 'herbivore', temper: 'territorial', social: 'solitary', groupSize: [1, 2],
    habitat: ['grassland', 'desert', 'mountain', 'volcanic'], rarity: 1, foods: ['fern_frond', 'cactus_flesh', 'tuber'], tame: 'rescue', tameEffort: 1, jobs: ['guard', 'gather', 'war'], carry: 30,
    lifespanDays: 1200, adultDays: 22, litter: [1, 1], gestDays: 10, drops: [['raw_meat', 3, 5], ['scale', 4, 7], ['bone', 2, 4]], xp: 55, sense: 6,
    lore: 'Armour like stone. Free one trapped by predators or a rockfall and it may follow you home.' },
  { id: 'para', name: 'Hornsinger', sprite: 'para', size: 0.55, hp: 90, speed: 3.6, dmg: 6, reach: 1.4, atkMs: 1200, diet: 'herbivore', temper: 'skittish', social: 'herd', groupSize: [3, 7],
    habitat: ['wetland', 'jungle', 'grassland', 'river'], rarity: 3, foods: ['reed', 'berries', 'fern_frond'], tame: 'feed', tameEffort: 6, jobs: ['mount', 'cargo', 'scout'], rideSpeed: 6.0, carry: 25,
    lifespanDays: 700, adultDays: 14, litter: [1, 3], gestDays: 6, drops: [['raw_meat', 3, 4], ['hide', 1, 3]], xp: 25, sense: 12,
    lore: 'Their crest-calls carry for miles. A herd warns the whole valley when a hunter comes.' },
  { id: 'sauro', name: 'Skyneck Titan', sprite: 'sauro', size: 1.1, hp: 520, speed: 1.6, dmg: 30, reach: 2.4, atkMs: 2400, armor: 4, diet: 'herbivore', temper: 'passive', social: 'herd', groupSize: [1, 3],
    habitat: ['grassland', 'forest', 'wetland'], rarity: 0.6, foods: ['fern_frond', 'berries', 'grain'], tame: 'trust', tameEffort: 25, jobs: ['cargo', 'war'], carry: 150, rideSpeed: 3.2,
    lifespanDays: 3000, adultDays: 40, litter: [1, 1], gestDays: 14, drops: [['raw_meat', 10, 16], ['hide', 5, 8], ['bone', 4, 8]], xp: 120, sense: 9,
    lore: 'Walking hills. A tamed titan is a moving fortress — and eats a field a day.' },
  { id: 'ptero', name: 'Skyfin', sprite: 'ptero', size: 0.35, hp: 38, speed: 5.5, dmg: 7, reach: 1.4, atkMs: 1000, diet: 'piscivore', temper: 'territorial', social: 'flock', groupSize: [2, 4],
    habitat: ['beach', 'mountain', 'river', 'snow'], flying: true, rarity: 2, foods: ['raw_fish', 'cooked_fish'], tame: 'egg', tameEffort: 4, jobs: ['scout', 'fly'],
    lifespanDays: 500, adultDays: 12, litter: [1, 2], gestDays: 6, drops: [['feather', 2, 4], ['raw_meat', 1, 2], ['bone', 1, 2]], xp: 20, sense: 13,
    lore: 'Skyfins wheel over cliffs and coasts and dive on anything near their nests. Raised from an egg, one becomes a scout that circles above enemies.' },
  { id: 'mosa', name: 'Abyss Serpent', sprite: 'mosa', size: 0.9, hp: 420, speed: 3.2, dmg: 30, reach: 2.2, atkMs: 1500, armor: 3, diet: 'carnivore', temper: 'aggressive', social: 'solitary', groupSize: [1, 1],
    habitat: ['ocean'], aquatic: true, rarity: 0.4, legendary: true, prey: ['para'], foods: ['raw_fish'], tame: 'none', tameEffort: 0, jobs: [],
    lifespanDays: 99999, adultDays: 1, litter: [0, 0], gestDays: 0, drops: [['trophy_serpent', 1, 1], ['scale', 6, 10], ['raw_fish', 4, 8], ['relic_shard', 0, 2, 0.5]], xp: 160, sense: 10,
    lore: 'A shadow under the waves. It drags swimmers into the deep. Its scales turn spears.' },
  { id: 'matriarch', name: 'Herd Matriarch', sprite: 'matriarch', size: 0.85, hp: 700, speed: 2.8, dmg: 32, reach: 2.2, atkMs: 1400, armor: 6, diet: 'herbivore', temper: 'territorial', social: 'solitary', groupSize: [1, 1],
    habitat: [], rarity: 0, foods: [], tame: 'none', tameEffort: 0, jobs: [], boss: true,
    lifespanDays: 99999, adultDays: 1, litter: [0, 0], gestDays: 0, drops: [['trophy_matriarch', 1, 1], ['frill_shield', 1, 1, 0.5], ['egg_trike', 1, 2], ['horn', 3, 5], ['relic_shard', 2, 4]], xp: 300, sense: 9,
    lore: 'Ancient queen of the horned herds, sealed under the mountain by a clan long gone. Her charge cracks stone.' },
  { id: 'rex', name: 'Ash Tyrant', sprite: 'rex', size: 1.0, hp: 900, speed: 3.4, dmg: 45, reach: 2.6, atkMs: 1600, armor: 6, diet: 'carnivore', temper: 'aggressive', social: 'solitary', groupSize: [1, 1],
    habitat: ['volcanic'], rarity: 0, prey: ['trike', 'para', 'stego'], foods: ['raw_meat'], tame: 'none', tameEffort: 0, jobs: [], boss: true,
    lifespanDays: 99999, adultDays: 1, litter: [0, 0], gestDays: 0, drops: [['trophy_tyrant', 1, 1], ['tyrant_cleaver', 1, 1, 0.35], ['legend_heart', 0, 1, 0.15], ['raw_meat', 10, 14], ['scale', 6, 10]], xp: 400, sense: 16,
    lore: 'The volcano\'s lord. Its roar shakes ash from the sky. Three phases: stalking, the burning charge, and the last stand in the crater.' },
];

export const speciesById = new Map(SPECIES.map((s) => [s.id, s]));
export function registerSpecies(sp: Species) { const i = SPECIES.findIndex((x) => x.id === sp.id); if (i >= 0) SPECIES[i] = sp; else SPECIES.push(sp); speciesById.set(sp.id, sp); }
