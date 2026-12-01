"""Terrain block sprites (32x32 isometric cubes), liquids and terrain overlays -> public/assets/terrain.png/json"""
import math, sys
from px import Canvas, Atlas, hexc, fbm, vnoise, rnd, shade, INK

OUT = sys.argv[1] if len(sys.argv) > 1 else 'public/assets'

def R(*hexes):
    return [hexc(h) for h in hexes]

# Hand-tuned hue-shifted ramps (dark -> light)
STONE = R('#1f1724', '#2e2232', '#3f3040', '#544250', '#6c5862', '#8a7478', '#a89090')
DEEPSTONE = R('#16111c', '#211a28', '#2e2536', '#3d3346', '#504458', '#655870')
DIRT = R('#2a1814', '#3e231a', '#563222', '#70442c', '#8a5a38', '#a6744a', '#c09060')
GRASS = R('#1a3222', '#214626', '#2a5c2a', '#387430', '#4c8c34', '#66a43a', '#86ba46', '#a8cc5a')
JGRASS = R('#132a1e', '#183c22', '#1f5026', '#29662a', '#367e2e', '#4a9634', '#68ae3e', '#8cc44c')
DRYGRASS = R('#3a3418', '#544a20', '#6e6428', '#8a7e34', '#a49a44', '#c0b45a', '#d8cc78')
SAND = R('#7a5a34', '#9a7442', '#b89252', '#d0ac66', '#e2c47e', '#f0d898', '#f8eab8')
REDSAND = R('#5a2a1c', '#7a3a24', '#984c2e', '#b4643a', '#cc7e4a', '#e09c62', '#f0bc80')
SNOW = R('#5a6a8a', '#7a8cac', '#9aacc8', '#bccce0', '#d8e4f2', '#eef4fc', '#ffffff')
ICE = R('#24407a', '#2e5a98', '#3e78b4', '#5a98cc', '#80b8e0', '#a8d4ee', '#d4ecfa')
MUD = R('#1e1610', '#2c2016', '#3c2c1e', '#4e3a28', '#624a34', '#7a5e44')
BASALT = R('#120c12', '#1c141c', '#281c26', '#352632', '#443240', '#56404e', '#6a5060')
ASH = R('#24202a', '#322c36', '#423a44', '#544a54', '#685c66', '#7e7078')
CLAY = R('#5a2a22', '#78382a', '#964834', '#b05a3e', '#c8724e', '#dc9064')
GRAVEL = R('#2a2428', '#3c3438', '#504648', '#665a5a', '#7e7270', '#9a8c88')
WOOD = R('#2a160e', '#3e2214', '#58321c', '#744424', '#905a30', '#ac7440', '#c89058')
LOGBARK = R('#1e120c', '#2e1c12', '#42281a', '#583622', '#70462c', '#8a5a38')
THATCH = R('#3a2a10', '#5a4218', '#7a5a22', '#9a7630', '#b89040', '#d4ac58', '#ecc878')
BRICK = R('#2e1c1e', '#462a2a', '#603a36', '#7a4c44', '#946052', '#ae7866')
MOSS = R('#1a2a1e', '#22402a', '#2e5a32', '#3e7a3a', '#56963e', '#78b04c')
FARM = R('#20120c', '#321c12', '#46281a', '#5c3622', '#72462c', '#8a5a38')
PATH = R('#3a2a20', '#54402e', '#6e563c', '#8a6e4c', '#a4885e', '#bea274')
RUIN = R('#2a2a30', '#3c3a42', '#504c56', '#666070', '#7e788a', '#9a94a4')
OBSIDIAN = R('#0c0814', '#160e22', '#221634', '#30204a', '#462e66', '#6a4a8e')

ORES = {
    'coal': R('#121014', '#1e1a20', '#2c2830'),
    'copper': R('#7a3a1a', '#c0642a', '#f0a050', '#ffd090'),
    'tin': R('#5a6470', '#8a98a8', '#c0ccd8', '#f0f4f8'),
    'iron': R('#6a3a2a', '#a05a40', '#d08a6a', '#f0c0a0'),
    'gold': R('#7a5010', '#c08a18', '#f0c030', '#fff080'),
    'crystal': R('#1a4a8a', '#2a8ad0', '#5ad0ff', '#c0f4ff'),
    'amber': R('#7a3a08', '#c06810', '#f0a020', '#ffe080'),
    'flint': R('#1a1820', '#2e2a36', '#4a4458', '#8a84a0'),
}

