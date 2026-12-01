# Project state

_Last updated: Milestone 2a (era loop, dinosaurs, kingdom and war). Earlier prototypes are archived in `legacy/`._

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

## Milestone 2a: the era loop, living dinosaur world, kingdom and war (verified)
| Area | Verified by |
|---|---|
| Calendar: 1 day = 15 real minutes, 4 × 91-day seasons (364-day year), so a 7-year cycle is ~26.5 real days | tests/protocol.test.ts |
| Era 1 map is Pangaea (C-shaped supercontinent around the Tethys Sea in a world ocean); era 2 splits it (Atlantic rift); era 3+ modern-style continents | tests/worldgen.test.ts (one landmass ≥ 85 % of land, open Tethys) |
| Era-1 flora: tree ferns, cycads, araucaria, ginkgo, horsetails, ferns; fern-moss ground; no grass/flowers/oaks before they evolved | tests/worldgen.test.ts, screenshots |
| 55 era-1 creatures (47 picked in the swipe decks, plus legacy fish species) + 6 regional bosses (River King, Pack Alpha, Centipede Queen, Herd Matriarch, Bank Shadow, White Tyrant) and the T-rex | tests/species.test.ts |
| Creature AI (`shared/game/creatures.ts`): spawning by era/biome/level/water/time of day; utility state machine per role and temper (graze, herd, flee, hunt players/prey, pack alerts, sleep, nocturnal, aquatic, flying); juveniles and alphas; bosses at lairs far from spawn, respawn after 120 days; LOD freeze/despawn | tests/creatures.test.ts |
| Combat both ways: weapons (damage/speed/reach), armour (defense), loot to inventory, hunting XP; safe zone around the Alliance Hearth | tests/creatures.test.ts |
| Stone-age gear: 11 weapons, 6 armours, stone/mandible tools from dinosaur and bug parts; metal recipes locked until era 4; stone starter kit | tests/game.test.ts |
| Skill tree: 5 branches (gathering, hunting, crafting, building, survival), XP → levels → points → 18 perks | tests/creatures.test.ts, Skills screen |
| Realm (`shared/sim/realm.ts`, `director.ts`): players' alliance with stockpile + 8 project types; 4 AI rival tribes with personalities and a utility AI; 7-year war with daily battles and rival war beasts; all rivals wiped out → next era, alliance falls → reset to era 1; era-change maintenance (default 72 h) | tests/realm.test.ts, tests/host.test.ts (full era change on a live host) |
| UI: war countdown pill, Kingdom screen (alliance, orders, rival tribes, chronicle), Skills screen, armour + hearth giving in the inventory, maintenance overlay; creature sprites with bob/breathe/lunge/hit flash, health bars, boss nameplates | playtest + screenshots |

Latest: 38/38 tests, 21/21 playtest checks. Creature AI: 261 creatures around 8 players on a 512² world cost 0.107 ms per 30 Hz step.

Balance reference (no players): at year 7 each rival has ~350 people, ~155 warriors, tech ~10 (attack ~240 each, ~1000 total);
an alliance with no player effort has 12 people and loses on the first war day.

### Art sources
- Creatures: Cataclysm: DDA community tilesets (MShockXotto+, UltimateCataclysm; CC BY-SA 3.0) and Stendhal (CC BY / CC BY-SA),
  credited in `content/packs/core/art/CREDITS.md` and on every species. Bosses reuse those sprites scaled and tinted.
- Era-1 plants are painted in code (`client/src/render/prehistoric.ts`) at native pixel scale with outlines; no open-licensed
  prehistoric flora of matching quality was reachable.
- The player character is still the old procedural sprite: character redesign was deferred by the player until after animals.

## Known gaps / next
- Character art redesign (LPC layered sprites were evaluated; player wants the redesign after animals).
- Creature sprites are single poses (procedural motion only); walk/attack frames, eggs/nests, babies following parents not done.
- Famous dinosaurs without open art yet: triceratops, stegosaurus, ankylosaurus, pterosaurs, sea reptiles (must be drawn).
- Rival tribes are abstract (no visible camps/NPC villagers yet); the war on the map is fought by rival war beasts.
- Farming growth, taming/mounts, liquids flow, weather and seasons' effects on wildlife still to do.
- New items use placeholder icons.
- Remote/LAN multiplayer and permissions not yet exposed (host binds 127.0.0.1).
- Content Studio UI not built (content packs are edited as JSON for now).
- Renderer measured only on a software GPU here (12–30 fps); confirm on the RTX 3060 and a phone.
