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
| Kingdom & rival tribes | K or 👑 | 👑 |
| Skills | L or ✦ | ✦ |

**Adventure / Observer** (top bar) switches between playing your character and flying freely over the world.

## How the world works
- **The cycle.** One in-game day lasts 15 real minutes; a year is 364 days. You and four AI rival tribes are born into the world
  together. The rivals grow on their own. **After 7 years all four attack the players' alliance.** Wipe every rival out and the
  world rises into the next era; if the alliance falls, the world is destroyed and starts again. Either way the world closes for
  an era-change maintenance window (3 days by default, `eraMaintenanceHours` in `config.json`).
- **Eras follow Earth's history:** 1 Age of Dinosaurs on Pangaea → 2 Continents Divide → 3 Ice Age → 4 First Farmers → …
  Each era has its own map shape, plants and animals. Winning carries your character, skills and belongings into the next era.
- **The alliance.** Bring wood, stone, food and creature parts to the **Alliance Hearth** near the world spawn (open the
  inventory there) and order huts, gathering grounds, workshops, war camps, palisades, watchtowers, warriors and research
  from the Kingdom screen (K).
- **Creatures.** Herds of plant eaters, pack hunters, apex predators, giant bugs in caves, fish and crocodiles in the water,
  and six regional bosses. Some sleep at night, some only come out at night. Hunting gives meat, hide, bone, claws, horns and
  trophies for stone-age weapons and armour.
- **Skills.** Gathering, hunting, crafting, building and survival level up as you play; spend points on perks (L).
- Below ground: **Upper Caverns → Deep Caverns → Magma Depths**. Place a **ladder** to dig down. Metal tools only appear in later eras.
- Health, stamina and hunger; day/night with real light (torches, crystals, lava, glowcaps).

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
