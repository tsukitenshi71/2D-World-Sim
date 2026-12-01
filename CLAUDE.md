# CLAUDE.md — working on AI World Simulator

Read PROJECT_STATE.md first (what exists and is verified), then ARCHITECTURE.md for the relevant part.
Claude builds the game; the game itself must never need Claude or any language model at runtime.

## Commands
- `npm test` — node:test suites (`tests/`): worldgen, game rules, store, protocol, live host+WebSocket. Must stay green.
- `npm run typecheck`, `npm run build` (Vite → `client/dist`), `npm run build:demo` (single-file offline demo → `reports/demo/index.html`).
- `npm run playtest` — headless Chromium against a throwaway host (needs Playwright); screenshots `reports/screenshots/pt-*.png`, report `reports/playtest-report.json`. Look at the screenshots.
- `node scripts/demo-shots.mjs [--phone]` — walkthrough of the demo build with screenshots (`adv-*`).
- `node scripts/mappreview.ts <seed> <size>` — PNG per level; `npm run bench` — `reports/benchmark.md`.
- Host: `npm run server` with `AIWORLD_DATA_DIR`/`AIWORLD_PORT` pointing at a temp dir when testing.

## Rules
- Server/shared code is TypeScript run directly by Node ≥ 22.18 (type stripping): `.ts` import extensions, `import type`,
  no enums/namespaces/parameter properties. No native modules (built-in `node:sqlite`).
- `shared/` is deterministic and headless (no DOM, no Math.random in simulation; use `shared/rng.ts`).
- Server-authoritative: clients send intents (`input`, `act`, `view`); everything is validated (zod in `shared/protocol.ts`, rules in `shared/game/game.ts`).
- Content is data: blocks, floors, liquids, items, recipes, biomes, cave levels, species live in content packs (`shared/content/schemas.ts`).
  Worlds store id palettes and remap on load.
- AI (NPCs, creatures, civilizations, bosses) must be conventional game AI (behaviour trees / utility / GOAP / FSM). LLM integrations, if ever added, are optional dev tools, off by default.
- Keep big outputs in `reports/` or `data/logs/`. Back up user config before changing it. `legacy/` is archived code: don't build on it without porting.
- Era loop: `shared/sim/realm.ts` (pure, seeded) + `shared/sim/director.ts` (binds Game ↔ Realm). Creatures: `shared/game/creatures.ts`.
- Every shipped image needs credit + license (species `sprite`) and a row in `content/packs/core/art/CREDITS.md`.

## Definition of done
Tests + typecheck green, build passes, playtest green for UI changes (screenshots inspected), PROJECT_STATE.md updated.
