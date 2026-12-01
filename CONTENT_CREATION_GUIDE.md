# Content creation guide

## In the game (no code): Content Studio
Open `studio.html` (Settings → Content Studio). Create a pack, then:
- **Items & equipment**: copy any item or create one: kind, rarity, damage/special, defence, food values, icon (any sprite name).
- **Recipes**: output, inputs (`id:n, …`), station (campfire/workbench/kiln/tanning/loom), specialization and era gates.
- **Creatures & behaviour**: stats, diet, temper, social group, habitat biomes, prey, taming method/effort/foods, jobs, loot,
  and the **behaviour selector order** (orders/threat/hunt/thirst/hunger/sleep/breed/herd/wander) with a live sprite preview.
- **Plants & structures**, **Technologies**, **Civilizations** (names, colours, personality weights).
- **Sprites (PNG import)**: one image or a sheet + frame size + frame names. Follow ART_DIRECTION.md.
Packs are saved in the browser, can be exported/imported as `.seventh.json`, and load before every world. "Test in a sandbox world" opens a God-mode world.

## In code
- Blocks/decor/items/recipes: `src/sim/content.ts` (`B()`, `D()`, `I()`, `C()` helpers). Run `node tools/dump-content.ts && npm run art` for icons.
- Species: `src/sim/species.ts`; sprite = a SpriteKiln spec in `art/sk/creatures/<id>/<id>.yaml` (extend `templates/quad.yaml` or `creatures/raptor/raptor.yaml`), then `art/sk/render_all.sh` and `python3 art/sk_export.py public/assets`.
- Technologies / eras: `src/sim/tech.ts`. Biome flora rules: `FLORA` in `src/sim/worldgen.ts`.
- New mechanics belong in `Game` (validated intents) and must stay deterministic.