# --------------------------------------------------------------------- geometry
def face_of(x, y):
    """Return (face, u, h) for pixel (x,y) of a 32x32 iso cube. face: 'top'|'left'|'right'|None."""
    cx, cy = x + 0.5, y + 0.5
    dx, dy = cx - 16, cy - 8
    if abs(dx) / 16 + abs(dy) / 8 <= 1.0:
        sx, sy = cx - 16, cy  # relative to top vertex
        u = (sx / 16 + sy / 8) / 2
        v = (sy / 8 - sx / 16) / 2
        return 'top', min(max(u, 0), 0.999), min(max(v, 0), 0.999)
    if cx < 16:
        ye = 8 + cx / 2
        if ye <= cy < ye + 16:
            return 'left', cx / 16, (cy - ye) / 16
    else:
        ye = 16 - (cx - 16) / 2
        if ye <= cy < ye + 16:
            return 'right', (cx - 16) / 16, (cy - ye) / 16
    return None, 0, 0

FACE_SHIFT = {'top': 0, 'left': -1, 'right': -2}

def q(ramp, v, shift=0):
    i = int(round(v * (len(ramp) - 1))) + shift
    return ramp[max(0, min(len(ramp) - 1, i))]

# --------------------------------------------------------------------- textures
def cells(u, v, n, seed):
    """Voronoi-ish: returns (d1, d2, cell id) for chunky stone."""
    best = [9, 9]; bid = 0
    gu, gv = u * n, v * n
    for j in range(-1, 2):
        for i in range(-1, 2):
            ci, cj = math.floor(gu) + i, math.floor(gv) + j
            pi, pj = ci % n, cj % n
            px_ = ci + rnd(seed, pi, pj, 1) * 0.8 + 0.1
            py_ = cj + rnd(seed, pi, pj, 2) * 0.8 + 0.1
            d = math.hypot(gu - px_, gv - py_)
            if d < best[0]:
                best = [d, best[0]]; bid = pi * 31 + pj
            elif d < best[1]:
                best[1] = d
    return best[0], best[1], bid

def tex_stone(face, u, h, seed, ramp=STONE, n=3, base=0.55):
    d1, d2, cid = cells(u, h if face != 'top' else h, n, seed)
    v = base + (rnd(seed, cid) - 0.5) * 0.25 + (fbm(u, h, 6, seed, 2) - 0.5) * 0.25
    if d2 - d1 < 0.09:
        v -= 0.35  # crack
    elif d2 - d1 < 0.16:
        v += 0.12  # stone rim highlight
    return v

def tex_soil(face, u, h, seed, density=0.12):
    v = 0.55 + (fbm(u, h, 5, seed, 3, 5) - 0.5) * 0.5
    r = rnd(seed, int(u * 16), int(h * 16))
    if r < density:
        v += 0.3
    elif r > 1 - density:
        v -= 0.3
    return v

def tex_grass_top(u, h, seed):
    v = 0.5 + (fbm(u, h, 4, seed, 3, 4) - 0.5) * 0.45
    r = rnd(seed, int(u * 24), int(h * 24))
    if r < 0.10:
        v += 0.22
    elif r > 0.93:
        v -= 0.22
    # blade strokes: short diagonal highlights
    if (int(u * 32) + int(h * 32) * 2 + seed) % 11 == 0:
        v += 0.15
    return v

def tex_sand(face, u, h, seed):
    v = 0.58 + (fbm(u, h, 4, seed, 2, 4) - 0.5) * 0.3 + math.sin((u + h * 0.6) * 18 + seed) * 0.06
    r = rnd(seed, int(u * 32), int(h * 32))
    if r < 0.08:
        v += 0.25
    elif r > 0.94:
        v -= 0.22
    return v

