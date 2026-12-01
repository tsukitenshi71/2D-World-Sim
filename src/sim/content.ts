// Core content pack: blocks, decor (plants, trees, structures), items and recipes.
// Content is data: the Content Studio edits these shapes and mod packs are merged by `registerPack`.

export type ToolType = 'hand' | 'pick' | 'axe' | 'shovel' | 'hoe' | 'sword' | 'spear' | 'bow' | 'rod' | 'hammer';
export type Drop = [item: string, min: number, max: number, chance?: number];

export interface BlockDef {
  id: number; name: string; label: string; sprite: string; variants: number;
  solid: boolean; liquid?: 'water' | 'lava'; hardness: number; tool: ToolType; tier: number;
  drops: Drop[]; edge?: string; light?: number; map: string; fertile?: boolean; walkSpeed?: number;
}
export interface DecorDef {
  id: number; name: string; label: string; sprite: string; variants: number;
  solid: boolean; tall?: boolean; harvest?: { tool: ToolType; hits: number; drops: Drop[]; becomes?: string; xp?: [string, number] };
  light?: number; lightColor?: string; growth?: { next: string; days: number; needsWater?: boolean };
  station?: string; crop?: boolean; sway?: number; storage?: number; footprint?: number; bed?: boolean; tags?: string[];
}
export type ItemKind = 'material' | 'tool' | 'weapon' | 'armor' | 'food' | 'block' | 'decor' | 'seed' | 'ammo' | 'trinket' | 'egg' | 'misc';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'unique';
export interface ItemDef {
  id: string; name: string; icon: string; kind: ItemKind; stack: number; rarity?: Rarity; desc?: string; value?: number;
  tool?: { type: ToolType; tier: number; power: number };
  weapon?: { dmg: number; speed: number; reach: number; ranged?: boolean; ammo?: string; knock?: number; special?: string };
  armor?: { slot: 'head' | 'body' | 'legs' | 'shield' | 'trinket'; def: number; special?: string };
  food?: { hunger: number; thirst?: number; hp?: number; buff?: string };
  places?: { block?: string; decor?: string };
  durability?: number;
}
export interface RecipeDef {
  id: string; out: [string, number]; ins: [string, number][]; station?: string; time?: number;
  skill?: string; tech?: string; era?: number;
}

export const BLOCKS: BlockDef[] = [];
export const DECOR: DecorDef[] = [];
export const ITEMS = new Map<string, ItemDef>();
export const RECIPES: RecipeDef[] = [];
export const blockByName = new Map<string, BlockDef>();
export const decorByName = new Map<string, DecorDef>();

function B(name: string, label: string, o: Partial<BlockDef> & { map: string }) {
  const d: BlockDef = { id: BLOCKS.length, name, label, sprite: name, variants: 4, solid: true, hardness: 1, tool: 'pick', tier: 0, drops: [[name, 1, 1]], ...o };
  BLOCKS.push(d); blockByName.set(name, d); return d;
}
function D(name: string, label: string, o: Partial<DecorDef> = {}) {
  const d: DecorDef = { id: DECOR.length, name, label, sprite: name, variants: 1, solid: false, ...o };
  DECOR.push(d); decorByName.set(name, d); return d;
}
function I(id: string, name: string, kind: ItemKind, o: Partial<ItemDef> = {}) {
  const d: ItemDef = { id, name, icon: id, kind, stack: kind === 'tool' || kind === 'weapon' || kind === 'armor' ? 1 : 99, rarity: 'common', ...o };
  ITEMS.set(id, d); return d;
}
function C(out: [string, number], ins: [string, number][], station?: string, o: Partial<RecipeDef> = {}) {
  RECIPES.push({ id: out[0] + (RECIPES.filter((r) => r.out[0] === out[0]).length || ''), out, ins, station, ...o });
}

