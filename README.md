# AI World Simulator

A local-first, persistent sandbox RPG and civilization simulator in a Stardew-style 3/4 top-down view:
explore a procedurally generated block world, mine, chop, build and craft — on the surface and in cave
levels below — alone or with friends, while the world keeps living on your PC. Intelligent NPCs,
civilizations, combat and bosses arrive milestone by milestone (see [ROADMAP.md](ROADMAP.md)).

**No AI service, language model, account or internet connection is needed to play.** All intelligence is
built-in game AI. (Internet is only needed once, to install, and for remote multiplayer.)

**Current release: Milestone 1** — block world, playable character, mining, building, crafting, inventory,
caves, saving, local multiplayer.

## Start (Windows)
1. Double-click **`Start AI World.bat`** (offers to install Node.js if missing; first start installs and builds, ~1 min).
2. Your browser opens <http://localhost:4170>. Create your character and press **Enter the world**.

The world keeps running when the browser is closed. `Stop AI World.bat` saves and stops it.
`Open Mini Widget.bat` / `Open Dashboard.bat` open the other views. macOS/Linux: `./start.sh` (`--widget`, `--dashboard`, `--stop`).

## Controls
| | Keyboard & mouse | Phone / tablet |
|---|---|---|
| Move / run | WASD or arrows, hold Shift | joystick (push to the edge to run) |
| Use tool / place / attack | left click (hold to keep mining) | ⛏ button or tap the map |
| Ladders, stations | right click or F | ✋ |
| Eat | R (or right-click with food) | 🍎 |
| Inventory & crafting | E | 🎒 |
| Hotbar | 1–0, mouse wheel | tap slot |
| Zoom / world map | Ctrl+wheel, +/−, M | pinch, 🗺 |

**Adventure / Observer** (top bar) switches between playing your character and flying freely over the world.

## How the world works
- Surface: biomes from climate (snowfields, taiga, forest, meadows, swamp, savanna, desert, jungle), lakes, rivers, ocean, mountains.
- Below: **Upper Caverns → Deep Caverns → Magma Depths**. Craft a **ladder** (8 wood) and place it to dig down; ladders also exist naturally near mountains.
- Tools have tiers: copper → iron → gold. Deeper ores need better pickaxes. Smelt ore into bars at a **furnace**; most tools are made at a **workbench**.
- Health, stamina (running, swinging) and hunger (eat fruit, berries, mushrooms, cooked food). If you die you respawn and keep your items.
- Day/night with real light: carry or place torches; crystals, lava and glowcaps glow underground.

## Multiplayer (this release)
Open more browser tabs/windows on the host computer — each is its own character in the same world.
LAN and private remote play with permissions arrive in Milestone 7.

## Worlds, saves and timelines
Autosave every 60 s and on stop; crash restarts resume from the last save. **Worlds** menu: create (seed,
size, cave levels, water, mountains, climate), load, duplicate, rename, export/import (`.aiworld`),
delete. **Timeline** ⏳: checkpoints, rewind, branch into alternate timelines. Characters are saved per world.
All data lives in `data/` (back it up to back up everything).

## For developers
`npm test` · `npm run build && npm run playtest` · `npm run bench` · `npm run build:demo` (single-file offline demo).
See [CLAUDE.md](CLAUDE.md), [ARCHITECTURE.md](ARCHITECTURE.md), [CONTENT_CREATION_GUIDE.md](CONTENT_CREATION_GUIDE.md).
