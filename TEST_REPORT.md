# Test report (session 1)
| Suite | Result |
|---|---|
| `npm test` (node:test, 10 tests) | 10/10 pass |
| `npm run typecheck` | clean |
| `npm run build` | ok (main bundle ~216 kB, 79 kB gzip) |
| `tools/playtest.mjs` (Chromium, software GPU) | 14/14 pass, no page errors, ~40 fps |
| `tools/mptest.mjs` (host + 2 browsers) | 4/4 pass |
| Visual review | gallery screenshots inspected: jungle day, sunset, night, storm, inventory, crafting, studio, multiplayer |
