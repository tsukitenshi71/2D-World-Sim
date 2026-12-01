# Project state

_Last updated: Milestone 1 complete (layered top-down block world). Earlier top-down/pixel/realistic prototypes are archived in `legacy/`._

## Milestone 1 — verified
| Area | Verified by |
|---|---|
| Layered 3/4 top-down world: surface + 3 cave levels, chunked (32×32), 4 sizes up to 1024² | tests/worldgen.test.ts, `scripts/mappreview.ts` |
| Generation: climate biomes, ocean ring, lakes, rivers, mountains, trees/bushes/plants, caverns + tunnels, ore veins by depth, underground water/lava, natural ladders | tests, previews |
| Playable character: movement, running, swimming, collision, stamina, hunger, health, death/respawn, appearance customisation | tests/game.test.ts, playtest |
| Mining/chopping with tool types & tiers, placing blocks/floors, ladders between levels, inventory (36 slots, hotbar), stacking, swapping | tests, playtest |
| Crafting: hand recipes and station recipes (workbench, furnace), 26 recipes, 46 items | tests, playtest |
| Server-authoritative networking: inputs/actions validated, per-client chunk streaming, client prediction + reconciliation | tests/host.test.ts, playtest (prediction within 0.02 tiles) |
| Local multiplayer (multiple tabs = multiple characters), presence, name tags | playtest |
| Persistence: world chunks (incremental), characters per world, checkpoints/rewind/branch, duplicate, export/import, crash restart | tests/store.test.ts, playtest reload |
| Renderer: procedural textures, floor blending, cliffs, 6 tree species × 4 seasons, water/lava with shores, character sprites (4 directions, walk/swing), dynamic light (sun, torches, crystals, lava, player lantern) | screenshots |
| Views: game, mini widget, dashboard (levels, players, perf), phone layout with joystick | playtest |
| Offline single-file demo (same game core in-page) | `scripts/demo-shots.mjs` |

Latest: 23/23 tests, 21/21 playtest checks. Benchmarks: `reports/benchmark.md` (16-player physics step 0.003 ms; 1024² world gen 2.3 s).

## Bestiary — era 1 (Age of Dinosaurs) in the registry

- 23 era 1 species in `content/packs/core/pack.json`, picked by the player in the "Animal Draft" swipe deck: 6 apex hunters
  (T-rex is the era boss), predators, pack hunters, small hunters/scavengers, 7 plant eaters (apatosaurus herds, chasmosaurus…),
  plus fish. Crab is waiting for redrawn art.
- Species schema gained `eras`, `role`, `boss`, `aquatic`, `nocturnal`, `group`, `period`, `lengthM`, `sprite` (image + layout +
  facing + credit/license/source) and `drops`; habitats, prey and drops are cross-checked. The 8 older mammals are tagged eras 3–4.
- Sprites live in `content/packs/core/art/creatures/` with `art/CREDITS.md` (CC BY-SA 3.0). 19 new materials/foods
  (meat, hide, bones, feathers, claws, horns, scutes, rex tooth…) and two furnace recipes.
- Not yet: creatures are registry data only — spawning, AI behaviour and in-game sprite rendering come with Milestone 2.
  The dinosaur art is one side pose each; walk/attack animation frames still need drawing. New items use placeholder icons.

## Known gaps / next
- No creatures, NPCs, combat, farming growth, liquids flow or weather yet (Milestones 2–5).
- Remote/LAN multiplayer and permissions not yet exposed (host binds 127.0.0.1).
- Content Studio UI not built (content packs are edited as JSON for now).
- Renderer measured only on a software GPU here (12–30 fps); confirm on the RTX 3060 and a phone.
