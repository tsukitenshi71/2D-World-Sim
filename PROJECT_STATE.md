# Project state

_Last updated: Phase 1 complete (v0.1.0)._

## Working and verified
| Area | Status | Verified by |
|---|---|---|
| One-click launcher (Windows .bat + Node launcher, auto install/build, opens browser, app-window widget) | ✅ | manual run (Linux), `launch.mjs --status/--stop` |
| Supervisor: crash restart + recovery event; clean stop | ✅ | kill -9 test |
| Host loop, speeds 0.5–100×, pause, lag handling, headless running | ✅ | tests/host.test.ts |
| Procedural worlds: 4 shapes, 5 sizes (128²–2048²), seeds, climate/rain/rivers/lakes/volcanoes, 16 biomes, 9 resources | ✅ | tests/worldgen.test.ts, previews |
| Heightmap image import | ✅ | test + UI |
| Content packs (zod-validated, overrides, user packs in data/content-packs, palette remap on load) | ✅ | tests |
| God tools: raise/lower/smooth/flatten/paint biome/grow/clear plants, undo/redo, brush size/strength | ✅ | tests + playtest |
| Vegetation regrowth system, calendar/season/year events | ✅ | tests |
| SQLite persistence: dirty-chunk autosave, multiple worlds, duplicate, rename, delete, export/import, thumbnails | ✅ | tests/store.test.ts |
| Timeline: auto yearly checkpoints (pruned), manual checkpoints, rewind, branch (alternate timelines) | ✅ | tests |
| Event history with search/filter; notifications (in-app + browser) with per-category settings | ✅ | playtest |
| Realistic GPU terrain renderer (default): relief lighting, eroded ridges, procedural tree crowns with shadows, animated water, foam, ice/snow, seasons, clouds, sun-driven day/night, dynamic resolution | ✅ | playtest + `scripts/art-shots.mjs` screenshots |
| Optional pixel-art renderer (2 LODs) | ✅ | art shots |
| In-browser demo build (`npm run build:demo`, no host) published for phones | ✅ | demo playtest |
| Views: game, mini widget (+ always-on-top PiP pin), dashboard (perf charts, biomes, resources, history) | ✅ | playtest |
| Mobile layout (phone), no horizontal overflow | ✅ | playtest (Pixel 7) |
| Multi-client sync (all views share one world) | ✅ | host test, playtest 4 clients |

Latest: 26/26 unit+integration tests, 20/20 playtest checks (fps not judged on software GPUs). Benchmarks in `reports/benchmark.md`.

## Not yet / known gaps
- Realistic renderer has only been measured on a software GPU here (2–9 fps); real GPUs are expected to be far faster, and dynamic resolution protects slow phones. Confirm on the RTX 3060 and a real phone.
- Lakes from generation are flood-fill shaped (angular); worldgen should round them.
- Population and civilizations are 0 (Phase 3). AI panels are placeholders (Phase 4).
- Weather is cosmetic (client-side); simulated weather/disasters come in Phase 2.
- Not yet tested on a real Windows machine in this session (built in a Linux container). Batch files use CRLF and only
  built-in Windows tools; first real-Windows run should confirm `winget` path and Edge app-window.
- Undo history is in memory (lost on restart); checkpoints are persistent.
- Dev-mode Vite (`npm run dev:client`) proxies to port 4170.
- Main JS bundle ~370 KB (+ pixi chunk); fine locally.