def tex_planks(face, u, h, seed):
    if face == 'top':
        row = int(u * 4)
        v = 0.6 + (rnd(seed, row) - 0.5) * 0.2 + math.sin(h * 30 + row * 4) * 0.05
        if (u * 4) % 1 < 0.14:
            v = 0.1
        if abs(((h + rnd(seed, row, 3)) % 1) - 0.5) < 0.04:
            v -= 0.25
        return v
    row = int(h * 4)
    v = 0.6 + (rnd(seed, row) - 0.5) * 0.2 + math.sin(u * 40 + row) * 0.05
    if (h * 4) % 1 < 0.16:
        v = 0.1
    return v

def tex_log(face, u, h, seed):
    if face == 'top':  # rings
        d = math.hypot(u - 0.5, h - 0.5)
        if d > 0.45:
            return 0.25
        return 0.55 + math.sin(d * 40) * 0.12
    v = 0.5 + (fbm(u * 3, h * 0.6, 6, seed, 2) - 0.5) * 0.4
    if (u * 6 + fbm(u, h, 3, seed) * 2) % 1 < 0.2:
        v -= 0.3
    return v

def tex_thatch(face, u, h, seed):
    v = 0.55 + math.sin(u * 60 + fbm(u, h, 8, seed) * 6) * 0.15 + (rnd(seed, int(u * 32), int(h * 8)) - 0.5) * 0.3
    if face != 'top' and (h * 3) % 1 < 0.12:
        v -= 0.35
    return v

def tex_brick(face, u, h, seed, rows=4):
    row = int(h * rows)
    off = 0.25 if row % 2 else 0.0
    col = int((u + off) * 2)
    v = 0.55 + (rnd(seed, row, col) - 0.5) * 0.3 + (fbm(u, h, 8, seed, 2) - 0.5) * 0.2
    if (h * rows) % 1 < 0.18 or ((u + off) * 2) % 1 < 0.08:
        v = 0.12
    return v

def tex_farm(face, u, h, seed):
    if face == 'top':
        furrow = math.sin(u * math.pi * 8)
        return 0.5 + furrow * 0.22 + (rnd(seed, int(u * 32), int(h * 32)) - 0.5) * 0.2
    return tex_soil(face, u, h, seed)

def tex_snow(face, u, h, seed):
    v = 0.78 + (fbm(u, h, 3, seed, 3, 3) - 0.5) * 0.35
    if rnd(seed, int(u * 32), int(h * 32)) < 0.03:
        v = 1.0
    return v

def tex_ice(face, u, h, seed):
    v = 0.6 + (fbm(u, h, 3, seed, 2, 3) - 0.5) * 0.3
    if abs((u * 2 + h) % 1 - 0.5) < 0.03:
        v += 0.35
    return v

# ---------------------------------------------------------------- block definitions
def side_bevel(face, u, h, v):
    """Per-block bevel so stacked cliffs read as discrete blocks."""
    if face == 'top':
        if u < 0.06 or h < 0.06:
            v += 0.16
        elif u > 0.94 or h > 0.94:
            v -= 0.14
    else:
        if h < 0.07:
            v += 0.14
        elif h > 0.92:
            v -= 0.34
        if face == 'left' and u > 0.93:
            v += 0.12
        if face == 'right' and u < 0.07:
            v += 0.06
        v -= h * 0.12
    return v

def tone(ramp, k):
    from px import shade
    return [shade(c, k) if k < 1 else tuple(min(255, int(v * 1) + d) for v, d in zip(c, (int(18 * (k - 1) * 10), int(10 * (k - 1) * 10), -int(8 * (k - 1) * 10)))) for c in ramp]

