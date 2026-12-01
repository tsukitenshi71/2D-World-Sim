"""16x16 item icons (shown at x3 in the UI) + UI frames -> public/assets/icons.png/json."""
import json, math, re, sys, os
from px import Canvas, Atlas, hexc, rnd, INK
from terrain import R, BLOCKS as TB, make_block, face_of, q as tq
from flora import clump, q

OUT = sys.argv[1] if len(sys.argv) > 1 else 'public/assets'
ROOT = os.path.join(os.path.dirname(__file__), '..')

WOOD = R('#2a160e', '#4a2a16', '#6c4222', '#8e5c30', '#b07a42', '#cc9a5c')
STONE = R('#2e2232', '#3f3040', '#544250', '#6c5862', '#8a7478', '#a89090', '#c4b0a8')
FLINT = R('#1a1820', '#2e2a36', '#4a4458', '#6e6880', '#9a94b0')
BONE = R('#5a4a3a', '#8a7860', '#b4a488', '#d8ccb0', '#f2ead4')
HIDE = R('#3a2010', '#5e3820', '#84542e', '#a87240', '#c89458', '#e4b878')
LEAF = R('#173d22', '#1f5228', '#2b6a2e', '#3c8434', '#549e3a', '#74b844', '#9ad052')
RED = R('#4a0810', '#7a1020', '#c02838', '#f04a50', '#ff8a80')
ORANGE = R('#4a1a04', '#7a3a08', '#c06810', '#f0a020', '#ffd070')
GOLD = R('#4d2f0e', '#8a5a16', '#c48c22', '#e8c04e', '#fff0a0')
BLUE = R('#0e2a6a', '#1a4a9a', '#2a7ad0', '#5ad0ff', '#c0f4ff')
PURPLE = R('#1a0e2a', '#3a1e5a', '#6a3a9a', '#a070c8', '#d8b0f0')
MEAT = R('#3a0a0a', '#7a1a1a', '#b03030', '#d86060', '#f0a0a0')
COOK = R('#2a1208', '#5a2a10', '#8a4a20', '#b87038', '#e0a060')
TEAL = R('#04302a', '#0e5a4a', '#1e8a70', '#40c0a0', '#a0f0d8')
GREY = R('#22262e', '#343a44', '#4d5561', '#727c88', '#a0aab4')

def cv():
    return Canvas(16, 16)

def stick(c, x0, y0, x1, y1, ramp=WOOD, w=1):
    c.line(x0, y0, x1, y1, ramp[3], w)
    c.line(x0 - 0.5, y0 - 0.5, x1 - 0.5, y1 - 0.5, ramp[4], 1)

def blob(c, x, y, rx, ry, ramp, seed=1, rough=0.15):
    clump(c, x, y, rx, ry, ramp, seed, rough=rough)

def done(c):
    c.outline(INK)
    return c

# ---------------------------------------------------------------- shapes
def tool(head_ramp, kind):
    c = cv()
    stick(c, 3, 13, 11, 5)
    if kind == 'pick':
        c.line(6, 3, 13, 9, head_ramp[2], 2); c.line(6, 2, 13, 8, head_ramp[3]); c.px(6, 2, head_ramp[4])
    elif kind == 'axe':
        c.polygon([(9, 3), (14, 2), (14, 8), (10, 7)], fn=lambda x, y: head_ramp[3 - (x > 12)]); c.line(10, 3, 13, 3, head_ramp[4])
    elif kind == 'shovel':
        c.ellipse(11.5, 4.5, 2.6, 3.4, None, fn=lambda x, y, a, b: head_ramp[3 - int(a > 0.2)])
    elif kind == 'hoe':
        c.polygon([(10, 3), (14, 4), (13, 6), (10, 5)], fn=lambda x, y: head_ramp[3])
    elif kind == 'hammer':
        c.rect(9, 2, 14, 6, head_ramp[3]); c.rect(9, 2, 14, 2, head_ramp[4]); c.rect(9, 6, 14, 6, head_ramp[2])
    elif kind == 'rod':
        c = cv(); c.line(2, 14, 13, 2, WOOD[4]); c.line(13, 2, 14, 9, hexc('#e8e8f0')); c.px(14, 10, RED[3])
    return done(c)

