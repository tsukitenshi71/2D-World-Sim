# CLAUDE.md — working on AI World Simulator

Read PROJECT_STATE.md first (what exists, what is verified), then ARCHITECTURE.md for the relevant layer.
Claude builds and improves the app; it never operates the simulation at runtime.

## Commands
- `npm test` — node:test suites in `tests/` (worldgen, edits, protocol, SQLite store, live host+WebSocket). Must stay green.
- `npm run typecheck` — `tsc --noEmit` over shared/server/client/tests.
- `npm run build` — Vite build of `client/` into `client/dist` (the host serves it).
- `npm run playtest` — headless Chromium playtest of game/widget/dashboard/phone; writes `reports/playtest-report.json` + `reports/screenshots/`. Needs Playwright (`npm i -D playwright && npx playwright install chromium` if not present).
- `npm run bench` — writes `reports/benchmark.md`.
- `node scripts/preview.ts <seed> <size> <shape>` — PNG of a generated world in `reports/screenshots/`.
- Run the host: `npm run server` (env `AIWORLD_DATA_DIR`, `AIWORLD_PORT` override data dir/port — use a temp dir when testing so `data/` is untouched).

## Code rules
- Server and shared code are TypeScript executed **directly by Node ≥ 22.18 (type stripping)**: no build step, so
  - import local files with the `.ts` extension; use `import type` for types;
  - no TS-only runtime syntax: no `enum`, `namespace`, or constructor parameter properties (`tsconfig` has `erasableSyntaxOnly`).
- Persistence uses built-in `node:sqlite` — do not add native modules (Windows one-click install must not compile anything).
- `shared/` is pure and deterministic (no `Math.random`, no Date). All randomness via `shared/rng.ts` seeded from world seed + tick.
- Every client→server message is validated with zod (`shared/protocol.ts`); every content pack with `shared/content/schemas.ts`.
  Future AI actions must follow the same path: structured action → schema validation → engine applies it. Never shell/file/network access for AI.
- Content is data: new biomes/resources go in content packs, not code. Tiles store `Uint8` indices; worlds store a palette of ids and are remapped on load when packs change.
- Keep large outputs (logs, test reports, benchmarks) in `reports/` or `data/logs/`, not in docs or chat.
- Back up user config before changing it (`backupFile` in `server/config.ts`).

## Layout
`shared/` simulation core + protocol · `server/` host (http, ws, store, host loop, gen worker) · `client/src/` React UI + PixiJS renderer ·
`content/packs/core` built-in content · `launcher/` one-click launcher + supervisor · `scripts/` bench/playtest/preview · `tests/`.

## Definition of done for a change
Tests + typecheck green, build passes, playtest green for UI changes (look at the screenshots), PROJECT_STATE.md updated.