def make_block(name, seed, top_fn, side_fn=None, top_ramp=None, side_ramp=None, lip=None, lip_ramp=None,
               ore=None, bevel=True):
    cv = Canvas(32, 32)
    side_fn = side_fn or top_fn
    side_ramp = side_ramp or top_ramp
    for y in range(32):
        for x in range(32):
            face, u, h = face_of(x, y)
            if face is None:
                continue
            if face == 'top':
                v = top_fn('top', u, h, seed); rp = top_ramp
            else:
                v = side_fn(face, u, h, seed); rp = side_ramp
                if lip is not None:
                    # grassy overhang: jagged lip, deeper at random spots
                    depth = 0.2 + lip * (0.5 + 0.5 * vnoise(u, 0, 9, seed + (7 if face == 'left' else 3)))
                    if h < depth:
                        v = 0.62 + (rnd(seed, int(u * 16), int(h * 16), 5) - 0.5) * 0.4 - h * 0.6
                        rp = lip_ramp
                        if h > depth - 0.07:
                            v -= 0.35
            if bevel and not (face == 'top' and lip is not None):
                v = side_bevel(face, u, h, v)
            col = q(rp, max(0, min(1, v)), FACE_SHIFT[face])
            if ore and face is not None:
                oramp, dens = ore
                ou, oh = (u, h)
                n = vnoise(ou + (0 if face == 'top' else 3 if face == 'left' else 5), oh, 5, seed + 99)
                if n > 1 - dens:
                    k = (n - (1 - dens)) / dens
                    oi = min(len(oramp) - 1, int(k * len(oramp) + (0.6 if face == 'top' else 0 if face == 'left' else -0.6)))
                    col = oramp[max(0, oi)]
                    if k > 0.85 and rnd(seed, x, y) < 0.5:
                        col = oramp[-1]
            cv.px(x, y, col)
    return cv

BLOCKS = {}
def define(name, variants=4, **kw):
    BLOCKS[name] = (variants, kw)

st = lambda r, n=3, b=0.55: (lambda f, u, h, s: tex_stone(f, u, h, s, r, n, b))
soil = lambda f, u, h, s: tex_soil(f, u, h, s)
gtop = lambda f, u, h, s: tex_grass_top(u, h, s)

define('grass', top_fn=gtop, side_fn=soil, top_ramp=GRASS, side_ramp=DIRT, lip=0.25, lip_ramp=GRASS)
define('jungle_grass', top_fn=gtop, side_fn=soil, top_ramp=JGRASS, side_ramp=DIRT, lip=0.3, lip_ramp=JGRASS)
define('dry_grass', top_fn=gtop, side_fn=soil, top_ramp=DRYGRASS, side_ramp=DIRT, lip=0.18, lip_ramp=DRYGRASS)
define('dirt', top_fn=soil, top_ramp=DIRT)
define('mud', top_fn=lambda f, u, h, s: tex_soil(f, u, h, s, 0.05), top_ramp=MUD)
define('marsh', top_fn=gtop, side_fn=lambda f, u, h, s: tex_soil(f, u, h, s, 0.05), top_ramp=MOSS, side_ramp=MUD, lip=0.2, lip_ramp=MOSS)
define('sand', top_fn=tex_sand, top_ramp=SAND)
define('red_sand', top_fn=tex_sand, top_ramp=REDSAND)
define('snow', top_fn=tex_snow, side_fn=st(STONE), top_ramp=SNOW, side_ramp=STONE, lip=0.3, lip_ramp=SNOW)
define('ice', top_fn=tex_ice, top_ramp=ICE)
define('stone', top_fn=st(STONE), top_ramp=STONE)
define('deepstone', top_fn=st(DEEPSTONE, 2, 0.5), top_ramp=DEEPSTONE)
define('basalt', top_fn=st(BASALT, 2, 0.5), top_ramp=BASALT)
define('ash', top_fn=lambda f, u, h, s: tex_soil(f, u, h, s, 0.06), side_fn=st(BASALT, 2), top_ramp=ASH, side_ramp=BASALT, lip=0.15, lip_ramp=ASH)
define('obsidian', top_fn=st(OBSIDIAN, 2, 0.5), top_ramp=OBSIDIAN)
define('clay', top_fn=soil, top_ramp=CLAY)
define('gravel', top_fn=st(GRAVEL, 6, 0.55), top_ramp=GRAVEL)
define('mossy_stone', top_fn=gtop, side_fn=st(STONE), top_ramp=MOSS, side_ramp=STONE, lip=0.35, lip_ramp=MOSS)
define('cobble', top_fn=st(GRAVEL, 4, 0.6), top_ramp=STONE)
define('planks', variants=2, top_fn=tex_planks, top_ramp=WOOD)
define('log', variants=2, top_fn=tex_log, top_ramp=LOGBARK)
define('thatch', variants=2, top_fn=tex_thatch, top_ramp=THATCH)
define('brick', variants=2, top_fn=tex_brick, top_ramp=BRICK)
define('ruin_brick', variants=3, top_fn=gtop, side_fn=tex_brick, top_ramp=MOSS, side_ramp=RUIN, lip=0.2, lip_ramp=MOSS)
define('farmland', variants=2, top_fn=tex_farm, side_fn=soil, top_ramp=FARM, side_ramp=DIRT)
define('path', top_fn=lambda f, u, h, s: tex_soil(f, u, h, s, 0.2), side_fn=soil, top_ramp=PATH, side_ramp=DIRT)
define('bedrock', variants=2, top_fn=st(DEEPSTONE, 2, 0.25), top_ramp=DEEPSTONE)
for ore, rp in ORES.items():
    dens = 0.35 if ore in ('coal', 'flint') else 0.25
    define(f'ore_{ore}', variants=3, top_fn=st(STONE), top_ramp=STONE, ore=(rp, dens))