def weapon(kind, ramp):
    c = cv()
    if kind == 'club':
        c.line(3, 13, 9, 7, WOOD[3], 2); blob(c, 11, 5, 3.5, 3, WOOD, 3, 0.3)
    elif kind == 'spear':
        stick(c, 2, 14, 11, 5); c.polygon([(10, 6), (14, 1), (13, 6)], fn=lambda x, y: ramp[3]); c.px(13, 2, ramp[4])
    elif kind == 'blade':
        c.line(3, 13, 6, 10, HIDE[2], 2); c.polygon([(5, 9), (13, 1), (14, 2), (7, 11)], fn=lambda x, y: ramp[3 if x + y < 15 else 2]); c.line(6, 9, 13, 2, ramp[4])
    elif kind == 'sling':
        c.line(2, 2, 7, 10, HIDE[3]); c.line(13, 2, 9, 10, HIDE[3]); blob(c, 8, 11, 3, 2.2, HIDE, 2); blob(c, 8, 10, 1.5, 1.2, STONE, 3)
    elif kind == 'bow':
        for i in range(12):
            a = -1.1 + i / 11 * 2.2
            c.px(round(5 + math.cos(a) * 7), round(8 + math.sin(a) * 6.5), WOOD[4] if i % 3 else WOOD[2])
        c.line(9, 2, 9, 14, hexc('#e8e0d0'))
    elif kind == 'dagger':
        c.line(3, 13, 6, 10, HIDE[2], 2); c.polygon([(6, 9), (12, 3), (11, 7)], fn=lambda x, y: BONE[4 - (x > 9)])
    elif kind == 'maul':
        stick(c, 3, 14, 9, 7); c.polygon([(7, 6), (10, 1), (15, 4), (12, 9)], fn=lambda x, y: BONE[3 + (y < 4)]); c.line(9, 2, 14, 4, BONE[4])
    elif kind == 'glaive':
        stick(c, 2, 14, 10, 6); c.polygon([(9, 6), (11, 1), (15, 3), (12, 8)], fn=lambda x, y: PURPLE[2 + (x + y < 14)])
    elif kind == 'cleaver':
        c.line(3, 13, 6, 10, HIDE[2], 2); c.polygon([(5, 9), (8, 2), (15, 4), (11, 11)], fn=lambda x, y: ORANGE[2] if (x + y) % 4 == 0 else GREY[3 + (y < 5)])
    elif kind == 'atlatl':
        stick(c, 2, 13, 13, 4); c.line(4, 12, 15, 1, BLUE[3]); c.px(15, 1, BLUE[4]); c.px(5, 10, hexc('#e8e8f0'))
    elif kind == 'ammo':
        for k in range(3):
            c.line(3 + k * 3, 13, 9 + k * 3, 3, WOOD[3]); c.px(9 + k * 3, 2, ramp[3]); c.px(3 + k * 3, 13, RED[3])
    return done(c)

