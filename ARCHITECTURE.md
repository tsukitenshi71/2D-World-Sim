# Architecture

```
 Browser (desktop / phone)                         Host process (Node ≥ 22, runs headless)
 ┌──────────────────────────────┐  WebSocket /ws  ┌──────────────────────────────────────────────┐
 │ React UI (HUD, inventory,    │── input/act ───►│ NetHub   zod validation · rate limits · roles │
 │ crafting, creator, menus)    │── view(chunks)─►│ WorldHost 30 Hz physics + world clock         │
 │ GameView (PixiJS 3/4 render, │◄─ players 20Hz ─│   Game (shared rules: players, mining,        │
 │ lighting, prediction, input) │◄─ me / events ──│   building, crafting, ladders, needs)         │
 │ local chunk mirror           │◄─ BIN_CHUNKS ───│   chunk streaming per client interest         │
 └──────────────────────────────┘  REST /api/*    │ WorldStore node:sqlite: chunks, characters,   │
          widget / dashboard views                │   snapshots, events · autosave · checkpoints  │
 launcher (.bat) → supervisor (crash restart) ───►└──────────────────────────────────────────────┘
```

## Layers
- `shared/` — deterministic, headless game core used by the host **and** the offline demo:
  `game/world.ts` (TileWorld), `game/gen.ts` (generation), `game/player.ts` (physics, inventory), `game/game.ts` (rules),
  `game/map.ts` (overview colours), `content/` (schemas + registry), `protocol.ts`, `sim/clock.ts`, `rng.ts`, `noise.ts`.
- `server/` — host loop, networking, persistence, REST, generation worker.
- `client/` — React UI + PixiJS renderer (`render/GameView.ts`, procedural art in `render/art.ts`).
- `legacy/` — archived earlier prototypes (top-down terrain shader, animal ecosystem) for porting.

## World model
Layered top-down grid: level 0 = surface, 1..N = cave levels. Per tile and level: `floor` (u16), `block` (u16: anything
standing on the tile — rock, ore, tree, wall, furniture, stairs), `liquid` amount + type (u8, u8). Chunks of 32×32 tiles
per level (6144 bytes packed) are the unit of saving (dirty-chunk autosave), streaming and render caching. Global chunk id
= level × chunksPerLevel + cy × chunksX + cx. Worlds store an id palette for floors/blocks/liquids and remap on load.

## Generation (`shared/game/gen.ts`)
Elevation fBm + ridged mountains + ocean ring → water quantile → rivers walking downhill → distance-to-water → climate
(latitude temperature, noise moisture) → biome by priority rules from content packs → floors, mountain rock → features
(trees, bushes, plants) with spacing. Cave levels: cavern noise + spaghetti tunnels, ore veins (random walks) by level,
water/lava pockets, cave features, bedrock border, natural ladders linking levels (biased toward mountain foothills).
256² × 4 levels ≈ 0.3 s; 1024² ≈ 2.3 s (worker thread on the host).

## Gameplay & authority (`shared/game/game.ts`)
Fixed 30 Hz physics: axis-separated AABB vs solid blocks, floor speed, swimming, running (stamina). Actions are validated
for reach, cooldown (tool speed), tool type/tier, durability (multi-swing mining), inventory space, body overlap,
stations within 4 tiles for recipes, ladder rules. Needs: hunger drain, starvation, lava damage, regeneration, death →
respawn (items kept). Characters persist per world by a browser key.

## Networking
JSON frames: `world`, `you`, `me` (private state on change), `players` (20 Hz views), `damage` (mining cracks), `events`,
`sim`, `result` (rejections), `presence`. Binary `BIN_CHUNKS` (deflate). Clients send `view` with the chunk ids they need;
the host sends missing ones and re-sends chunks that change. Client prediction runs the same `moveBody` and reconciles
against the server position for the acknowledged input sequence.

## Rendering (`client/src/render`)
- Ground per chunk (cached texture): floor variants, transition fringes from higher-priority neighbours, liquids with shores, flat stairs.
- Object layer (depth-sorted by tile base): cliff blocks (lit top face + front face only where exposed), trees (season variants),
  bushes, plants, furniture, characters (4 directions × walk/swing frames) and held items.
- Light: per-tile light map (sun/day colour on the surface, cave ambient below, coloured emitters, player lantern / held torch)
  uploaded as a 1-px-per-tile texture, multiplied over the world; additive halos for emitters.
- Far zoom shows the host's per-level map image (`/api/map?z=`).
- All art is procedural from content colours/styles; sprite sheets can replace it later (Content Studio).

## Persistence (`server/store.ts`, schema v3)
`worlds`, `chunks` (cx = chunk id), `snapshots` + `snapshot_chunks`, `world_players`, `events`, `settings` (active world,
biome maps, clean-shutdown flag). Exports are gzipped JSON `.aiworld` (format v2) including characters and history.

## AI plan (no runtime language models)
A shared, data-driven AI framework arrives in Milestone 2: sensors → blackboard/memory → utility selection of goals →
behaviour trees / GOAP plans → actions executed through the same validated `Game` actions players use. Decision traces
are recorded for the inspector. Civilizations add strategic utility AI and influence maps on top; simulation LOD keeps
distant regions abstract while preserving identities.

## Security
Host binds 127.0.0.1 by default; local connections are admins, others players. All messages are schema-validated and
rate-limited; clients can never write inventories, health, blocks or simulation state directly.