# ---------------------------------------------------------------- liquids
WATER = R('#0c2a4a', '#0f3e62', '#11587a', '#137290', '#1a8ea4', '#2aaab8', '#52c4c8', '#96e0dc', '#e4fbf6')
LAVA = R('#5a0e08', '#8a1a08', '#c03a0a', '#ea6a10', '#ff9a20', '#ffc840', '#fff080')

def water_top(frame, nframes=8, ramp=WATER, base=0.45, lava=False):
    cv = Canvas(32, 16)
    t = frame / nframes * 2 * math.pi
    for y in range(16):
        for x in range(32):
            face, u, v = face_of(x, y)
            if face != 'top':
                continue
            # periodic in u,v (period 1) so neighbouring tiles join seamlessly
            w = (math.sin(2 * math.pi * (u * 2 + v) + t) + math.sin(2 * math.pi * (v * 3 - u) - t) +
                 math.sin(2 * math.pi * (u + v * 2) + t * 2) * 0.5) / 2.5
            n = fbm(u + frame * 0.0, v, 4, 11 + (frame % nframes), 2, 4)
            val = base + w * 0.12 + (n - 0.5) * 0.15
            if lava:
                crust = fbm(u, v, 3, 5, 3, 3)
                val = 0.35 + w * 0.15 + (0.5 - crust) * 0.9
            elif w > 0.62:
                val = 0.9
            cv.px(x, y, q(ramp, max(0, min(1, val))))
    return cv

def waterfall_side(frame, side, nframes=8, ramp=WATER):
    cv = Canvas(32, 32)
    for y in range(32):
        for x in range(32):
            face, u, h = face_of(x, y)
            if face != side:
                continue
            s = (h + frame / nframes) % 1
            streak = vnoise(u * 8, s * 2, 1, 5, 8)
            val = 0.45 + (streak - 0.5) * 0.7
            if streak > 0.72:
                val = 0.92
            cv.px(x, y, q(ramp, max(0, min(1, val)), 0 if side == 'left' else -1))
    return cv

def foam_edges():
    """Shore foam overlays for each of the 4 top-face edges (NE, SE, SW, NW in screen)."""
    out = {}
    for edge in range(4):
        for frame in range(4):
            cv = Canvas(32, 16)
            for y in range(16):
                for x in range(32):
                    face, u, v = face_of(x, y)
                    if face != 'top':
                        continue
                    d = [v, 1 - u, 1 - v, u][edge]  # distance to edge: 0=-y(NE),1=+x(SE),2=+y(SW),3=-x(NW)
                    along = [u, v, u, v][edge]
                    wv = 0.14 + 0.06 * math.sin(along * 12 + frame * 1.6)
                    if d < wv:
                        a = 255 if d < wv * 0.55 else 160
                        cv.px(x, y, hexc('#e8f8ff') if d < wv * 0.5 else hexc('#a8e0ee'), a)
            out[f'foam_{edge}_{frame}'] = cv
    return out

