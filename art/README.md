# Art pipeline
- `python3 art/terrain.py public/assets` · `flora.py` · `props.py` · `icons.py` (needs `art/content_items.json` from `node tools/dump-content.ts`). `npm run art` runs all.
- Characters & dinosaurs: SpriteKiln (MIT). Install: `pip install --user git+https://github.com/LucasJRamos/spritekiln@17ae0ea8d822b9bb543e539118516ae37d25b114` (optional `numba` for speed).
  Specs: `art/sk/characters/*`, `art/sk/creatures/*`, palette `art/sk/palettes/seventh.yaml`, quadruped base `art/sk/templates/quad.yaml`.
  `art/sk/render_all.sh` then `python3 art/sk_export.py public/assets`.
- Tools evaluated: Gamezxz pixel-art-studio (Pillow library + critique loop — adopted as workflow, own `px.py`), MingfengHong pixel-art-studio (agent skill; references
  for tiles/UI composition), alanfrigo pixel-studio (needs paid image-model APIs — not used), SpriteKiln (adopted), OpenGame (408 MB agent platform — not needed; own Playwright tests).
