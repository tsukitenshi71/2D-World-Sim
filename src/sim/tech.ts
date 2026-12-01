// Eras and the civilisation technology tree (data). Research needs resources, labour (research points
// from researchers / player contributions), infrastructure (a building) and time.
export interface Era { n: number; id: string; name: string; desc: string; warMult: number; materials: string[]; playable: 'full' | 'core' | 'planned' }
export const ERAS: Era[] = [
  { n: 1, id: 'dino', name: 'Dinosaur Era', desc: 'Flint, fire and the first tamed beasts.', warMult: 1, materials: ['wood', 'flint', 'bone', 'hide'], playable: 'full' },
  { n: 2, id: 'stone', name: 'Stone Age', desc: 'Villages, pottery and copper.', warMult: 1.3, materials: ['clay_lump', 'copper_ore', 'charcoal'], playable: 'core' },
  { n: 3, id: 'bronze', name: 'Bronze Age', desc: 'Alloys, wheels and walls.', warMult: 1.7, materials: ['copper_ingot', 'tin_ore', 'bronze_ingot'], playable: 'core' },
  { n: 4, id: 'iron', name: 'Iron Age', desc: 'Iron tools and organised armies.', warMult: 2.2, materials: ['iron_ore'], playable: 'planned' },
  { n: 5, id: 'medieval', name: 'Medieval Era', desc: 'Castles, guilds and cavalry.', warMult: 2.8, materials: [], playable: 'planned' },
  { n: 6, id: 'renaissance', name: 'Renaissance', desc: 'Printing, science and sail.', warMult: 3.5, materials: [], playable: 'planned' },
  { n: 7, id: 'industrial', name: 'Industrial Era', desc: 'Steam and steel.', warMult: 4.5, materials: [], playable: 'planned' },
  { n: 8, id: 'modern', name: 'Modern Era', desc: 'Engines and electricity.', warMult: 6, materials: [], playable: 'planned' },
  { n: 9, id: 'information', name: 'Information Era', desc: 'Networks and computation.', warMult: 8, materials: [], playable: 'planned' },
  { n: 10, id: 'future', name: 'Future Era', desc: 'Fusion and machines that think.', warMult: 10, materials: [], playable: 'planned' },
  { n: 11, id: 'space', name: 'Space Era', desc: 'Beyond the sky.', warMult: 13, materials: [], playable: 'planned' },
];

export type TechBranch = 'agriculture' | 'warfare' | 'medicine' | 'domestication' | 'construction' | 'manufacturing' | 'transport' | 'economy' | 'science';
export interface Tech {
  id: string; name: string; era: number; branch: TechBranch; cost: number; res: [string, number][]; req: string[]; building?: string;
  effect: Partial<Record<'food' | 'army' | 'growth' | 'research' | 'defense' | 'trade' | 'beasts' | 'build', number>>; desc: string;
}
const T = (id: string, name: string, era: number, branch: TechBranch, cost: number, res: [string, number][], req: string[], effect: Tech['effect'], desc: string, building?: string): Tech =>
  ({ id, name, era, branch, cost, res, req, effect, desc, building });

