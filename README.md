# Seventh Sun

A prehistoric sandbox RPG in a fully editable isometric block world. Humanity — you and your friends — and
four autonomous AI clans start in the Dinosaur Era. Every seventh year the **Great War** decides the age:
win and the world advances to the next era; lose and the land is torn back to its beginning, keeping only
legacies, bloodlines and the chronicle.

![gameplay](docs/screenshot.png)

## Play
- **Windows**: double-click `Start Seventh Sun.bat` (or `Host on LAN.bat` to let friends on your network join).
- **macOS / Linux**: `./start.sh` (add `--lan` for LAN play).
Needs Node.js 22.18+. The launcher builds the game once, starts the local host (the world keeps living when the
browser is closed) and opens your browser. Single player also works directly in the browser (`npx vite`, then open the page) and saves to the browser.

Controls: WASD move · mouse to mine/attack (hold) · right mouse to place/use/feed/talk · E inventory & crafting ·
K skills · C civilization · B creatures · J chronicle · M map · Tab modes (Adventure, Civilization, Spectator, God in sandbox worlds).

Extra pages: `widget.html` (compact live view of the running world), `dashboard.html` (civilization analytics),
`studio.html` (Content Studio: items, recipes, creatures + behaviour editor, plants, techs, clans, PNG import).

No AI model or internet connection is needed to play. Art credits and licences: `CREDITS.md`.