// ------------------------------------------------------------------ blocks (id 0 = air)
B('air', 'Air', { solid: false, map: '#000000', drops: [] });
B('grass', 'Grass', { tool: 'shovel', hardness: 0.6, drops: [['dirt', 1, 1]], edge: 'grass', map: '#5a9e3a', fertile: true });
B('jungle_grass', 'Jungle Grass', { tool: 'shovel', hardness: 0.6, drops: [['dirt', 1, 1]], edge: 'jungle_grass', map: '#3f8a34', fertile: true });
B('dry_grass', 'Dry Grass', { tool: 'shovel', hardness: 0.6, drops: [['dirt', 1, 1]], edge: 'dry_grass', map: '#a49a44', fertile: true });
B('dirt', 'Dirt', { tool: 'shovel', hardness: 0.5, map: '#70442c', fertile: true });
B('mud', 'Mud', { tool: 'shovel', hardness: 0.5, map: '#4e3a28', walkSpeed: 0.7, drops: [['clay_lump', 1, 2]] });
B('marsh', 'Marsh Grass', { tool: 'shovel', hardness: 0.5, map: '#4e7a3a', edge: 'marsh', drops: [['dirt', 1, 1]], fertile: true });
B('sand', 'Sand', { tool: 'shovel', hardness: 0.4, map: '#e2c47e', edge: 'sand' });
B('red_sand', 'Red Sand', { tool: 'shovel', hardness: 0.4, map: '#cc7e4a', drops: [['sand', 1, 1]] });
B('snow', 'Snow', { tool: 'shovel', hardness: 0.4, map: '#eef4fc', edge: 'snow', drops: [['snowball', 1, 2]] });
B('ice', 'Ice', { hardness: 0.8, map: '#80b8e0', drops: [] , walkSpeed: 1.25 });
B('stone', 'Stone', { hardness: 1.6, map: '#6c5862', drops: [['stone', 1, 1], ['flint', 1, 1, 0.12]] });
B('deepstone', 'Deepstone', { hardness: 2.4, tier: 1, map: '#3d3346', drops: [['stone', 1, 1]] });
B('basalt', 'Basalt', { hardness: 2.0, map: '#352632' });
B('ash', 'Ash Soil', { tool: 'shovel', hardness: 0.6, map: '#544a54', drops: [['dirt', 1, 1]] });
B('obsidian', 'Obsidian', { hardness: 4, tier: 2, map: '#30204a', drops: [['obsidian', 1, 1]] });
B('clay', 'Clay', { tool: 'shovel', hardness: 0.7, map: '#b05a3e', drops: [['clay_lump', 2, 4]] });
B('gravel', 'Gravel', { tool: 'shovel', hardness: 0.6, map: '#665a5a', drops: [['gravel', 1, 1], ['flint', 1, 1, 0.3]] });
B('mossy_stone', 'Mossy Stone', { hardness: 1.5, map: '#3e7a3a', drops: [['stone', 1, 1], ['moss', 1, 1, 0.5]] });
B('cobble', 'Cobblestone', { hardness: 1.6, map: '#75606a' });
B('planks', 'Planks', { tool: 'axe', hardness: 1, variants: 2, map: '#905a30' });
B('log', 'Log Wall', { tool: 'axe', hardness: 1.2, variants: 2, map: '#583622' });
B('thatch', 'Thatch', { tool: 'hand', hardness: 0.5, variants: 2, map: '#b89040' });
B('brick', 'Mud Brick', { hardness: 1.4, variants: 2, map: '#946052' });
B('ruin_brick', 'Ancient Brick', { hardness: 2.2, tier: 1, variants: 3, map: '#7e788a', drops: [['ancient_brick', 1, 1]] });
B('farmland', 'Farmland', { tool: 'shovel', hardness: 0.5, variants: 2, map: '#5c3622', drops: [['dirt', 1, 1]], fertile: true });
B('path', 'Packed Path', { tool: 'shovel', hardness: 0.6, map: '#a4885e', drops: [['dirt', 1, 1]], walkSpeed: 1.2 });
B('bedrock', 'Bedrock', { hardness: 9999, tier: 99, variants: 2, map: '#1a1420', drops: [] });
B('ore_coal', 'Coal Seam', { hardness: 1.8, variants: 3, map: '#2c2830', drops: [['coal', 1, 2]] });
B('ore_copper', 'Copper Ore', { hardness: 2.0, tier: 1, variants: 3, map: '#c0642a', drops: [['copper_ore', 1, 1]] });
B('ore_tin', 'Tin Ore', { hardness: 2.0, tier: 1, variants: 3, map: '#8a98a8', drops: [['tin_ore', 1, 1]] });
B('ore_iron', 'Iron Ore', { hardness: 2.6, tier: 2, variants: 3, map: '#a05a40', drops: [['iron_ore', 1, 1]] });
B('ore_gold', 'Gold Ore', { hardness: 2.4, tier: 2, variants: 3, map: '#f0c030', drops: [['gold_ore', 1, 1]] });
B('ore_crystal', 'Crystal Vein', { hardness: 2.2, tier: 1, variants: 3, map: '#5ad0ff', light: 6, drops: [['crystal', 1, 2]] });
B('ore_amber', 'Amber Deposit', { hardness: 1.6, variants: 3, map: '#f0a020', drops: [['amber', 1, 1]] });
B('ore_flint', 'Flint Nodules', { hardness: 1.4, variants: 3, map: '#4a4458', drops: [['flint', 1, 3]] });
B('water', 'Water', { solid: false, liquid: 'water', hardness: 9999, map: '#1e6aa2', drops: [], variants: 1 });
B('lava', 'Lava', { solid: false, liquid: 'lava', hardness: 9999, map: '#ff7a20', drops: [], light: 14, variants: 1 });

export const AIR = 0;
export const bid = (n: string) => { const b = blockByName.get(n); if (!b) throw new Error('no block ' + n); return b.id; };

