---
name: game-art-director
description: Seventh Sun art direction workflow. Use for any new or changed sprite, tile, prop, icon, creature, character or UI art in this repo. Coordinates the Pillow generators (art/*.py), SpriteKiln 3D-procedural sprites (art/sk) and in-game screenshot review against ART_DIRECTION.md.
---
# Game Art Director
1. Read ART_DIRECTION.md (camera 2:1 iso, 32×16 tiles, light upper-left, hue-shifted ramps, selective outlines, palettes per biome).
2. Choose the tool: terrain/plants/props/icons → `art/*.py` (own `px.py` toolkit); characters/creatures/animated equipment → SpriteKiln spec in `art/sk`
   (extend `templates/quad.yaml` or the raptor rig; camera pitch 30, scale ~0.042, `mirror: true`); imported art → Content Studio.
3. Build → preview at 2–3× (contact sheet) → critique silhouette, value, palette, anatomy → fix. At least two passes.
4. Export (`npm run art`, `art/sk_export.py`), then check in the running game: `node tools/snap.mjs "?quick&seed=1&hour=10" reports/x.png` (also hour=18.3 and 22).
5. Reject anything that clashes with the bible; only in-game screenshots count as evidence. Update CREDITS.md for any third-party input.
