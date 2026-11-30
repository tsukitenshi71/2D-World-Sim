# Architecture

```
 Browser views (any device)                     Host process (Node ≥ 22, Windows/macOS/Linux)
 ┌──────────────────────────┐   WebSocket /ws   ┌───────────────────────────────────────────────┐
 │ Game  /       (PixiJS)   │◄─ JSON state ─────│ NetHub      validate (zod) · roles · rate-limit │
 │ Widget /widget (2D map)  │◄─ binary chunks ──│ WorldHost   fixed-step loop · systems · undo    │
 │ Dashboard /dashboard     │── commands ──────►│             autosave · checkpoints · events     │
 └──────────────────────────┘   REST /api/*     │ WorldStore  node:sqlite (WAL)                   │
          ▲ static files ───────────────────────│ HTTP        REST + serves client/dist           │
                                                │ Gen worker  worker_thread for world generation  │
 launcher/launch.mjs → supervisor.mjs ─restarts─►└───────────────────────────────────────────────┘
```

## Principles
- **Server-authoritative.** Only the host mutates the world. Clients send intents (edit, speed, pause, inspect);
  the host validates, applies, and broadcasts results. This is the base for multiplayer (Phase 6).
- **Headless and persistent.** The loop runs whether or not a browser is open. Closing tabs never stops time.
- **Deterministic core.** `shared/` has no wall-clock or `Math.random`; generation and systems derive randomness from
  `(seed, tick)`. Same seed ⇒ same world; same state + ticks ⇒ same result (tested). Needed for experiments (Phase 7).
- **Data-driven content.** Biomes/resources (and later species, buildings, tech…) are validated JSON content packs.
- **Lean dependencies.** Runtime deps: `ws`, `zod`. Persistence is built into Node. Nothing compiles natively.