def armor(slot, ramp):
    c = cv()
    if slot == 'head':
        c.ellipse(8, 9, 6, 5, None, fn=lambda x, y, a, b: ramp[3 - int(a > 0.3) - int(b > 0.3)])
        c.rect(2, 10, 13, 11, ramp[1])
    elif slot == 'body':
        c.polygon([(3, 3), (6, 2), (10, 2), (13, 3), (14, 8), (12, 8), (12, 14), (4, 14), (4, 8), (2, 8)], fn=lambda x, y: ramp[3 - int(x > 9)])
        c.line(6, 3, 8, 6, ramp[1]); c.line(10, 3, 8, 6, ramp[1])
    elif slot == 'legs':
        c.polygon([(4, 2), (12, 2), (13, 14), (9, 14), (8, 7), (7, 14), (3, 14)], fn=lambda x, y: ramp[3 - int(x > 8)])
    elif slot == 'shield':
        c.ellipse(8, 8, 6, 6.5, None, fn=lambda x, y, a, b: ramp[3 - int(a + b > 0.4)]); c.ellipse(8, 8, 2, 2, None, fn=lambda x, y, a, b: BONE[3])
    elif slot == 'cloak':
        c.polygon([(5, 2), (11, 2), (14, 14), (8, 12), (2, 14)], fn=lambda x, y: ramp[2 + ((x + y) % 3 == 0)])
    elif slot == 'charm':
        c.line(4, 2, 8, 7, HIDE[3]); c.line(12, 2, 8, 7, HIDE[3]); c.ellipse(8, 10, 3.5, 4, None, fn=lambda x, y, a, b: ramp[3 - int(a + b > 0.3)]); c.px(7, 9, ramp[4])
    return done(c)

def food(kind):
    c = cv()
    if kind in ('berries', 'seed_berry'):
        for (x, y) in ((6, 9), (10, 9), (8, 6), (8, 11), (11, 12)):
            c.ellipse(x, y, 2.2, 2.2, None, fn=lambda X, Y, a, b: RED[3 - int(a + b > 0.3)]); c.px(x - 1, y - 1, RED[4])
        c.line(8, 2, 8, 5, LEAF[3])
    elif kind == 'coconut':
        c.ellipse(8, 9, 5.5, 5, None, fn=lambda x, y, a, b: COOK[2 - int(a + b > 0.4)]); c.px(6, 7, COOK[0]); c.px(8, 6, COOK[0])
    elif kind in ('raw_meat', 'cooked_meat'):
        r = MEAT if kind == 'raw_meat' else COOK
        c.ellipse(9, 8, 5, 4, None, fn=lambda x, y, a, b: r[3 - int(a + b > 0.3)]); c.line(2, 13, 6, 10, BONE[4], 2)
    elif kind in ('raw_fish', 'cooked_fish'):
        r = BLUE if kind == 'raw_fish' else COOK
        c.ellipse(8, 8, 5, 2.6, None, fn=lambda x, y, a, b: r[3 - int(b > 0.2)]); c.polygon([(12, 8), (15, 5), (15, 11)], fn=lambda x, y: r[2]); c.px(5, 7, INK)
    elif kind in ('grain', 'seed_grain', 'bread'):
        if kind == 'bread':
            c.ellipse(8, 9, 6, 3.5, None, fn=lambda x, y, a, b: COOK[3 - int(b > 0)]); c.line(5, 8, 7, 7, COOK[4]); c.line(9, 8, 11, 7, COOK[4])
        else:
            for k in range(3):
                c.line(5 + k * 3, 14, 6 + k * 3, 4, LEAF[4] if kind == 'seed_grain' else GOLD[2])
                for j in range(4):
                    c.px(6 + k * 3, 4 + j, GOLD[3]); c.px(7 + k * 3, 5 + j, GOLD[4])
    elif kind in ('tuber', 'baked_tuber', 'seed_tuber', 'cycad_seed'):
        r = COOK if kind == 'baked_tuber' else HIDE
        c.ellipse(8, 9, 5, 4, None, fn=lambda x, y, a, b: r[3 - int(a + b > 0.3)]); c.line(8, 4, 9, 2, LEAF[4])
    elif kind in ('gourd', 'seed_gourd'):
        c.ellipse(8, 10, 5, 4.5, None, fn=lambda x, y, a, b: ORANGE[3 - int(a + b > 0.3)]); c.line(8, 5, 9, 2, LEAF[3])
    elif kind == 'stew':
        c.ellipse(8, 10, 6, 4, None, fn=lambda x, y, a, b: R('#3a1a12', '#5a2a1c', '#9a4e32')[1 + int(b < 0)]); c.ellipse(8, 8, 5, 1.6, None, fn=lambda x, y, a, b: COOK[3]); c.px(6, 4, hexc('#e8e8f0')); c.px(9, 3, hexc('#e8e8f0'))
    elif kind in ('healing_herb', 'seed_herb'):
        for k in range(4):
            c.line(8, 14, 4 + k * 3, 5 + (k % 2) * 2, TEAL[3]); c.px(4 + k * 3, 4 + (k % 2) * 2, hexc('#f0f0ff'))
    elif kind == 'poultice':
        c.ellipse(8, 9, 5, 4, None, fn=lambda x, y, a, b: TEAL[2 + int(a + b < 0)]); c.line(4, 7, 12, 7, HIDE[3])
    elif kind == 'water_skin':
        c.ellipse(8, 9, 5, 5, None, fn=lambda x, y, a, b: HIDE[3 - int(a + b > 0.3)]); c.rect(7, 2, 9, 4, HIDE[1]); c.px(6, 8, BLUE[3])
    elif kind in ('egg', 'cooked_egg'):
        c.ellipse(8, 9, 4, 5, None, fn=lambda x, y, a, b: BONE[4 - int(a + b > 0.3)] if kind == 'egg' else GOLD[3])
    elif kind == 'berry_tart':
        c.ellipse(8, 10, 6, 3.5, None, fn=lambda x, y, a, b: COOK[3]); c.ellipse(8, 9, 4.5, 2, None, fn=lambda x, y, a, b: RED[3])
    elif kind == 'kibble':
        for (x, y) in ((5, 9), (9, 8), (11, 11), (7, 12), (8, 5)):
            c.rect(x, y, x + 2, y + 1, COOK[2 + (x % 2)])
    elif kind in ('mushroom',):
        c.rect(7, 8, 8, 13, BONE[3]); c.ellipse(8, 7, 5, 3, None, fn=lambda x, y, a, b: TEAL[3 - int(a + b > 0.3)])
    elif kind in ('pine_nut', 'ginkgo_nut'):
        for (x, y) in ((6, 8), (10, 8), (8, 11)):
            c.ellipse(x, y, 2.3, 2.8, None, fn=lambda X, Y, a, b: (GOLD if kind == 'ginkgo_nut' else HIDE)[3 - int(a + b > 0.2)])
    return done(c)