def edge_overlays(name, ramp, fn):
    """Top-face transition overlays: grass creeping over the neighbour tile's edge (per edge)."""
    out = {}
    for edge in range(4):
        cv = Canvas(32, 16)
        for y in range(16):
            for x in range(32):
                face, u, v = face_of(x, y)
                if face != 'top':
                    continue
                d = [v, 1 - u, 1 - v, u][edge]
                along = [u, v, u, v][edge]
                reach = 0.10 + 0.12 * vnoise(along, edge, 7, 3)
                if d < reach:
                    val = fn('top', u, v, 3)
                    if d > reach - 0.05:
                        val -= 0.3
                    cv.px(x, y, q(ramp, max(0, min(1, val))))
        out[f'edge_{name}_{edge}'] = cv
    return out

def main():
    at = Atlas(1024)
    TONES = [1.0, 0.86, 1.0, 1.08]  # grass-like tops get patchy tones (chosen by world noise in the renderer)
    for name, (nv, kw) in BLOCKS.items():
        for i in range(nv):
            k = dict(kw)
            if k.get('lip') is not None and name not in ('snow', 'ruin_brick'):
                t = TONES[i % 4]
                k['top_ramp'] = tone(k['top_ramp'], t); k['lip_ramp'] = tone(k['lip_ramp'], t)
            at.add(f'{name}_{i}', make_block(name, 101 + i * 7 + len(name), **k), 16, 16, trim=False)
    for f in range(8):
        at.add(f'water_{f}', water_top(f, base=0.52), 16, 8, trim=False)
        at.add(f'deepwater_{f}', water_top(f, base=0.3), 16, 8, trim=False)
        at.add(f'lava_{f}', water_top(f, ramp=LAVA, lava=True), 16, 8, trim=False)
        at.add(f'fall_l_{f}', waterfall_side(f, 'left'), 16, 16, trim=False)
        at.add(f'fall_r_{f}', waterfall_side(f, 'right'), 16, 16, trim=False)
        at.add(f'lavafall_l_{f}', waterfall_side(f, 'left', ramp=LAVA), 16, 16, trim=False)
        at.add(f'lavafall_r_{f}', waterfall_side(f, 'right', ramp=LAVA), 16, 16, trim=False)
    for k, cv in foam_edges().items():
        at.add(k, cv, 16, 8, trim=False)
    for nm, rp in (('grass', GRASS), ('jungle_grass', JGRASS), ('sand', SAND), ('snow', SNOW), ('dry_grass', DRYGRASS), ('marsh', MOSS)):
        fn = tex_sand if nm == 'sand' else tex_snow if nm == 'snow' else (lambda f, u, h, s: tex_grass_top(u, h, s))
        for k, cv in edge_overlays(nm, rp, fn).items():
            at.add(k, cv, 16, 8, trim=False)
    # selection cursor, crack stages, cut-away cap
    sel = Canvas(32, 32)
    for y in range(32):
        for x in range(32):
            face, u, h = face_of(x, y)
            if face == 'top' and (u < 0.06 or u > 0.94 or h < 0.06 or h > 0.94):
                sel.px(x, y, hexc('#ffe880'))
            elif face in ('left', 'right') and (u < 0.07 or u > 0.93 or h > 0.94):
                sel.px(x, y, hexc('#ffd040'), 200)
    at.add('select', sel, 16, 16, trim=False)
    for stage in range(4):
        cv = Canvas(32, 32)
        for y in range(32):
            for x in range(32):
                face, u, h = face_of(x, y)
                if face is None:
                    continue
                n = vnoise(u + (0 if face == 'top' else 2), h, 6, 77)
                if abs(n - 0.5) < 0.03 + stage * 0.025 and rnd(3, x, y) < 0.3 + stage * 0.2:
                    cv.px(x, y, INK, 200)
        at.add(f'crack_{stage}', cv, 16, 16, trim=False)
    cap = Canvas(32, 16)
    for y in range(16):
        for x in range(32):
            face, u, v = face_of(x, y)
            if face == 'top':
                cap.px(x, y, hexc('#140e16') if not (u < 0.05 or v < 0.05) else hexc('#2a1e2c'))
    at.add('cap', cap, 16, 8, trim=False)
    n, H = at.save(f'{OUT}/terrain.png', f'{OUT}/terrain.json')
    print(f'terrain: {n} sprites, atlas 1024x{H}')

if __name__ == '__main__':
    main()
