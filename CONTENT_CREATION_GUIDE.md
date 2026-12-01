# Content creation guide

Everything the game knows about the world comes from **content packs** (JSON). Built-in: `content/packs/core/pack.json`.
Yours: `data/content-packs/<name>/pack.json` (loaded after core; same `id` overrides). Restart the host to load changes;
invalid packs are skipped with the reason in `data/logs/host.log`. A visual Content Studio arrives in Milestone 6.

```json
{ "schemaVersion": 2, "id": "my_pack", "name": "My Pack", "version": "1.0.0",
  "floors": [], "blocks": [], "liquids": [], "items": [], "recipes": [], "biomes": [], "species": [] }
```

## Blocks (things standing on a tile)
`style` picks the painter: `rock ore crystal boulder tree bush cactus plant flower mushroom wall fence torch workbench furnace chest stairs_down stairs_up bedrock glass`.
Key fields: `color`, `colorAlt`, `accent` (ore gems, berries, flowers), `variant` (tree species: oak, birch, pine, palm, jungle, acacia),
`solid`, `height`, `durability` (hit points), `tool` (`pickaxe`/`axe`/`hammer`/`hoe`/`any`), `minTier`, `unbreakable`,
`light` + `lightColor`, `station` (crafting capability), `drops` (`[{ "item", "count": [min,max], "chance" }]`).

```json
{ "id": "amethyst_ore", "name": "Amethyst Vein", "style": "ore", "color": "#57556a", "colorAlt": "#424052",
  "accent": "#b36bff", "durability": 130, "minTier": 2, "light": 0.2, "lightColor": "#c08aff",
  "drops": [{ "item": "amethyst", "count": [1, 2] }] }
```

## Floors
`style`: `grass dirt sand snow ice mud jungle_grass stone cave ash planks tiles path farmland gravel`; `speed` (walk multiplier),
`natural` (generated vs built; built floors can be lifted with a hammer).

## Items
`category`, `maxStack`, `rarity`, `value`, `places` (block id) or `placesFloor`, `tool` (`type`, `tier`, `power`, `speed` swings/s,
`reach` tiles), `food` (`hunger`, `health`), `icon` (pickaxe, axe, hammer, hoe, bar, ore, stone, lump, shard, log, fiber, seed,
fruit, berries, mushroom, meal, flower, ladder, torch) and `color`. Block items get an icon drawn from the block.

## Recipes
`{ "id", "output": { "item", "count" }, "inputs": [{ "item", "count" }], "station": "workbench" }` — omit `station` for hand crafting.

## Surface biomes
`floor`, `temperature` and `moisture` ranges (0..1), `priority` (higher wins), `features` (`[{ "block", "chance" }]` per tile).

## World generation (`worldgen`)
Water/lava liquids, shore/riverbed/mountain floors, mountain rock, bedrock, ladder blocks, defaults for water level, mountains,
rivers, and `caves`: an ordered list of cave levels with `floor`, `rock`, `openness`, `ores` (`block`, `frequency`, `size`),
`liquid`, `features`, `ambient` light.

## Species
Creature definitions (used from Milestone 2): `art`, `size`, `diet`, `prey`, `habitats` (biome ids), `speed`, life cycle,
`herd`, `temperature`, `density`, `maxPopulation`, `senseRange`.

## Saved worlds and changing packs
Worlds keep the id lists they were made with; removed blocks become empty, removed floors fall back. Adding content never breaks saves.
