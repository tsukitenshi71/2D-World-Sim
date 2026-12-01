# Project state — Seventh Sun

_Last updated: end of session 1 (new project replacing the old prototype; the old code is in git history at 0caa408)._

## What exists and is verified
- **Tests**: `npm test` 16/16 (worldgen determinism & features, content/sprite/icon integrity, inventory, intents incl. reach & station checks,
  creature movement & breeding, taming & saddles, progression incl. hybrid + diminishing returns, full war cycle, save/load, no-LLM check, active abilities, dungeons, chests, pathfinding).
- **Browser playtest** `tools/playtest.mjs` 14/14 (movement, chop, dig, place, craft, station craft, eat, tame, kill a raptor, windows, save/load, fps, no errors).
- **Multiplayer** `tools/mptest.mjs` 4/4 (two browsers see each other, authoritative movement, block-edit sync, status API).
- **Screens** in `reports/gallery/` (regenerate with the playtest): jungle start, chop, tamed, skills, inventory, civilization, chronicle, map, night, storm, multiplayer, studio.
- Performance (software GPU in the container): ~40 fps at 1600×900 with ~150 creatures, render ~20 ms; sim step < 1 ms. Expect far better on an RTX 3060.
- Headless balance (`tools/simrun.ts`): with an idle player the AI clans win the first war (good: humans must act).

## Human-style playtests
See TEST_REPORT.md (session 2): `tools/playsession.mjs`, `firststeps.mjs`, `warsession.mjs`, `tamesession.mjs` drive the game with real input only.

## Where things are
See ARCHITECTURE.md. Content: `src/sim/content.ts` (blocks/decor/items/recipes), `species.ts`, `tech.ts`.
Art: `art/*.py` → `public/assets/{terrain,flora,props,icons}`; SpriteKiln specs `art/sk/` → `characters`, `creatures` atlases.

## Known gaps (see KNOWN_ISSUES.md, ROADMAP.md)
Eras 4–11 are placeholders;
no swim/ride/hurt-specific animations (procedural clipping/flash instead); longhouse art could use another pass;
the old repo's Windows .bat launchers were replaced by `Start Seventh Sun.bat` / `start.sh`.

## Next session: start here
1. `npm i && npm test && npx vite` then `node tools/playtest.mjs` and look at `reports/gallery`.
2. Pick the top item of ROADMAP.md "Next steps".
