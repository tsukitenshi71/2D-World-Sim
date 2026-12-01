# CLAUDE.md — working on Seventh Sun

Read PROJECT_STATE.md first (what exists, what is verified), then ARCHITECTURE.md for the part you touch,
ART_DIRECTION.md before any art. The previous prototype ("AI World Simulator") is only in git history (commit 0caa408).

## Commands
- `npm test` — node:test suite (`tests/`): worldgen, content integrity, intents, creatures, taming, progression, civ war cycle, save/load. Must stay green.
- `npm run typecheck`, `npm run build` (Vite → `dist/`, needed by the host).
- `npx vite` then `node tools/playtest.mjs` — real-browser playtest (14 checks) + gallery in `reports/gallery/`. LOOK at the screenshots.
- `node tools/mptest.mjs` — two browsers on a throwaway host (needs `npm run build`).
- `node tools/snap.mjs "?quick&seed=1&hour=10" out.png` — one screenshot; `node tools/simrun.ts 30 1` — headless realm run (balance log).
- `node tools/mappreview.ts <seed> <size>` — top-down map PNG. `npm run server` / `./start.sh` — host (data in `data/`).
- Art: `npm run art` (Pillow generators) ; characters/dinosaurs: `art/sk/render_all.sh` then `python3 art/sk_export.py public/assets`
  (needs `pip install --user spritekiln` — see art/README.md). After changing items run `node tools/dump-content.ts` before `art/icons.py`.

## Rules
- Shared code (`src/sim`) is deterministic and headless: no DOM, no Math.random, no timers (use `Rng`, `flushLater`). Runs in browser and Node ≥ 22.18 (type stripping: `.ts` imports, `import type`, no enums/namespaces/parameter properties).
- Server-authoritative: clients only send `Intent`s (`src/sim/game.ts`); validate everything in `Game.intent`.
- Content is data (`src/sim/content.ts`, `species.ts`, `tech.ts`); Content Studio packs merge through `registerPack`/`registerSpecies`. Saves store block/decor names and remap ids.
- All AI is conventional (utility scoring, ordered behaviour selectors, FSMs, planners). The game must never need an LLM, image model or network service at runtime.
- Every new asset follows ART_DIRECTION.md; generated PNGs are committed (`public/assets`). Render caches (`art/sk/**/out`, `.kilncache`) are ignored.
- Keep big outputs in `reports/` (ignored) or `data/`.

## Definition of done
Tests + typecheck + build green, playtest green with screenshots inspected, PROJECT_STATE.md / FEATURE_TRACKER.md updated.