## Simulation time
- `BASE_TICKS_PER_SECOND = 10` × speed (0.5×–100×). 240 ticks = 1 day (24 s at 1×); `daysPerSeason` per world (default 10 ⇒ 16 min/year at 1×).
- Loop every 50 ms with a 30 ms tick budget; excess debt is dropped and reported as `lagging` (time slows, never freezes the UI).
- Systems (`shared/sim/systems.ts`) run every `interval` ticks: `calendar` (season/year events), `vegetation`
  (random-tile regrowth toward each biome's natural density — ecosystem recovery after edits). Phase 2+ adds more systems here.
- Slow work (LLM inference, Phase 4) will run asynchronously and feed back *validated actions*; the loop never waits on it.

## Wildlife (`shared/sim/animals.ts`, `client/src/render/creatures.ts`, `creatureLayer.ts`)
- Struct-of-arrays animal storage, 8-tile spatial hash, staggered decisions every 8 ticks per animal with
  committed journeys that danger or prey can interrupt. Priorities: flee hunting predators → hunt (hungry
  carnivores/omnivores) → graze (consumes tile vegetation) → breed (mate nearby, crowding limit, cooldown) → rest at
  night / herd / wander toward habitat and comfortable temperature. Starvation, old age and predation remove animals;
  near-extinct species occasionally receive migrants. Species come from content packs (`species`).
- Persisted as a binary blob per world/snapshot (`world_entities`, `snapshot_entities`). Streamed to clients as
  `BIN_ENTITIES` frames (12 bytes per animal, 5 Hz); clients keep only the newest frame and interpolate positions.
- Art: each species is a layered vector illustration (`CREATURE_ART`) rendered once per species into a mip-mapped
  sprite sheet (walk cycle, graze, rest) and drawn depth-sorted with a light tint that matches the terrain sun.

## World model (`shared/world.ts`)
Tile grid, one `Uint8Array` per layer: `height` (sea level = 100), `biome`, `temperature` (sea-level base; effective
temperature subtracts an elevation lapse), `rainfall`, `fertility`, `resource` (underground, 0 = none), `vegetation`, `flags`.
Chunks are 32×32 tiles: the unit of persistence (dirty-chunk autosave), network sync and render caching.

## World generation (`shared/worldgen.ts`)
Simplex fBm + ridged mountain chains shaped by `continents | pangaea | archipelago | islands` → sea level from the
requested water ratio (or an imported heightmap) → volcano hotspots → rivers (steepest descent from wet highlands, lakes
in basins, widening downstream) → distance-to-water BFS → temperature (latitude, noise, lapse) and rainfall (noise,
moisture near water, dry subtropical belts) → rule-based biome classification from content packs → beaches/coasts →
fertility, vegetation, resource veins. Runs in a worker thread. 512² ≈ 0.5 s, 2048² ≈ 6.5 s (see reports/benchmark.md).

## Rendering (`client/src/render`)
Two interchangeable art styles (Settings → Art style), both fed by the same tile mirror:
- **Realistic (default, `realistic.ts`)** — a GPU fragment shader on one mesh. The world is uploaded as four
  linearly filtered data textures (height/water/fresh/temperature, albedo/vegetation, canopy/rock/sand/wet,
  conifer/tropical/lava/open-woodland). Per pixel the shader domain-warps sampling for organic biome borders,
  lights the relief (macro gradient + eroded ridge detail, rock on steep slopes), draws individual tree crowns
  procedurally (Voronoi cells with dome shading, leaf texture, sun-offset shadows, seasonal colour, bare winter
  twigs, snow), renders water with depth absorption, animated wave normals, sun glints and breaking shore foam,
  ice/snow from temperature + season, glowing lava, drifting clouds with ground shadows, a moving sun for
  day/night, and fades fine detail by pixel footprint so zooming never aliases. Biome materials come from each
  biome's `style`/`tags` and the optional `albedo` colour in content packs. Dynamic resolution keeps frame rate up
  on slow GPUs; phones render at ≤1.25× and skip the most expensive detail.
- **Pixel art (`tileArt.ts`)** — CPU-painted chunk textures at two LODs (2 and 8 px/tile) with procedural sprites.
- Cosmetic screen layers in both: weather particles, brush cursor. Minimap/thumbnails use biome `albedo` colours.

## Network protocol (`shared/protocol.ts`)
JSON text frames for state (`hello`, `world`, `sim`, `event(s)`, `presence`, `tileInfo`, `undoState`, `notice`) and
binary frames `[u8 kind][u32 len][JSON header][deflate-raw payload]` for tiles: `BIN_WORLD` (full mirror of client
layers on join, 512² ≈ 345 KB) and `BIN_CHUNKS` (changed chunks every 250 ms). Clients keep a tile mirror for rendering.

## Persistence (`server/store.ts`)
Tables: `worlds` (meta, palette, sim state, thumbnail), `chunks` (deflated packed chunks), `snapshots` +
`snapshot_chunks` (timeline checkpoints), `events` (history, indexed), `settings` (active world, clean-shutdown flag,
schema version). Rewind = copy snapshot chunks back and drop later events; branch = new world from snapshot
(alternate timeline); export/import = gzipped JSON `.aiworld` with format version. Content palettes are remapped on load.

## Reliability
Supervisor restarts the host after crashes (gives up after 5 in 2 min); exit code 3 = fatal config (e.g. port in use).
`host_running` flag detects unclean shutdowns → "recovered" event. Logs: `data/logs/host.log`, `supervisor.log`.

## Security model
Binds to 127.0.0.1 by default. Loopback clients are `god`; anything else is `spectator` and admin REST endpoints are
loopback-only until Phase 6 adds authenticated roles. All inputs are schema-validated, sizes/rates are capped.
Planned AI integration: models receive compact summaries and may only return structured actions validated by the engine;
no file, shell or unrestricted network access; Local Only mode blocks paid providers.

## Intelligence layers (plan)
1. Deterministic world rules (systems) — Phase 1–2.  2. Behaviour AI for agents (utility/FSM) — Phase 2–3.
3. Strategic AI for settlements/economy/military (rule-based planners) — Phase 3.  4. Optional local LLM reasoning
(diplomacy, leadership, culture, rare events) via a queued scheduler with caching and fallbacks — Phase 4.

## OpenGame evaluation (github.com/nexu-io/opengame)
OpenGame is an agent-driven mini-game studio (templates, publishing, MCP tools). Its runtime and templates target short
arcade/3D games and would add heavy dependencies without helping a persistent simulation, so it is **not a dependency**.
Adopted ideas: the automation hook pattern (`window.__aiworld` with `getState` / `runSelfTests`, like `__omGame`), the
"verification gates" discipline (self-tests + headless playtest + screenshot review per change), and P0/P1/P2 triage.
Its game-feel and 2D-animation reference notes are worth revisiting when creatures/villagers get animated (Phase 2–3).