def material(kind):
    c = cv()
    if kind == 'wood':
        c.ellipse(8, 9, 6.5, 4, None, fn=lambda x, y, a, b: WOOD[2 + int(b < 0)]); c.ellipse(12, 9, 2.5, 3.6, None, fn=lambda x, y, a, b: HIDE[4 - int(abs(a) + abs(b) > 0.6)])
    elif kind == 'stick':
        stick(c, 2, 13, 13, 3)
    elif kind in ('fiber', 'rope', 'vine', 'reed'):
        col = LEAF if kind in ('fiber', 'vine') else GOLD if kind == 'reed' else HIDE
        for k in range(4):
            c.line(3 + k * 2, 14, 7 + k * 2, 2, col[2 + k % 3])
        if kind == 'rope':
            c = cv(); c.ellipse(8, 8, 6, 6, None, fn=lambda x, y, a, b: HIDE[3] if 0.35 < a * a + b * b else None and HIDE[1])
    elif kind in ('flint', 'stone', 'gravel', 'obsidian', 'coal', 'charcoal', 'snowball'):
        r = {'flint': FLINT, 'stone': STONE, 'gravel': STONE, 'obsidian': PURPLE, 'coal': R('#08080a', '#141418', '#24242a', '#3a3a44', '#5a5a66'),
             'charcoal': R('#08080a', '#1a1414', '#2a2020', '#3a2e2a', '#5a4a44'), 'snowball': R('#7a8cac', '#bccce0', '#d8e4f2', '#eef4fc', '#ffffff')}[kind]
        blob(c, 8, 9, 5.5, 4.5, r, len(kind), 0.25)
    elif kind in ('copper_ore', 'tin_ore', 'iron_ore', 'gold_ore', 'crystal', 'amber'):
        r = {'copper_ore': ORANGE, 'tin_ore': GREY, 'iron_ore': R('#3a1a10', '#6a3a2a', '#a05a40', '#d08a6a', '#f0c0a0'), 'gold_ore': GOLD, 'crystal': BLUE, 'amber': ORANGE}[kind]
        if kind == 'crystal':
            for (x, h) in ((5, 8), (8, 12), (11, 7)):
                c.polygon([(x - 1.5, 14), (x - 1.5, 14 - h + 2), (x, 14 - h), (x + 1.5, 14 - h + 2), (x + 1.5, 14)], fn=lambda X, Y: r[3 + (X < x)])
        elif kind == 'amber':
            c.ellipse(8, 8, 5, 5.5, None, fn=lambda x, y, a, b: r[3 - int(a + b > 0.3)]); c.px(7, 8, INK); c.px(8, 8, INK); c.px(6, 6, r[4])
        else:
            blob(c, 8, 9, 5.5, 4.5, STONE, 2, 0.25)
            for (x, y) in ((6, 8), (9, 10), (10, 7)):
                c.px(x, y, r[3]); c.px(x + 1, y, r[4]); c.px(x, y + 1, r[2])
    elif kind in ('copper_ingot', 'bronze_ingot'):
        r = ORANGE if kind == 'copper_ingot' else GOLD
        c.polygon([(2, 10), (6, 6), (14, 6), (10, 10)], fn=lambda x, y: r[4]); c.polygon([(2, 10), (10, 10), (10, 13), (2, 13)], fn=lambda x, y: r[2]); c.polygon([(10, 10), (14, 6), (14, 9), (10, 13)], fn=lambda x, y: r[1])
    elif kind in ('bone', 'fang', 'claw', 'horn'):
        if kind == 'bone':
            c.line(4, 12, 12, 4, BONE[3], 2); [c.ellipse(x, y, 1.8, 1.8, None, fn=lambda X, Y, a, b: BONE[4]) for (x, y) in ((3, 12), (5, 14), (12, 3), (14, 5))]
        else:
            c.polygon([(4, 14), (7, 13), (13, 2), (6, 9)] if kind != 'horn' else [(3, 14), (8, 14), (13, 2), (9, 4)], fn=lambda x, y: BONE[3 + int(x < 8)])
    elif kind in ('hide', 'leather', 'cloth', 'scale', 'feather', 'moss', 'petals', 'fern_frond', 'resin', 'clay_lump', 'cactus_flesh', 'thatch_bundle'):
        if kind == 'feather':
            c.line(3, 14, 12, 2, BONE[4]); [c.line(4 + k, 12 - k * 1.2, 9 + k, 11 - k * 1.3, RED[2 + k % 2]) for k in range(7)]
        elif kind == 'fern_frond':
            c.line(3, 14, 12, 2, LEAF[3]); [c.line(4 + k * 1.2, 12 - k * 1.4, 2 + k * 1.2, 9 - k * 1.4, LEAF[4]) for k in range(7)]; [c.line(4 + k * 1.2, 12 - k * 1.4, 7 + k * 1.2, 12 - k * 1.4, LEAF[2]) for k in range(7)]
        elif kind == 'scale':
            for (x, y) in ((6, 6), (10, 6), (8, 9), (6, 12), (10, 12)):
                c.ellipse(x, y, 2.5, 2.2, None, fn=lambda X, Y, a, b: TEAL[3 - int(b > 0)])
        else:
            r = {'hide': HIDE, 'leather': COOK, 'cloth': TEAL, 'moss': LEAF, 'petals': R('#7a2050', '#c03a7a', '#f070a8', '#ffc0dc', '#fff0f8'), 'resin': ORANGE,
                 'clay_lump': R('#3a1a12', '#7a3a26', '#9a4e32', '#b8663e', '#d0844e'), 'cactus_flesh': LEAF, 'thatch_bundle': GOLD}[kind]
            c.polygon([(3, 4), (12, 3), (14, 12), (5, 13), (2, 9)], fn=lambda x, y: r[2 + ((x * 3 + y) % 5 == 0) + (x < 7)])
    elif kind in ('ancient_brick', 'relic_shard', 'pottery'):
        if kind == 'relic_shard':
            c.polygon([(4, 13), (6, 3), (12, 5), (11, 13)], fn=lambda x, y: PURPLE[2 + (x < 8)]); c.px(8, 7, hexc('#e0c0ff')); c.px(9, 9, hexc('#e0c0ff'))
        elif kind == 'pottery':
            c.ellipse(8, 10, 5, 4.5, None, fn=lambda x, y, a, b: R('#3a1a12', '#7a3a26', '#9a4e32', '#b8663e', '#d0844e')[3 - int(a + b > 0.3)]); c.rect(6, 3, 10, 5, R('#7a3a26', '#9a4e32')[1])
        else:
            c.rect(3, 5, 13, 12, GREY[2]); c.rect(3, 5, 13, 6, GREY[3]); c.line(3, 9, 13, 9, GREY[0])
    elif kind.startswith('trophy') or kind == 'legend_heart':
        r = {'trophy_tyrant': BONE, 'trophy_matriarch': ORANGE, 'trophy_serpent': BLUE, 'legend_heart': RED}[kind]
        if kind == 'legend_heart':
            c.polygon([(8, 14), (2, 7), (4, 3), (8, 5), (12, 3), (14, 7)], fn=lambda x, y: r[3 + int(x < 7 and y < 8)]); c.px(5, 5, GOLD[4])
        else:
            c.polygon([(4, 14), (8, 1), (12, 14)], fn=lambda x, y: r[3 + int(x < 8)]); c.line(4, 14, 12, 14, GOLD[3])
    return done(c)

