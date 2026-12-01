# Test report (session 1)
| Suite | Result |
|---|---|
| `npm test` (node:test, 10 tests) | 10/10 pass |
| `npm run typecheck` | clean |
| `npm run build` | ok (main bundle ~216 kB, 79 kB gzip) |
| `tools/playtest.mjs` (Chromium, software GPU) | 14/14 pass, no page errors, ~40 fps |
| `tools/mptest.mjs` (host + 2 browsers) | 4/4 pass |
| Visual review | gallery screenshots inspected: jungle day, sunset, night, storm, inventory, crafting, studio, multiplayer |

## Session 2 — human-style playtests (real keyboard/mouse only)
Scripts: `tools/playsession.mjs` (gather/craft/fight/place), `tools/firststeps.mjs` (objectives), `tools/warsession.mjs` (dialogue + Great War raid), `tools/tamesession.mjs` (taming).

| Found while playing | Fix |
|---|---|
| Holding the mouse on a tree 9 tiles away did nothing; hint still said "LMB chop" | Click-to-go: out-of-reach targets walk you there, chopping/mining continues until the target is gone; hint says "too far" |
| Placing the campfire silently failed | Right-click actions (place/interact/talk/feed) walk to the target first |
| No guidance for a new player | "First steps" objectives that check real actions (chopped, mined, crafted at a station, fed, learned, gave) |
| Player chopped down their own clan totem | Clan structures are protected from their own clan; tearing down a rival's angers them |
| Player walked through dinosaurs | Body collision with creatures |
| Eating after a fight was ignored | Separate eat cooldown |
| Night too dark; lantern drew a yellow disc over the player; lightning washed the screen grey | Brighter moonlight, bigger player light without halo, short irregular lightning |
| Triceratops looked like mushrooms from behind | Smaller frill, wider body |
| Great War: 17 deaths in 25 s (raids stacked to 23 raiders, respawn inside them) | Raids use real soldiers, max 6 at camp, they fall back; 6 s respawn shield |
| Villagers kept gathering during raids; raiders only targeted the player | Fighters engage raiders, others flee to the hearth, raiders can kill villagers; heroes recorded |
| Skittish creatures fled before they could be fed | Holding out a creature's food makes it curious and approach; trust stops fear; starter kit 10 berries → first companion on day one |
| Feed spam about wild hatchling mutations | Only your own herds' mutations are announced |

Result: a new player can chop, mine, craft, place, tame a Hornsinger and survive a raid using normal controls.
