# Content creation guide

Content is data, not code. Today (Phase 1) packs can define **biomes** and **underground resources**. Species, plants,
buildings, technologies, diseases, events and more are added as new sections of the same pack format in later phases,
and the visual Content Studio (Phase 5) will edit these files for you.

## Where packs live
- Built-in: `content/packs/core/pack.json` (do not edit — it is replaced on updates).
- Yours: `data/content-packs/<your-pack>/pack.json`. Loaded after the built-in packs, alphabetically.
  Restart the host (Stop + Start) to load changes. Invalid packs are skipped and the reason is written to `data/logs/host.log`.

## Pack format
```json
{
  "schemaVersion": 1,
  "id": "my_pack",
  "name": "My Pack",
  "version": "1.0.0",
  "description": "What it adds",
  "biomes": [ ... ],
  "resources": [ ... ]
}
```
Ids are lowercase `snake_case` (2–48 chars). An entry with the **same id as an existing one replaces it** — that is how
you recolour or retune built-in content.

### Biome
| Field | Meaning |
|---|---|
| `id`, `name`, `description` | identity |
| `kind` | `land` or `water` |
| `color`, `colorAlt` | `#rrggbb` base and dither colours |
| `style` | pixel-art painter: `grass forest jungle conifer sand dunes rock snow ice water deep_water swamp lava savanna tundra beach` |
| `tags` | free tags used by resources and (later) species habitats, e.g. `forest`, `wet`, `cold` |
| `fertility`, `maxVegetation` | 0–1 |
| `movementCost` | 0.1–20 (used by pathfinding from Phase 2) |
| `rules` | climate ranges 0–1 for automatic placement: `height` (0 = coast, 1 = highest peak), `temperature`, `rainfall` |
| `priority` | higher rules are checked first; the first match wins |
| `placement` | `classified` (placed by rules) or `special` (only by generator passes or the paint tool) |

Example — a cold, wet bog that wins over taiga in very wet cold lowlands:
```json
{ "id": "peat_bog", "name": "Peat Bog", "kind": "land", "color": "#6b6a3f", "colorAlt": "#5c5b35",
  "style": "swamp", "tags": ["cold", "wet"], "fertility": 0.3, "maxVegetation": 0.5, "movementCost": 2.5,
  "rules": { "height": [0, 0.15], "temperature": [0.17, 0.4], "rainfall": [0.75, 1] }, "priority": 78 }
```

### Resource
| Field | Meaning |
|---|---|
| `abundance` | 0–1 share of eligible tiles that get this resource |
| `veinScale` | 2–200, larger = bigger, rarer veins |
| `biomeTags` | only under biomes with one of these tags (empty = any land) |
| `minHeight` | minimum land height 0–1 |
| `underground` | false for surface deposits (e.g. salt flats) |

## Saved worlds and changing packs
Worlds store the list of biome/resource ids they were built with. If you remove a biome, its tiles fall back to the
generator's `fallbackLand` (or ocean when submerged); removed resources disappear. Adding content never breaks saves.
New biomes appear in newly generated worlds and in the paint palette immediately.

## Validation
Packs are checked against `shared/content/schemas.ts`; the error message names the exact field (e.g.
`biomes.3.color: Invalid string`). `npm test` includes pack validation tests you can copy for your own pack.