// ------------------------------------------------------------------ decor (id 0 = none)
D('none', 'None');
const wood = (n: number, extra: Drop[] = []): Drop[] => [['wood', n, n + 2], ['fiber', 0, 2, 0.5], ...extra];
D('palm', 'Palm Tree', { variants: 3, solid: true, tall: true, sway: 1, harvest: { tool: 'axe', hits: 5, drops: wood(3, [['coconut', 1, 2, 0.6]]), becomes: 'stump', xp: ['gathering', 6] } });
D('jungle_tree', 'Jungle Giant', { variants: 3, solid: true, tall: true, sway: 0.5, harvest: { tool: 'axe', hits: 8, drops: wood(5, [['vine', 1, 3, 0.7], ['resin', 1, 1, 0.25]]), becomes: 'stump', xp: ['gathering', 10] } });
D('fern_tree', 'Tree Fern', { variants: 3, solid: true, tall: true, sway: 1, harvest: { tool: 'axe', hits: 4, drops: wood(2, [['fern_frond', 1, 3]]), becomes: 'stump', xp: ['gathering', 5] } });
D('conifer', 'Araucaria', { variants: 3, solid: true, tall: true, sway: 0.3, harvest: { tool: 'axe', hits: 7, drops: wood(4, [['resin', 1, 2, 0.5], ['pine_nut', 1, 2, 0.3]]), becomes: 'stump', xp: ['gathering', 8] } });
D('snow_pine', 'Snow Pine', { variants: 2, solid: true, tall: true, sway: 0.2, harvest: { tool: 'axe', hits: 7, drops: wood(4, [['resin', 1, 2, 0.5]]), becomes: 'stump', xp: ['gathering', 8] } });
D('broadleaf', 'Ginkgo', { variants: 3, solid: true, tall: true, sway: 0.4, harvest: { tool: 'axe', hits: 6, drops: wood(4, [['ginkgo_nut', 1, 2, 0.4]]), becomes: 'stump', xp: ['gathering', 8] } });
D('dead_tree', 'Charred Tree', { variants: 2, solid: true, tall: true, harvest: { tool: 'axe', hits: 3, drops: [['wood', 1, 2], ['charcoal', 1, 2, 0.6]], xp: ['gathering', 3] } });
D('cycad', 'Cycad', { variants: 2, solid: true, sway: 0.6, harvest: { tool: 'axe', hits: 3, drops: [['wood', 1, 1], ['cycad_seed', 1, 2, 0.5], ['fern_frond', 1, 2]], xp: ['gathering', 3] } });
D('stump', 'Stump', { harvest: { tool: 'axe', hits: 2, drops: [['wood', 1, 1], ['sapling', 0, 1, 0.5]] } });
D('bush', 'Berry Bush', { variants: 2, sway: 0.6, harvest: { tool: 'hand', hits: 1, drops: [['berries', 2, 4], ['seed_berry', 0, 1, 0.3]], becomes: 'bush_bare', xp: ['farming', 2] } });
D('bush_bare', 'Bare Bush', { sway: 0.6, growth: { next: 'bush', days: 3 }, harvest: { tool: 'hand', hits: 2, drops: [['fiber', 1, 2], ['stick', 1, 2]] } });
D('fern', 'Fern', { variants: 4, sway: 1, harvest: { tool: 'hand', hits: 1, drops: [['fern_frond', 1, 2], ['fiber', 0, 1]] } });
D('tall_grass', 'Tall Grass', { variants: 4, sway: 1.2, harvest: { tool: 'hand', hits: 1, drops: [['fiber', 1, 2], ['seed_grain', 0, 1, 0.15]] } });
D('flowers', 'Wildflowers', { variants: 6, sway: 1, harvest: { tool: 'hand', hits: 1, drops: [['petals', 1, 2], ['seed_herb', 0, 1, 0.2]] } });
D('jungle_flower', 'Fire Lily', { variants: 3, sway: 0.8, harvest: { tool: 'hand', hits: 1, drops: [['petals', 1, 2], ['healing_herb', 0, 1, 0.3]] } });
D('herb', 'Healing Herb', { variants: 2, sway: 0.8, harvest: { tool: 'hand', hits: 1, drops: [['healing_herb', 1, 2], ['seed_herb', 0, 1, 0.4]], xp: ['healing', 3] } });
D('reeds', 'Reeds', { variants: 3, sway: 1.2, harvest: { tool: 'hand', hits: 1, drops: [['reed', 1, 3]] } });
D('lily', 'Water Lily', { variants: 3, harvest: { tool: 'hand', hits: 1, drops: [['petals', 1, 1]] } });
D('cactus', 'Cactus', { variants: 3, solid: true, harvest: { tool: 'axe', hits: 2, drops: [['cactus_flesh', 1, 2]] } });
D('desert_shrub', 'Dry Shrub', { variants: 2, sway: 0.5, harvest: { tool: 'hand', hits: 1, drops: [['stick', 1, 2], ['fiber', 1, 1]] } });
D('mushroom', 'Glowcap', { variants: 3, light: 4, lightColor: '#7ae0c0', harvest: { tool: 'hand', hits: 1, drops: [['mushroom', 1, 2]] } });
D('boulder', 'Boulder', { variants: 3, solid: true, harvest: { tool: 'pick', hits: 4, drops: [['stone', 2, 4], ['flint', 1, 2, 0.5]], xp: ['gathering', 4] } });
D('pebbles', 'Loose Stones', { variants: 3, harvest: { tool: 'hand', hits: 1, drops: [['stone', 1, 1], ['flint', 1, 1, 0.4]] } });
D('sticks', 'Fallen Branches', { variants: 2, harvest: { tool: 'hand', hits: 1, drops: [['stick', 1, 3]] } });
D('bones', 'Old Bones', { variants: 3, harvest: { tool: 'hand', hits: 1, drops: [['bone', 1, 3]] } });
D('crystal_cluster', 'Crystal Cluster', { variants: 2, solid: true, light: 8, lightColor: '#5ad0ff', harvest: { tool: 'pick', hits: 3, drops: [['crystal', 1, 3]] } });
D('ember_vent', 'Ember Vent', { light: 8, lightColor: '#ff7a20' });
D('snow_rock', 'Snowy Rock', { variants: 2, solid: true, harvest: { tool: 'pick', hits: 3, drops: [['stone', 1, 3]] } });
D('nest', 'Dinosaur Nest', { harvest: { tool: 'hand', hits: 1, drops: [['fiber', 2, 4]] } });
// crops: stage 0..3
for (const crop of ['grain', 'berry', 'herb', 'tuber', 'gourd']) {
  for (let s = 0; s < 4; s++) {
    D(`crop_${crop}_${s}`, `${crop[0].toUpperCase() + crop.slice(1)} crop`, {
      crop: true, sway: 0.6, sprite: `crop_${crop}_${s}`,
      growth: s < 3 ? { next: `crop_${crop}_${s + 1}`, days: crop === 'gourd' ? 3 : 2, needsWater: true } : undefined,
      harvest: s === 3
        ? { tool: 'hand', hits: 1, drops: [[cropItem(crop), 2, 4], [`seed_${crop}`, 1, 2]], xp: ['farming', 8] }
        : { tool: 'hand', hits: 1, drops: [[`seed_${crop}`, 1, 1, 0.6]] },
    });
  }
}
function cropItem(c: string) { return c === 'grain' ? 'grain' : c === 'berry' ? 'berries' : c === 'herb' ? 'healing_herb' : c === 'tuber' ? 'tuber' : 'gourd'; }
// structures and furniture
D('campfire', 'Campfire', { light: 13, lightColor: '#ffa040', station: 'campfire', harvest: { tool: 'hand', hits: 2, drops: [['stone', 2, 3], ['stick', 1, 2]] } });
D('torch', 'Torch', { light: 10, lightColor: '#ffb45a', harvest: { tool: 'hand', hits: 1, drops: [['torch', 1, 1]] } });
D('workbench', 'Workbench', { solid: true, station: 'workbench', harvest: { tool: 'axe', hits: 3, drops: [['workbench', 1, 1]] } });
D('kiln', 'Clay Kiln', { solid: true, station: 'kiln', light: 7, lightColor: '#ff8a30', harvest: { tool: 'pick', hits: 4, drops: [['kiln', 1, 1]] } });
D('tanning_rack', 'Drying Rack', { solid: true, station: 'tanning', harvest: { tool: 'axe', hits: 3, drops: [['tanning_rack', 1, 1]] } });
D('loom', 'Loom', { solid: true, station: 'loom', harvest: { tool: 'axe', hits: 3, drops: [['loom', 1, 1]] } });
D('chest', 'Storage Chest', { solid: true, storage: 24, harvest: { tool: 'axe', hits: 3, drops: [['chest', 1, 1]] } });
D('bed', 'Straw Bed', { bed: true, harvest: { tool: 'hand', hits: 2, drops: [['bed', 1, 1]] } });
D('fence', 'Fence', { variants: 1, solid: true, harvest: { tool: 'axe', hits: 2, drops: [['fence', 1, 1]] } });
D('hut', 'Hide Hut', { solid: true, tall: true, footprint: 2, bed: true, harvest: { tool: 'axe', hits: 8, drops: [['hut_kit', 1, 1]] }, tags: ['home'] });
D('longhouse', 'Thatch Longhouse', { solid: true, tall: true, footprint: 3, bed: true, harvest: { tool: 'axe', hits: 12, drops: [['wood', 10, 14], ['thatch', 4, 6]] }, tags: ['home'] });
D('watchtower', 'Watchtower', { solid: true, tall: true, footprint: 2, harvest: { tool: 'axe', hits: 10, drops: [['wood', 8, 12]] }, tags: ['defense'] });
D('totem', 'Clan Totem', { solid: true, tall: true, light: 6, lightColor: '#ffcf70', harvest: { tool: 'axe', hits: 20, drops: [['wood', 4, 6]] }, tags: ['totem'] });
D('banner', 'Clan Banner', { tall: true, sway: 0.5, harvest: { tool: 'hand', hits: 1, drops: [['banner', 1, 1]] } });
D('pen_trough', 'Feeding Trough', { solid: true, harvest: { tool: 'axe', hits: 2, drops: [['wood', 2, 3]] } });
D('crate', 'Supply Crate', { solid: true, storage: 12, harvest: { tool: 'axe', hits: 2, drops: [['wood', 1, 3]] } });
D('stall', 'Trade Stall', { solid: true, station: 'trade', footprint: 2, harvest: { tool: 'axe', hits: 4, drops: [['wood', 4, 6], ['hide', 1, 2]] } });
D('ruin_pillar', 'Ancient Pillar', { solid: true, tall: true, variants: 2, harvest: { tool: 'pick', hits: 8, drops: [['ancient_brick', 2, 4], ['relic_shard', 0, 1, 0.3]] } });
D('ruin_altar', 'Forgotten Altar', { solid: true, light: 5, lightColor: '#a080ff', harvest: { tool: 'pick', hits: 12, drops: [['relic_shard', 1, 2]] }, tags: ['shrine'] });
D('dungeon_gate', 'Sealed Cavern Gate', { solid: true, tall: true, light: 6, lightColor: '#c060ff', tags: ['dungeon'] });
D('ladder', 'Ladder', { harvest: { tool: 'axe', hits: 1, drops: [['ladder', 1, 1]] } });
D('stairs', 'Stairs', { harvest: { tool: 'axe', hits: 2, drops: [['stairs', 1, 1]] } });
D('sapling', 'Sapling', { growth: { next: 'fern_tree', days: 5 }, harvest: { tool: 'hand', hits: 1, drops: [['sapling', 1, 1]] } });