def mini_block(name):
    """Small iso cube (16x16) sampling the block's texture functions."""
    nv, kw = TB[name]
    big = make_block(name, 101 + len(name), **kw)
    c = cv()
    for y in range(16):
        for x in range(16):
            col = big.get(x * 2, y * 2) or big.get(x * 2 + 1, y * 2 + 1)
            if col:
                c.px(x, y, col)
    return done(c)

def placeable(name, props):
    """Downscaled prop sprite (nearest, max 16px) for station/furniture items."""
    c = cv()
    if name not in props:
        return None
    src = props[name]
    s = max(src.w, src.h) / 15
    for y in range(16):
        for x in range(16):
            sx, sy = int(x * s), int(y * s)
            col = src.get(sx, sy)
            if col and col != INK:
                c.px(x, y, col)
    return done(c)

def egg(ramp):
    c = cv(); c.ellipse(8, 9, 4.5, 5.5, None, fn=lambda x, y, a, b: ramp[3 - int(a + b > 0.3)])
    for (x, y) in ((6, 7), (9, 10), (10, 6)):
        c.px(x, y, ramp[1])
    return done(c)

def ui_frames(at):
    """9-slice panel frame (walnut + bronze trim), slot, bars."""
    f = Canvas(24, 24)
    for y in range(24):
        for x in range(24):
            e = min(x, y, 23 - x, 23 - y)
            if e == 0:
                f.px(x, y, INK)
            elif e == 1:
                f.px(x, y, hexc('#f0c860') if (x < 12 and y < 12) else hexc('#b07820'))
            elif e == 2:
                f.px(x, y, hexc('#8a5a16'))
            elif e == 3:
                f.px(x, y, hexc('#3a2418'))
            else:
                f.px(x, y, (36, 24, 20), 235)
    for (x, y) in ((2, 2), (21, 2), (2, 21), (21, 21)):
        f.px(x, y, hexc('#fff0a0'))
    at.add('ui_panel', f, 0, 0, trim=False)
    s = Canvas(20, 20)
    for y in range(20):
        for x in range(20):
            e = min(x, y, 19 - x, 19 - y)
            s.px(x, y, INK if e == 0 else hexc('#7a5020') if e == 1 and (x < 10 or y < 10) else hexc('#c89040') if e == 1 else (30, 20, 18), 255 if e < 2 else 220)
    at.add('ui_slot', s, 0, 0, trim=False)

