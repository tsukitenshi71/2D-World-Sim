# Architecture

```
src/sim/        deterministic shared simulation (browser + Node)
  rng.ts          Rng (mulberry32), hash, gradient/value noise
  content.ts      blocks, decor (plants/structures/stations/crops), items, recipes, registerPack
  world.ts        World: W×D columns × H levels, column-major Uint8 voxels, top-height cache, decor Map(cell→id|data), (de)serialize
  worldgen.ts     island continent + terraces, climate biomes, rivers (downhill tracing → waterfalls), lakes + banks, volcano + lava,
                  caves/ores, ruins, dungeon gates, clustered flora, spawn & civ sites
  game.ts         Game: calendar, players (physics, step-up, swim, ladders, glide), intents (validated), mining/harvest, placement,
                  crafting at stations, survival needs, combat, projectiles, taming/mounts, weather, world growth
  creatures.ts    species-driven AI: utility selector + FSM, LOD (full / 1/4 / 1/20 rate by distance), breeding/genes, bosses
  progression.ts  skills → classes → specialization nodes, hybrids, hidden paths, diminishing returns
  realm.ts        civilizations, villagers (persistent, embodied near players), planner, research, diplomacy/intel, quests from needs,
                  dialogue templates from state, Great War (battles + physical raids), legacy, history
  tech.ts         eras + tech tree;  species.ts  creature data;  save.ts  versioned save/load with id remapping
src/client/     browser
  render/renderer.ts  isometric painter's renderer into a low-res buffer (integer zoom), face culling, edge blending, foam, water/lava,
                      waterfalls, AO, sway, light map (multiply) + glow, sunset grade, weather, cut-away underground, ray picking
  render/entities.ts  8-direction sprite selection (5 rendered + mirrored), SpriteKiln animation timing, tags/bars
  render/fx.ts, audio.ts  particles/floating text/shake; WebAudio synthesis (sfx, ambience, adaptive pentatonic music)
  session.ts      LocalSession (sim in the tab, IndexedDB saves, world reset on defeat) / RemoteSession (snapshots + prediction)
  ui/hud.ts       DOM HUD + windows (inventory/crafting, skills, civilization, creatures, chronicle/legacy, settings, map, dialogue)
  main.ts         boot, title screen, input (keyboard/mouse/touch), modes, frame loop
  widget.ts, dashboard.ts, studio.ts, packs.ts
src/server/main.ts  host: 30 Hz sim, 10 Hz per-client snapshots (nearby creatures, dirty columns), invite codes, tokens,
                    rate limits, admin API (localhost only), absence policy (live/slow/pause), autosave every 60 s
art/            Pillow generators (terrain, flora, props, icons) + SpriteKiln specs (art/sk) + exporter
tools/          playtest, mptest, snap, simrun, mappreview, dump-content
```

## Rendering order
Rows `r = x + y` back to front; in a row: blocks (only those with an exposed face), then decor and sprites of the row.
Block sprite 32×32 anchored at (16,16) = top-face centre bottom vertex line; `screen = ((x−y)·16, (x+y)·8 − z·16)`.

## Networking
Client → host: `hello` (name, invite, token, viewer) then `intent` messages. Host → client: binary world on join +
`welcome` state JSON, then `snap` every 100 ms (players, nearby creatures, drops, projectiles, changed columns, realm
summary, fx, events). Own movement is predicted and blended toward the authoritative position.

## Simulation levels of detail
Creatures: full update < 48 tiles from a player, quarter rate < 96, 1/20 beyond. Villagers are embodied only near a
player and at work hours; otherwise the clan economy is simulated hourly in aggregate (same rules, same identities).