export const did = (n: string) => { const d = decorByName.get(n); if (!d) throw new Error('no decor ' + n); return d.id; };

// ------------------------------------------------------------------ items
const M = (id: string, name: string, o: Partial<ItemDef> = {}) => I(id, name, 'material', o);
for (const b of BLOCKS) if (b.id > 0 && !b.liquid && b.drops.some((d) => d[0] === b.name)) I(b.name, b.label, 'block', { places: { block: b.name } });
M('wood', 'Wood'); M('stick', 'Stick'); M('fiber', 'Plant Fiber'); M('flint', 'Flint');
M('clay_lump', 'Clay'); M('vine', 'Vine'); M('resin', 'Resin'); M('fern_frond', 'Fern Frond'); M('reed', 'Reed');
M('petals', 'Petals'); M('moss', 'Moss'); M('bone', 'Bone'); M('hide', 'Hide'); M('leather', 'Leather', { rarity: 'uncommon' });
M('scale', 'Dino Scale', { rarity: 'uncommon' }); M('fang', 'Fang'); M('claw', 'Sickle Claw', { rarity: 'uncommon' }); M('feather', 'Feather');
M('horn', 'Horn', { rarity: 'uncommon' }); M('coal', 'Coal'); M('charcoal', 'Charcoal'); M('copper_ore', 'Copper Ore', { rarity: 'uncommon' });
M('tin_ore', 'Tin Ore', { rarity: 'uncommon' }); M('iron_ore', 'Iron Ore', { rarity: 'rare' }); M('gold_ore', 'Gold Ore', { rarity: 'rare' });
M('crystal', 'Crystal', { rarity: 'rare' }); M('amber', 'Amber', { rarity: 'uncommon', desc: 'Ancient resin. Sometimes holds a trapped insect — or DNA.' });
M('obsidian', 'Obsidian', { rarity: 'uncommon' }); M('ancient_brick', 'Ancient Brick'); M('relic_shard', 'Relic Shard', { rarity: 'rare' });
M('cactus_flesh', 'Cactus Flesh'); M('snowball', 'Snowball'); M('thatch_bundle', 'Thatch Bundle'); M('rope', 'Rope'); M('cloth', 'Woven Cloth');
M('pottery', 'Clay Pot'); M('copper_ingot', 'Copper Ingot', { rarity: 'uncommon' }); M('bronze_ingot', 'Bronze Ingot', { rarity: 'rare' });
M('trophy_tyrant', 'Tyrant Tooth', { rarity: 'epic', desc: 'Proof you felled the Ash Tyrant.' });
M('trophy_matriarch', 'Matriarch Frill', { rarity: 'epic' }); M('trophy_serpent', 'Abyss Scale', { rarity: 'epic' });
M('legend_heart', 'Heart of the First Sun', { rarity: 'legendary', desc: 'Warm as a coal that never dies.' });
const F = (id: string, name: string, food: ItemDef['food'], o: Partial<ItemDef> = {}) => I(id, name, 'food', { food, ...o });
F('berries', 'Wild Berries', { hunger: 8, thirst: 3 }); F('coconut', 'Coconut', { hunger: 6, thirst: 14 }); F('pine_nut', 'Pine Nuts', { hunger: 6 });
F('ginkgo_nut', 'Ginkgo Nuts', { hunger: 7 }); F('mushroom', 'Glowcap', { hunger: 4, hp: 2 }); F('raw_meat', 'Raw Meat', { hunger: 8, hp: -3 });
F('cooked_meat', 'Roast Meat', { hunger: 30, hp: 6 }); F('raw_fish', 'Raw Fish', { hunger: 6, hp: -2 }); F('cooked_fish', 'Grilled Fish', { hunger: 22, thirst: 2, hp: 5 });
F('grain', 'Grain', { hunger: 4 }); F('bread', 'Flatbread', { hunger: 26, hp: 4 }); F('tuber', 'Tuber', { hunger: 10 }); F('baked_tuber', 'Baked Tuber', { hunger: 24, hp: 3 });
F('gourd', 'Gourd', { hunger: 10, thirst: 10 }); F('stew', 'Hunter Stew', { hunger: 45, thirst: 10, hp: 15, buff: 'well_fed' }, { rarity: 'uncommon' });
F('healing_herb', 'Healing Herb', { hunger: 1, hp: 12 }); F('poultice', 'Herb Poultice', { hunger: 0, hp: 40 }, { rarity: 'uncommon' });
F('water_skin', 'Water Skin', { hunger: 0, thirst: 40 }); F('egg', 'Bird Egg', { hunger: 10 }); F('cooked_egg', 'Roasted Egg', { hunger: 20, hp: 4 });
F('berry_tart', 'Berry Tart', { hunger: 32, thirst: 6, hp: 8, buff: 'swift' }, { rarity: 'uncommon' });
const S = (id: string, name: string, crop: string) => I(id, name, 'seed', { places: { decor: `crop_${crop}_0` } });
S('seed_grain', 'Grain Seeds', 'grain'); S('seed_berry', 'Berry Cuttings', 'berry'); S('seed_herb', 'Herb Seeds', 'herb');
S('seed_tuber', 'Tuber Eyes', 'tuber'); S('seed_gourd', 'Gourd Seeds', 'gourd'); S('cycad_seed', 'Cycad Seed', 'tuber');
I('sapling', 'Sapling', 'decor', { places: { decor: 'sapling' } });
const T = (id: string, name: string, type: ToolType, tier: number, power: number, dmg: number, o: Partial<ItemDef> = {}) =>
  I(id, name, 'tool', { tool: { type, tier, power }, weapon: { dmg, speed: 1, reach: 1.6 }, durability: 60 + tier * 80, ...o });