def main():
    from content_ids import items  # generated list of item ids + kinds
    import props as P
    props = {}
    for n, fn in P.GEN.items():
        props[n] = fn()[0]
    at = Atlas(512)
    made = 0
    for it in items():
        iid, kind, extra = it['id'], it['kind'], it
        icon = None
        if kind == 'block' and iid in TB:
            icon = mini_block(iid)
        elif iid in ('farmland',):
            icon = mini_block(iid)
        elif kind == 'tool':
            t = extra['tool']; hr = ORANGE if 'copper' in iid else GOLD if 'bronze' in iid else BONE if 'shovel' in iid or 'hoe' in iid else FLINT
            icon = tool(hr, t)
        elif kind == 'weapon':
            m = {'club': 'club', 'flint_spear': 'spear', 'bone_blade': 'blade', 'sling': 'sling', 'short_bow': 'bow', 'fang_dagger': 'dagger', 'horn_maul': 'maul', 'obsidian_glaive': 'glaive', 'tyrant_cleaver': 'cleaver', 'storm_atlatl': 'atlatl', 'copper_spear': 'spear', 'bronze_sword': 'blade', 'bronze_axe': 'maul'}
            icon = weapon(m.get(iid, 'club'), BONE if iid == 'bone_blade' else ORANGE if 'copper' in iid else GOLD if 'bronze' in iid else FLINT)
        elif kind == 'ammo':
            icon = weapon('ammo', PURPLE if iid == 'dart' else FLINT)
        elif kind == 'armor':
            slot = extra['slot']
            r = {'copper': ORANGE, 'bronze': GOLD, 'hide': HIDE, 'bone': BONE, 'scale': TEAL, 'wood': WOOD, 'frill': ORANGE, 'feather': RED, 'amber': ORANGE, 'night': TEAL}[iid.split('_')[0]]
            icon = armor('cloak' if 'cloak' in iid else 'charm' if slot == 'trinket' else slot, r)
        elif kind in ('food', 'seed'):
            icon = food(iid)
        elif kind == 'egg':
            icon = egg({'egg_raptor': ORANGE, 'egg_trike': LEAF, 'egg_stego': GOLD, 'egg_ptero': PURPLE}[iid])
        elif kind == 'decor':
            n = extra.get('decor', '')
            icon = placeable(n, props) or (food('seed_herb') if n == 'sapling' else None)
        elif kind == 'misc':
            if iid.startswith('saddle'):
                icon = armor('body', HIDE)
            elif iid == 'treasure_map':
                c = cv(); c.polygon([(2, 3), (14, 2), (13, 13), (3, 14)], fn=lambda x, y: BONE[3 + ((x + y) % 7 == 0)]); c.line(4, 5, 10, 11, RED[2]); c.px(10, 11, RED[4]); c.px(11, 10, RED[4]); icon = done(c)
        if icon is None:
            icon = material(iid)
        if not icon.trim_box()[2] > 1:
            c = cv(); blob(c, 8, 8, 5, 5, GREY, 1); icon = done(c)
        at.add(iid, icon, 8, 8, trim=False)
        made += 1
    ui_frames(at)
    n, H = at.save(f'{OUT}/icons.png', f'{OUT}/icons.json')
    print(f'icons: {n} sprites ({made} items), atlas 512x{H}')

if __name__ == '__main__':
    main()
