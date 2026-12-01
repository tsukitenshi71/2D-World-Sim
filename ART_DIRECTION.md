# Seventh Sun — Art Direction (the art bible)

Every asset follows these rules. Generators live in `art/` and are the source of truth; PNGs in
`public/assets/` are build outputs (committed so the game never needs the tools at runtime).
Run `npm run art` to rebuild, `python3 art/validate.py` to check the rules automatically.

## Camera and projection
- Fixed elevated **isometric 2:1 (dimetric)** camera. World x runs screen down-right, world y down-left, z up.
- Tile top diamond **32 × 16 px**, block side height **16 px**. A full block sprite is **32 × 32**.
  `screenX = (x − y) · 16`, `screenY = (x + y) · 8 − z · 16`.
- Rendered at integer zoom (1–4; default chosen so ~28 tiles span the screen). Never scale non-integer:
  the canvas is drawn at native size then scaled with nearest-neighbour.
- Underground and indoors use a **cut-away**: blocks above the viewer's head level are not drawn and the
  cut is capped with a dark "section" colour, so caves read like a lit map.

## Proportions and pixel density
- One art pixel = one world pixel everywhere (no mixed densities). UI is drawn at the same pixel scale.
- Humans: ~40–46 px tall (≈1.4 blocks). Small dinosaurs 20–30 px, medium 40–60, large 70–110, titans 120+.
- Trees: shrubs 24–32 px, jungle trees 64–96 px, giants up to 128 px.

## Light, shading and outline
- Key light from the **upper left** (sun). Block faces: top 100 %, left face 80 %, right face 60 % value.
- Ramps are **hue-shifted**: shadows move toward violet/blue, highlights toward warm yellow. Never pure black
  shadows — the darkest ink is `#1b1220` (warm near-black).
- Blocks have a 1 px darker bevel on bottom/right edges and a 1 px highlight on top/left edges, so stacked
  cliffs read as individual blocks (the reference's "stacked basalt" look).
- Sprites use **selective outlines**: dark ink on the outside silhouette, coloured (ramp-dark) outlines inside.
- Dynamic lighting is a multiply/additive light-map: warm torches and lava (`#ffb45a`), cool moonlight
  (`#4a5aa8`), golden sunset grade (`#ff9a5a` at 20 %).

## Palettes (base → ramps generated with hue shift)
| Biome | Ground | Accent | Foliage |
|---|---|---|---|
| Grassland | `#6fb83f` grass, `#8a5a3a` soil | `#e8d06a` flowers | `#3f8f3a` |
| Prehistoric jungle | `#4fa83a` lush grass, `#6b4630` loam | `#e0405a` / `#f08a30` blooms | `#2f7d3a` deep |
| Forest | `#5a9a3a` | `#c8a050` | `#3a6e34` conifer |
| Beach | `#e8cf8a` sand | `#f4e8c0` shells | palms `#4f9a3a` |
| Ocean / river | `#2a9ab8` shallow, `#1d5a8a` deep | foam `#e8f8ff` | lily `#4fa84a` |
| Wetland | `#5a7a3a` mud-grass, `#4a3a2a` mud | `#b0d070` reeds | `#4a7a3a` |
| Desert | `#e0b070` | `#c06a3a` mesa | cactus `#5a9a4a` |
| Volcanic | `#3a2a2e` basalt, `#241a20` ash | lava `#ff7a20`→`#ffe060` | burnt `#5a4a3a` |
| Snow | `#eef4ff` snow, `#9ab8d8` ice | `#c8d8f0` | `#3a5a4a` pine |
| Caves | `#4a3e4a` stone, `#2e2630` deep | crystals `#5ad0ff`, ores | glow moss `#7ae0a0` |

Stone everywhere uses the warm-violet ramp `#2a2030 #3e3040 #574650 #75606a #9a8488` (reference cliffs).

## Terrain rules
- Every column shows its top face; exposed sides only where a neighbour is lower (cliffs show real blocks).
- Material transitions: grass "lips" overhang onto lower side faces; top-face edge overlays blend soil, sand
  and grass (neighbour-aware 4-bit masks). Water shores get animated foam on edges touching land.
- Water: animated 8-frame top surface with sparkles, transparent depth tint, waterfalls where water spills
  over an edge (animated falling sheet + spray particles).
- Vegetation density: jungle ≥ 45 % of columns carry a plant; grassland 25 %; desert 3 %. Plants cluster
  (noise-based), never uniform random scatter. Big trees respect spacing.

## Buildings
Primitive era language: timber posts with lashing, hide/thatch roofs with ragged eaves, bone and tusk
ornaments, clay ovens, carved totems, hide banners with red ochre handprints. Silhouettes are top-heavy
roofs over dark doorways; warm light spills from interiors at night. Each structure occupies whole tiles.

## Characters and creatures
- Characters and dinosaurs are 3D-procedural sprites rendered by **SpriteKiln** (`art/sk/`), 8 directions,
  same camera and light, then palette-locked to the game ramps. Hand-painted Pillow sprites are the fallback.
- Dinosaurs must show recognisable anatomy: triceratops frill + 3 horns, stegosaur plates, raptor sickle
  claw and feathers, sauropod neck, pteranodon crest. Colour by species with countershading (lighter belly).
- Animation: walk 6–8 frames, idle 4 (breathing), attack 5 with a 2-frame anticipation, hurt flash 1 frame
  white. Equipment is layered so held tools and armour show on the character.

## UI
- Frames: dark walnut wood `#2a1a14` panels with **bronze/gold trim** `#c8902a → #f0c860`, 9-slice, 2 px inner
  bevel, subtle parchment-dark fill `rgba(24,16,14,.88)`. Headings warm gold, body text `#f4e8d0`.
- Bars: health red `#e03a3a`, stamina yellow `#f0c030`, hunger orange `#e08a30`, thirst blue `#3a9ae0`,
  each with a 1 px highlight line and dark recess.
- Icons: 16 × 16 art scaled ×2/×3, dark ink outline, 1 light source upper-left.
- Font: pixel-friendly serif for headings ("Pixelify Sans" fallback chain to system), never smaller than 12 css px.

## Weather and atmosphere
Rain streaks at 70° with splash particles; storms add lightning flashes and darker grade; snow drifts with
parallax; fog bands in wetlands; ash and embers near volcanoes; fireflies in jungle nights; heat shimmer in
deserts (subtle). Effects never cover the HUD or the player's target block.

## Validation
`art/validate.py` checks: sprite sizes match their category, no pure-black pixels, palette count per sprite
≤ 48, alpha is binary (0/255), and atlas JSON entries exist for every referenced id.