export const TECHS: Tech[] = [
  // ---- Era 1: Dinosaur Era
  T('fire', 'Mastery of Fire', 1, 'science', 20, [['wood', 10]], [], { food: 0.1, research: 0.1 }, 'Cooking and warmth through the night.'),
  T('flintwork', 'Flintknapping', 1, 'manufacturing', 25, [['flint', 8]], [], { army: 0.1, build: 0.1 }, 'Sharper tools, better spears.'),
  T('foraging', 'Seasonal Foraging', 1, 'agriculture', 25, [['berries', 10]], [], { food: 0.15 }, 'Know when the bushes fruit.'),
  T('shelter', 'Hide Shelters', 1, 'construction', 30, [['wood', 12], ['hide', 4]], ['fire'], { growth: 0.15 }, 'Families need roofs.', 'hut'),
  T('cultivation', 'Cultivation', 1, 'agriculture', 45, [['seed_grain', 6], ['wood', 6]], ['foraging'], { food: 0.3 }, 'Tilled fields feed many.'),
  T('herding', 'Herd Watching', 1, 'domestication', 40, [['fern_frond', 12]], ['foraging'], { beasts: 0.2 }, 'Learn the habits of the great herds.'),
  T('egg_lore', 'Egg Lore', 1, 'domestication', 60, [['raw_meat', 8], ['fiber', 10]], ['herding', 'fire'], { beasts: 0.4 }, 'Hatch and raise predators.'),
  T('spearcraft', 'Spear Drills', 1, 'warfare', 45, [['flint', 10], ['wood', 10]], ['flintwork'], { army: 0.25 }, 'Disciplined spear lines.'),
  T('herbal_lore', 'Herbal Lore', 1, 'medicine', 40, [['healing_herb', 6]], ['foraging'], { growth: 0.1, army: 0.05 }, 'Wounds close, fevers break.'),
  T('palisade', 'Palisades', 1, 'construction', 55, [['wood', 30], ['rope', 6]], ['shelter'], { defense: 0.4 }, 'Sharpened stakes around the camp.', 'watchtower'),
  T('barter', 'Barter', 1, 'economy', 35, [['petals', 6], ['bone', 6]], ['fire'], { trade: 0.3 }, 'Exchange instead of raid.'),
  T('trails', 'Game Trails', 1, 'transport', 30, [['stick', 10]], [], { growth: 0.05, army: 0.05 }, 'Paths through the jungle.'),
  T('riding', 'Beast Riding', 1, 'transport', 80, [['leather', 6], ['rope', 6]], ['egg_lore'], { army: 0.2, beasts: 0.2 }, 'Warriors on raptor-back.'),
  T('totems', 'Clan Totems', 1, 'science', 70, [['amber', 2], ['wood', 10]], ['barter', 'shelter'], { research: 0.25, growth: 0.1 }, 'Shared stories bind the clan.', 'totem'),
  // ---- Era 2: Stone Age
  T('pottery', 'Pottery', 2, 'manufacturing', 90, [['clay_lump', 20]], ['fire'], { food: 0.15, trade: 0.1 }, 'Store grain, carry water.', 'kiln'),
  T('copper', 'Copper Smelting', 2, 'manufacturing', 140, [['copper_ore', 10], ['charcoal', 10]], ['pottery'], { army: 0.3, build: 0.2 }, 'The first metal.'),
  T('irrigation', 'Irrigation', 2, 'agriculture', 120, [['stone', 30], ['wood', 20]], ['cultivation'], { food: 0.4 }, 'Channels bring the river to the fields.'),
  T('weaving', 'Weaving', 2, 'manufacturing', 80, [['fiber', 40]], ['shelter'], { growth: 0.1, trade: 0.2 }, 'Cloth, nets and sails.', 'loom'),
  T('mudbrick', 'Mud Brick', 2, 'construction', 110, [['clay_lump', 30]], ['pottery'], { defense: 0.3, growth: 0.15 }, 'Walls that outlast a storm.'),
  T('slings', 'Sling Corps', 2, 'warfare', 100, [['hide', 10], ['stone', 30]], ['spearcraft'], { army: 0.3 }, 'Death from a distance.'),
  T('markets', 'Markets', 2, 'economy', 120, [['pottery', 6]], ['barter', 'pottery'], { trade: 0.5 }, 'A place where clans meet.', 'stall'),
  // ---- Era 3: Bronze Age
  T('bronze', 'Bronze Working', 3, 'manufacturing', 260, [['bronze_ingot', 10]], ['copper'], { army: 0.5, build: 0.3 }, 'Harder than copper, shines like the sun.'),
  T('wheel', 'The Wheel', 3, 'transport', 220, [['planks', 30]], ['weaving'], { trade: 0.3, build: 0.3 }, 'Carts for beasts of burden.'),
  T('writing', 'Writing', 3, 'science', 300, [['clay_lump', 20], ['relic_shard', 2]], ['markets'], { research: 0.5 }, 'Knowledge outlives the knower.'),
  T('walls', 'City Walls', 3, 'construction', 280, [['brick', 60]], ['mudbrick'], { defense: 0.6 }, 'Stone between you and the horde.'),
  T('chariots', 'Beast Chariots', 3, 'warfare', 320, [['bronze_ingot', 6], ['planks', 20]], ['wheel', 'riding'], { army: 0.6, beasts: 0.3 }, 'Horned beasts pulling war carts.'),
];
export const techById = new Map(TECHS.map((t) => [t.id, t]));