T('stone_pick', 'Flint Pick', 'pick', 1, 1.6, 4); T('stone_axe', 'Flint Axe', 'axe', 1, 1.6, 5); T('stone_shovel', 'Bone Shovel', 'shovel', 1, 1.8, 3);
T('stone_hoe', 'Antler Hoe', 'hoe', 1, 1, 2); T('fishing_rod', 'Reed Rod', 'rod', 1, 1, 1); T('stone_hammer', 'Builder Mallet', 'hammer', 1, 1.5, 4);
T('copper_pick', 'Copper Pick', 'pick', 2, 2.4, 6, { rarity: 'uncommon' }); T('copper_axe', 'Copper Axe', 'axe', 2, 2.4, 8, { rarity: 'uncommon' });
T('bronze_pick', 'Bronze Pick', 'pick', 3, 3.2, 8, { rarity: 'rare', tool: { type: 'pick', tier: 3, power: 3.2 } });
const W = (id: string, name: string, w: ItemDef['weapon'], o: Partial<ItemDef> = {}) => I(id, name, 'weapon', { weapon: w, durability: 120, ...o });
W('club', 'Knotted Club', { dmg: 7, speed: 0.9, reach: 1.5, knock: 1.2 });
W('flint_spear', 'Flint Spear', { dmg: 9, speed: 1.0, reach: 2.2 }, { tool: { type: 'spear', tier: 1, power: 1 } });
W('bone_blade', 'Bone Blade', { dmg: 11, speed: 1.3, reach: 1.6 }, { rarity: 'uncommon' });
W('sling', 'Hide Sling', { dmg: 6, speed: 1.0, reach: 9, ranged: true, ammo: 'stone' });
W('short_bow', 'Short Bow', { dmg: 9, speed: 1.1, reach: 12, ranged: true, ammo: 'arrow' }, { rarity: 'uncommon' });
W('fang_dagger', 'Raptor Fang Dagger', { dmg: 10, speed: 1.8, reach: 1.3, special: 'bleed' }, { rarity: 'rare', desc: 'Fast strikes open bleeding wounds.' });
W('horn_maul', 'Trike Horn Maul', { dmg: 20, speed: 0.6, reach: 1.8, knock: 2.5, special: 'stagger' }, { rarity: 'rare', desc: 'Charged blows stagger even large beasts.' });
W('obsidian_glaive', 'Obsidian Glaive', { dmg: 18, speed: 1.1, reach: 2.4, special: 'sweep' }, { rarity: 'epic', desc: 'Sweeping arc hits every foe in front of you.' });
W('tyrant_cleaver', 'Tyrant Jaw Cleaver', { dmg: 28, speed: 0.9, reach: 2.0, special: 'lifesteal' }, { rarity: 'legendary', desc: 'Each hit feeds you. Dropped by the Ash Tyrant.' });
W('storm_atlatl', 'Stormcaller Atlatl', { dmg: 16, speed: 1.0, reach: 14, ranged: true, ammo: 'dart', special: 'chain' }, { rarity: 'epic', desc: 'Darts arc to a second target.' });
W('copper_spear', 'Copper Spear', { dmg: 14, speed: 1.0, reach: 2.3 }, { rarity: 'uncommon', desc: 'Stone Age metal: keeps its edge twice as long.', durability: 240 });
W('bronze_sword', 'Bronze Sword', { dmg: 19, speed: 1.25, reach: 1.7, special: 'bleed' }, { rarity: 'rare', desc: 'Bronze Age blade. Its edge opens wounds.', durability: 320 });
W('bronze_axe', 'Bronze War Axe', { dmg: 22, speed: 0.95, reach: 1.8, knock: 1.6, special: 'stagger' }, { rarity: 'rare', durability: 320 });
I('arrow', 'Flint Arrow', 'ammo'); I('dart', 'Atlatl Dart', 'ammo');
const A = (id: string, name: string, slot: NonNullable<ItemDef['armor']>['slot'], def: number, o: Partial<ItemDef> = {}) => I(id, name, 'armor', { armor: { slot, def }, durability: 150, ...o });
A('hide_cap', 'Hide Cap', 'head', 1); A('hide_tunic', 'Hide Tunic', 'body', 3); A('hide_leggings', 'Hide Wraps', 'legs', 2);
A('bone_helm', 'Bone Helm', 'head', 3, { rarity: 'uncommon' }); A('scale_vest', 'Scale Vest', 'body', 6, { rarity: 'uncommon' });
A('wood_shield', 'Wicker Shield', 'shield', 3);
A('copper_helm', 'Copper Helm', 'head', 5, { rarity: 'uncommon' }); A('copper_scale', 'Copper Scale Shirt', 'body', 9, { rarity: 'uncommon' });
A('bronze_helm', 'Bronze Helm', 'head', 7, { rarity: 'rare' }); A('bronze_cuirass', 'Bronze Cuirass', 'body', 13, { rarity: 'rare' });
A('bronze_shield', 'Bronze Round Shield', 'shield', 10, { rarity: 'rare', armor: { slot: 'shield', def: 10, special: 'parry' } }); A('frill_shield', 'Frill Shield', 'shield', 7, { rarity: 'rare', armor: { slot: 'shield', def: 7, special: 'parry' } });
A('feather_cloak', 'Feather Cloak', 'body', 2, { rarity: 'rare', armor: { slot: 'body', def: 2, special: 'glide' }, desc: 'Glide down from heights without harm.' });
A('amber_charm', 'Amber Charm', 'trinket', 0, { rarity: 'rare', armor: { slot: 'trinket', def: 0, special: 'tame_luck' }, desc: 'Wild beasts warm to you faster.' });
A('night_eye', 'Glowcap Lens', 'trinket', 0, { rarity: 'uncommon', armor: { slot: 'trinket', def: 0, special: 'night_vision' } });
const P = (id: string, name: string, decor: string, o: Partial<ItemDef> = {}) => I(id, name, 'decor', { places: { decor }, ...o });
P('campfire', 'Campfire', 'campfire'); P('torch', 'Torch', 'torch'); P('workbench', 'Workbench', 'workbench'); P('kiln', 'Clay Kiln', 'kiln');
P('tanning_rack', 'Drying Rack', 'tanning_rack'); P('loom', 'Loom', 'loom'); P('chest', 'Storage Chest', 'chest'); P('bed', 'Straw Bed', 'bed');
P('fence', 'Fence', 'fence'); P('hut_kit', 'Hut Frame Kit', 'hut', { stack: 4 }); P('banner', 'Clan Banner', 'banner'); P('ladder', 'Ladder', 'ladder'); P('stairs', 'Stairs', 'stairs');
P('totem_kit', 'Totem Carving', 'totem', { rarity: 'rare' }); P('watchtower_kit', 'Watchtower Frame', 'watchtower', { rarity: 'uncommon' });
I('saddle_raptor', 'Raptor Saddle', 'misc', { rarity: 'uncommon', desc: 'Lets you ride a tamed raptor.' });
I('saddle_heavy', 'Howdah Saddle', 'misc', { rarity: 'rare', desc: 'Ride and haul cargo on large herbivores.' });
I('egg_raptor', 'Raptor Egg', 'egg', { rarity: 'rare' }); I('egg_trike', 'Horned Egg', 'egg', { rarity: 'rare' });
I('egg_stego', 'Plated Egg', 'egg', { rarity: 'rare' }); I('egg_ptero', 'Skyfin Egg', 'egg', { rarity: 'epic' });
I('treasure_map', 'Weathered Map', 'misc', { rarity: 'rare', desc: 'Marks a place where something old sleeps.' });
I('kibble', 'Beast Kibble', 'food', { food: { hunger: 5 }, desc: 'Tamed creatures love it.' });

