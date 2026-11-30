# AI World Simulator

A local-first, persistent world sandbox: procedurally generated planets that keep living on your own PC,
which you watch and reshape like a god. Civilizations, ecosystems and local-AI rulers are being added in phases
(see [ROADMAP.md](ROADMAP.md)). **Current release: Phase 1 — the living world foundation.**

No cloud account, subscription or paid API is needed. Everything runs on your computer.

## Start (Windows)

1. Double-click **`Start AI World.bat`**.
   - If Node.js is missing it offers to install it (via `winget`) or opens nodejs.org. Then double-click again.
   - The first start installs components and builds the interface (about a minute, needs internet once).
2. Your browser opens the world at <http://localhost:4170>.

The world **keeps running after you close the browser**. Other shortcuts:

| File | What it does |
|---|---|
| `Start AI World.bat` | Starts the host if needed and opens the game |
| `Open Mini Widget.bat` | Opens the compact widget in its own small window (Edge/Chrome app window) |
| `Open Dashboard.bat` | Opens statistics, performance and history |
| `Stop AI World.bat` | Saves and stops the host (time freezes until you start it again) |

macOS/Linux: `./start.sh` (same flags: `--widget`, `--dashboard`, `--stop`, `--status`).

## Three views of the same world

- **Game** (`/`) — pan/zoom, god tools, inspector, history feed, minimap, worlds & timelines.
- **Mini widget** (`/widget`) — live preview, year, population, civilizations, speed, pause, recent events.
  Click 📌 to pin it **always on top** (Chrome/Edge "Document Picture-in-Picture").
- **Dashboard** (`/dashboard`) — host health, tick time / memory charts, biomes, resources, searchable history.

All three are live views of one authoritative world on the host; open as many as you like.

## Controls

| Action | Mouse / keyboard | Touch |
|---|---|---|
| Pan | drag with 🔍 Inspect, or right/middle-drag with any tool, WASD/arrows | drag (Inspect), two-finger drag |
| Zoom | mouse wheel, `+`/`-`, `F` = whole world | pinch |
| Tools | `1`–`8`: inspect, raise, lower, smooth, flatten, paint biome, grow plants, clear plants | toolbar |
| Brush size | `[` `]` | slider |
| Undo / redo | Ctrl+Z / Ctrl+Y | buttons |
| Pause | Space | ⏸ |

Click a tile with Inspect to see biome, elevation, temperature, rainfall, fertility, vegetation and what lies underground.

## Worlds, saves and timelines

- Autosave every 60 s (only changed chunks), plus a save on stop. After a crash the supervisor restarts the host and the
  world resumes from the last autosave.
- **Worlds** menu (click the world name): create (seed, size up to 2048², shape, water, climate, rivers), load,
  duplicate, rename, export (`.aiworld`), delete, import saves, or **generate a world from any heightmap image**.
- **Timeline** (⏳): automatic checkpoint every world year plus manual ones. *Rewind* returns this world to a checkpoint;
  *Branch* creates an alternate timeline as a separate world.

Everything lives in the `data/` folder next to the app (`worlds.sqlite`, `config.json`, `logs/`, `backups/`,
`content-packs/`). Back up that folder to back up your worlds. `config.json` is backed up automatically before the host ever rewrites it.

## Privacy & network

The host listens on `127.0.0.1` only (this computer). LAN / private remote play arrives in Phase 6 with authentication;
local AI model APIs and admin actions are never exposed. AI features will run in **Local Only** mode by default.

## For developers

`npm test` (unit + integration), `npm run playtest` (headless browser playtest with screenshots; needs Playwright),
`npm run bench`, `npm run typecheck`. See [CLAUDE.md](CLAUDE.md), [ARCHITECTURE.md](ARCHITECTURE.md),
[CONTENT_CREATION_GUIDE.md](CONTENT_CREATION_GUIDE.md).