// ------------------------------------------------------------------ recipes
C(['stick', 2], [['wood', 1]]);
C(['rope', 1], [['fiber', 3]]);
C(['torch', 3], [['stick', 1], ['resin', 1]]); C(['torch', 2], [['stick', 1], ['coal', 1]]); C(['torch', 1], [['stick', 1], ['fiber', 2]]);
C(['campfire', 1], [['stone', 4], ['stick', 3]]);
C(['workbench', 1], [['wood', 6], ['stone', 2]]);
C(['stone_pick', 1], [['stick', 2], ['flint', 2], ['fiber', 2]]);
C(['stone_axe', 1], [['stick', 2], ['flint', 2], ['fiber', 2]]);
C(['club', 1], [['wood', 3], ['fiber', 1]]);
C(['stone_shovel', 1], [['stick', 2], ['bone', 1], ['fiber', 1]], 'workbench');
C(['stone_hoe', 1], [['stick', 2], ['bone', 2], ['rope', 1]], 'workbench');
C(['stone_hammer', 1], [['wood', 2], ['stone', 3], ['rope', 1]], 'workbench');
C(['fishing_rod', 1], [['reed', 3], ['fiber', 4]], 'workbench');
C(['flint_spear', 1], [['stick', 3], ['flint', 3], ['rope', 1]], 'workbench');
C(['sling', 1], [['hide', 1], ['fiber', 4]], 'workbench');
C(['short_bow', 1], [['wood', 3], ['rope', 2], ['resin', 1]], 'workbench', { skill: 'marksman' });
C(['arrow', 8], [['stick', 2], ['flint', 1], ['feather', 1]], 'workbench');
C(['bone_blade', 1], [['bone', 4], ['rope', 1], ['resin', 1]], 'workbench');
C(['fang_dagger', 1], [['fang', 3], ['claw', 1], ['leather', 1]], 'workbench', { skill: 'weaponsmith' });
C(['horn_maul', 1], [['horn', 2], ['wood', 4], ['leather', 2]], 'workbench', { skill: 'weaponsmith' });
C(['obsidian_glaive', 1], [['obsidian', 4], ['wood', 3], ['leather', 2], ['relic_shard', 1]], 'workbench', { skill: 'weaponsmith' });
C(['storm_atlatl', 1], [['crystal', 3], ['feather', 6], ['leather', 2], ['relic_shard', 2]], 'workbench', { skill: 'marksman' });
C(['dart', 6], [['stick', 2], ['obsidian', 1], ['feather', 1]], 'workbench');
C(['chest', 1], [['wood', 8], ['rope', 1]], 'workbench');
C(['bed', 1], [['fiber', 6], ['hide', 1], ['wood', 2]], 'workbench');
C(['fence', 4], [['wood', 2], ['stick', 2], ['rope', 1]], 'workbench');
C(['ladder', 2], [['stick', 5], ['rope', 1]], 'workbench');
C(['stairs', 2], [['planks', 3]], 'workbench');
C(['planks', 4], [['wood', 1]], 'workbench');
C(['log', 1], [['wood', 2]], 'workbench');
C(['thatch', 2], [['fiber', 4], ['reed', 1]]);
C(['brick', 4], [['clay_lump', 2], ['fiber', 1]], 'kiln');
C(['cobble', 1], [['stone', 2]], 'workbench');
C(['kiln', 1], [['clay_lump', 8], ['stone', 6]], 'workbench');
C(['tanning_rack', 1], [['wood', 4], ['rope', 2]], 'workbench');
C(['loom', 1], [['wood', 6], ['rope', 3]], 'workbench');
C(['hut_kit', 1], [['wood', 12], ['hide', 4], ['rope', 3], ['thatch', 4]], 'workbench', { skill: 'architect' });
C(['watchtower_kit', 1], [['wood', 20], ['rope', 6], ['stone', 8]], 'workbench', { skill: 'architect' });
C(['totem_kit', 1], [['wood', 10], ['bone', 6], ['amber', 2], ['petals', 4]], 'workbench');
C(['banner', 1], [['stick', 2], ['cloth', 2], ['petals', 1]], 'loom');
C(['cloth', 1], [['fiber', 5]], 'loom');
C(['leather', 1], [['hide', 2]], 'tanning');
C(['hide_cap', 1], [['leather', 2], ['fiber', 2]], 'tanning');
C(['hide_tunic', 1], [['leather', 4], ['rope', 1]], 'tanning');
C(['hide_leggings', 1], [['leather', 3], ['rope', 1]], 'tanning');
C(['bone_helm', 1], [['bone', 6], ['leather', 1], ['horn', 1]], 'workbench', { skill: 'armorsmith' });
C(['scale_vest', 1], [['scale', 8], ['leather', 3]], 'tanning', { skill: 'armorsmith' });
C(['wood_shield', 1], [['stick', 6], ['fiber', 4], ['hide', 1]], 'workbench');
C(['frill_shield', 1], [['horn', 1], ['scale', 6], ['leather', 2], ['wood', 3]], 'workbench', { skill: 'armorsmith' });
C(['feather_cloak', 1], [['feather', 16], ['cloth', 2], ['resin', 2]], 'loom', { skill: 'artificer' });
C(['amber_charm', 1], [['amber', 3], ['rope', 1], ['bone', 1]], 'workbench', { skill: 'artificer' });
C(['night_eye', 1], [['mushroom', 6], ['crystal', 1], ['resin', 1]], 'workbench', { skill: 'artificer' });
C(['pottery', 2], [['clay_lump', 3]], 'kiln');
C(['water_skin', 1], [['hide', 1], ['fiber', 2]], 'tanning');
C(['copper_ingot', 1], [['copper_ore', 2], ['charcoal', 1]], 'kiln', { era: 2 });
C(['bronze_ingot', 2], [['copper_ingot', 3], ['tin_ore', 1], ['coal', 2]], 'kiln', { era: 3 });
C(['copper_pick', 1], [['copper_ingot', 3], ['stick', 2], ['leather', 1]], 'workbench', { era: 2 });
C(['copper_axe', 1], [['copper_ingot', 3], ['stick', 2], ['leather', 1]], 'workbench', { era: 2 });
C(['bronze_pick', 1], [['bronze_ingot', 3], ['wood', 2], ['leather', 1]], 'workbench', { era: 3 });
C(['charcoal', 2], [['wood', 3]], 'kiln');
C(['copper_spear', 1], [['copper_ingot', 2], ['stick', 3], ['leather', 1]], 'workbench', { era: 2 });
C(['copper_helm', 1], [['copper_ingot', 3], ['leather', 1]], 'workbench', { era: 2 });
C(['copper_scale', 1], [['copper_ingot', 5], ['leather', 3]], 'workbench', { era: 2 });
C(['bronze_sword', 1], [['bronze_ingot', 3], ['leather', 1], ['wood', 1]], 'workbench', { era: 3 });
C(['bronze_axe', 1], [['bronze_ingot', 3], ['wood', 2], ['leather', 1]], 'workbench', { era: 3 });
C(['bronze_helm', 1], [['bronze_ingot', 3], ['leather', 1]], 'workbench', { era: 3 });
C(['bronze_cuirass', 1], [['bronze_ingot', 6], ['leather', 3]], 'workbench', { era: 3 });
C(['bronze_shield', 1], [['bronze_ingot', 4], ['planks', 3], ['leather', 1]], 'workbench', { era: 3 });
C(['cooked_meat', 1], [['raw_meat', 1]], 'campfire'); C(['cooked_fish', 1], [['raw_fish', 1]], 'campfire');
C(['baked_tuber', 1], [['tuber', 1]], 'campfire'); C(['cooked_egg', 1], [['egg', 1]], 'campfire');
C(['bread', 1], [['grain', 3]], 'campfire'); C(['berry_tart', 1], [['grain', 2], ['berries', 4]], 'campfire', { skill: 'food_specialist' });
C(['stew', 1], [['cooked_meat', 1], ['tuber', 1], ['healing_herb', 1], ['pottery', 1]], 'campfire');
C(['poultice', 1], [['healing_herb', 3], ['moss', 1], ['fiber', 1]], 'workbench', { skill: 'herbalist' });
C(['kibble', 4], [['raw_meat', 1], ['berries', 2], ['grain', 1]], 'campfire');
C(['saddle_raptor', 1], [['leather', 6], ['rope', 4], ['bone', 4]], 'tanning', { skill: 'beast_tamer' });
C(['saddle_heavy', 1], [['leather', 10], ['rope', 8], ['wood', 10]], 'tanning', { skill: 'beast_tamer' });

export function item(id: string): ItemDef {
  const d = ITEMS.get(id);
  if (!d) throw new Error('unknown item ' + id);
  return d;
}

/** Merge a content pack (from the Studio or a mod) into the registries. */
export function registerPack(pack: { items?: ItemDef[]; recipes?: RecipeDef[]; decor?: Omit<DecorDef, 'id'>[] }) {
  for (const it of pack.items ?? []) ITEMS.set(it.id, it);
  for (const r of pack.recipes ?? []) { const i = RECIPES.findIndex((x) => x.id === r.id); if (i >= 0) RECIPES[i] = r; else RECIPES.push(r); }
  for (const d of pack.decor ?? []) { if (!decorByName.has(d.name)) D(d.name, d.label, d); }
}
