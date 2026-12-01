"""Structures, furniture and stations -> public/assets/props.png/json. Anchor = centre of the base tile's top face.
Multi-tile structures (footprint 2-3) are drawn so their footprint diamond is centred on the anchor tile."""
import math, random, sys
from px import Canvas, Atlas, hexc, vnoise, fbm, rnd, INK
from terrain import R
from flora import clump, q, trunk, LEAF

OUT = sys.argv[1] if len(sys.argv) > 1 else 'public/assets'
WOOD = R('#1e100a', '#3a2214', '#583420', '#764a2c', '#94643c', '#b2804e', '#cca06a')
DWOOD = R('#140a08', '#2a1810', '#422618', '#5c3822', '#784c2e')
THATCH = R('#2a1c0c', '#4a3416', '#6c4e1e', '#8e6a2a', '#b08a3a', '#cca850', '#e4c470')
HIDE = R('#2a160c', '#4e2c18', '#744426', '#9a6038', '#bc804e', '#d8a26c', '#ecc492')
BONE = R('#5a4a3a', '#8a7860', '#b4a488', '#d8ccb0', '#f2ead4')
STONE = R('#1f1724', '#2e2232', '#3f3040', '#544250', '#6c5862', '#8a7478', '#a89090')
OCHRE = R('#3a0c08', '#7a1a10', '#b02a18', '#d84a24', '#f07a3a')
CLAY = R('#3a1a12', '#5a2a1c', '#7a3a26', '#9a4e32', '#b8663e', '#d0844e')
RUIN = R('#2a2a30', '#3c3a42', '#504c56', '#666070', '#7e788a', '#9a94a4', '#b8b2c0')
MOSS = R('#1a2a1e', '#22402a', '#2e5a32', '#3e7a3a', '#56963e')
LX, LY = -0.62, -0.78

def iso_pt(cx, cy, u, v, h=0):
    """World-ish (u,v) in tiles relative to the anchor tile centre and height h (px) -> canvas pixel."""
    return cx + (u - v) * 16, cy + (u + v) * 8 - h

def post(cv, x, ybot, ytop, w=2, ramp=WOOD):
    for y in range(int(ytop), int(ybot) + 1):
        for k in range(w):
            cv.px(x + k, y, q(ramp, 0.65 - k * 0.35 / max(1, w - 1) + (rnd(3, x, y) - 0.5) * 0.15))
    cv.px(x, int(ytop), q(ramp, 0.85))

def beam(cv, x0, y0, x1, y1, ramp=WOOD, w=2):
    n = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
    for i in range(n + 1):
        t = i / n
        x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        for k in range(w):
            cv.px(round(x), round(y) + k, q(ramp, 0.7 - k * 0.3))

def lash(cv, x, y):
    cv.px(x, y, q(THATCH, 0.9)); cv.px(x + 1, y + 1, q(THATCH, 0.6))

def shade_poly(cv, pts, ramp, base, grad=0.0, tex=None, seed=1):
    ys = [p[1] for p in pts]; y0, y1 = min(ys), max(ys)
    def fn(x, y):
        v = base + (y - y0) / max(1, y1 - y0) * grad
        if tex:
            v += tex(x, y)
        return q(ramp, v)
    cv.polygon(pts, fn=fn)

def thatch_tex(seed):
    """Bundled straw: rows of short diagonal strands with a dark gap under each row."""
    def f(x, y):
        row = (y + int(vnoise(x * 0.15, 0, 1, seed) * 3)) // 4
        local = (y + int(vnoise(x * 0.15, 0, 1, seed) * 3)) % 4
        strand = ((x + row * 2 + y) % 3 == 0)
        v = (0.1 if strand else -0.02) + (rnd(seed, x // 2, row) - 0.5) * 0.14
        if local == 3:
            v -= 0.28
        elif local == 0:
            v += 0.08
        return v
    return f

def ground_shadow(cv, cx, cy, rx, ry):
    for y in range(int(cy - ry), int(cy + ry) + 1):
        for x in range(int(cx - rx), int(cx + rx) + 1):
            if ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1 and not cv.opaque(x, y):
                cv.px(x, y, (27, 18, 32), 90)

# ---------------------------------------------------------------------- dwellings
def hut(seed=1):
    """Hide tent (2x2): crossed poles, stitched hide panels lit from the upper left, an open glowing doorway,
    ochre paint, a fringe of fur at the hem and bone charms."""
    random.seed(seed); W, H = 72, 82; cv = Canvas(W, H); cx, cy = 36, 70
    ground_shadow(cv, cx + 3, cy, 30, 12)
    apex = (cx + 1, 12)
    base = [iso_pt(cx, cy, u, v) for u, v in ((-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0))]
    # back poles poking above the apex
    for k in (-1, 0, 1):
        cv.line(apex[0] + k * 2, apex[1] + 2, apex[0] + k * 6 - 1, apex[1] - 9, q(DWOOD, 0.55 + k * 0.1), w=1)
    # two visible faces: left (lit) and right (shade); panels with seams
    faces = [(base[3], base[2], 0.68, -0.012), (base[2], base[1], 0.38, 0.0)]
    for (a, b, lv, grad) in faces:
        def fn(x, y, a=a, b=b, lv=lv):
            t = (y - apex[1]) / max(1, a[1] - apex[1])
            v = lv + (1 - t) * 0.12 + (rnd(seed, x, y) - 0.5) * 0.06
            # vertical panel seams radiating from the apex
            ang = math.atan2(x - apex[0], y - apex[1])
            if abs((ang * 9) % 1 - 0.5) < 0.05:
                v -= 0.22
            if (y + x // 3) % 7 == 0 and abs((ang * 9) % 1 - 0.5) < 0.12:
                v -= 0.12  # stitches
            return q(HIDE, v)
        cv.polygon([apex, a, b], fn=fn)
    # doorway on the lit face, warm interior glow
    dl = iso_pt(cx, cy, -0.35, 1.0); dr = iso_pt(cx, cy, 0.35, 1.0)
    dtop = (cx - 0, cy - 30)
    cv.polygon([dtop, dl, dr], fn=lambda x, y: hexc('#ffb860') if y > dl[1] - 6 and abs(x - (dl[0] + dr[0]) / 2) < 4 else hexc('#6a2a12') if y > dtop[1] + 10 else hexc('#2a120c'))
    # rolled-back flap
    cv.polygon([dtop, (dl[0] - 1, dl[1]), (dl[0] - 5, dl[1] - 2), (dtop[0] - 4, dtop[1] + 6)], fn=lambda x, y: q(HIDE, 0.82))
    # ochre sun painting and handprints
    sx, sy = iso_pt(cx, cy, 0.55, 0.2, 26)
    cv.ellipse(sx, sy, 3.5, 3.5, None, fn=lambda x, y, a, b: OCHRE[3] if a * a + b * b < 0.5 else OCHRE[1])
    for k in range(8):
        a = k / 8 * math.pi * 2
        cv.px(round(sx + math.cos(a) * 5.5), round(sy + math.sin(a) * 5.5), OCHRE[2])
    for (ox, oy) in ((0, 0), (1, 0), (0, 1), (1, 1), (-1, -1), (0, -2), (1, -2), (2, -1)):
        cv.px(cx - 13 + ox, cy - 16 + oy, OCHRE[3])
    # fur hem
    for i in range(80):
        t = i / 80
        p0, p1 = (base[3], base[2]) if t < 0.5 else (base[2], base[1])
        tt = (t * 2) % 1
        x, y = p0[0] + (p1[0] - p0[0]) * tt, p0[1] + (p1[1] - p0[1]) * tt
        if abs(x - (dl[0] + dr[0]) / 2) < 6 and y > cy - 4:
            continue
        for k in range(random.randint(1, 3)):
            cv.px(round(x), round(y) - k, q(R('#1a1210', '#3a2a22', '#5a4434', '#7a604a'), 0.3 + k * 0.25))
    # bone charms hanging from the apex
    for k, (ox, ln) in enumerate(((-6, 12), (5, 16))):
        x0, y0 = apex[0] + ox // 3, apex[1] + 6
        cv.line(x0, y0, apex[0] + ox, y0 + ln, q(HIDE, 0.3))
        cv.ellipse(apex[0] + ox, y0 + ln + 2, 1.6, 2.2, None, fn=lambda x, y, a, b: q(BONE, 0.85 - b * 0.2))
    cv.outline(INK)
    return cv, cx, cy

def longhouse(seed=2):
    """3x3 long thatched hall on stilts with carved ridge beam and banners."""
    random.seed(seed); W, H = 110, 92; cv = Canvas(W, H); cx, cy = 55, 76
    ground_shadow(cv, cx + 3, cy, 44, 18)
    base = 10
    # deck
    pts = [iso_pt(cx, cy, u, v, base) for u, v in ((-1.4, -1.4), (1.4, -1.4), (1.4, 1.4), (-1.4, 1.4))]
    shade_poly(cv, pts, WOOD, 0.55, tex=lambda x, y: -0.25 if (x + y * 2) % 6 == 0 else (rnd(5, x, y) - 0.5) * 0.12)
    for u, v in ((1.4, -1.4), (1.4, 1.4), (-1.4, 1.4), (0, 1.4), (1.4, 0)):
        x, y = iso_pt(cx, cy, u, v, base); post(cv, int(x), int(y) + base, int(y), 2, DWOOD)
    # walls (front faces) — log walls
    def wall(a, b, h, ramp_base):
        (x0, y0), (x1, y1) = iso_pt(cx, cy, *a, base), iso_pt(cx, cy, *b, base)
        shade_poly(cv, [(x0, y0), (x1, y1), (x1, y1 - h), (x0, y0 - h)], WOOD, ramp_base,
                   tex=lambda x, y: (-0.3 if (y - x * ((y1 - y0) / max(1, x1 - x0))) % 5 < 1 else 0.05) + (rnd(9, x, y) - 0.5) * 0.1)
    wall((-1.2, 1.2), (1.2, 1.2), 16, 0.5)
    wall((1.2, 1.2), (1.2, -1.2), 16, 0.32)
    # door
    dx, dy = iso_pt(cx, cy, 0, 1.2, base)
    cv.polygon([(dx - 5, dy + 2), (dx - 5, dy - 12), (dx + 5, dy - 7), (dx + 5, dy + 6)], c=hexc('#140a0c'))
    # roof: two sloped thatch planes along x
    ridge_h = 44
    r0, r1 = iso_pt(cx, cy, -1.6, 0, base + ridge_h), iso_pt(cx, cy, 1.6, 0, base + ridge_h)
    e0, e1 = iso_pt(cx, cy, -1.7, 1.75, base + 12), iso_pt(cx, cy, 1.7, 1.75, base + 12)
    b0, b1 = iso_pt(cx, cy, -1.7, -1.75, base + 12), iso_pt(cx, cy, 1.7, -1.75, base + 12)
    shade_poly(cv, [r0, r1, b1, b0], THATCH, 0.62, -0.1, thatch_tex(seed))
    shade_poly(cv, [r0, r1, e1, e0], THATCH, 0.42, 0.12, thatch_tex(seed + 1))
    # gable end (right face) triangle
    shade_poly(cv, [r1, e1, b1], THATCH, 0.28, 0.0, thatch_tex(seed + 2))
    # ragged eaves
    for i in range(60):
        t = i / 60
        x, y = e0[0] + (e1[0] - e0[0]) * t, e0[1] + (e1[1] - e0[1]) * t
        for k in range(random.randint(1, 4)):
            cv.px(round(x), round(y) + k, q(THATCH, 0.25))
    # ridge beam with carved horns
    beam(cv, r0[0], r0[1] - 1, r1[0], r1[1] - 1, DWOOD, 2)
    for (x, y) in (r0, r1):
        cv.line(x, y, x - 4, y - 8, q(BONE, 0.85)); cv.line(x, y, x + 4, y - 8, q(BONE, 0.7))
    # banners hanging under eaves
    for t, col in ((0.3, OCHRE), (0.7, R('#0a2a2a', '#145048', '#1e7466', '#30988a'))):
        x, y = e0[0] + (e1[0] - e0[0]) * t, e0[1] + (e1[1] - e0[1]) * t
        cv.polygon([(x - 3, y), (x + 3, y + 3), (x + 3, y + 15), (x, y + 12), (x - 3, y + 13)], fn=lambda X, Y: q(col, 0.6 - (Y - y) * 0.02))
    cv.outline(INK)
    return cv, cx, cy

def watchtower(seed=3):
    random.seed(seed); W, H = 64, 112; cv = Canvas(W, H); cx, cy = 32, 100
    ground_shadow(cv, cx + 4, cy, 22, 9)
    top = 62
    legs = [(-0.8, -0.8), (0.8, -0.8), (0.8, 0.8), (-0.8, 0.8)]
    pts = {}
    for u, v in legs:
        bx, by = iso_pt(cx, cy, u, v)
        tx, ty = iso_pt(cx, cy, u * 0.75, v * 0.75, top)
        pts[(u, v)] = ((bx, by), (tx, ty))
    for key in [(-0.8, -0.8), (0.8, -0.8), (-0.8, 0.8)]:
        (bx, by), (tx, ty) = pts[key]; beam(cv, bx, by, tx, ty, DWOOD, 2)
    # cross bracing
    for a, b in (((-0.8, 0.8), (0.8, 0.8)), ((0.8, 0.8), (0.8, -0.8))):
        (b0, t0), (b1, t1) = pts[a], pts[b]
        beam(cv, b0[0], b0[1] - 8, t1[0], t1[1] + 22, WOOD, 1); beam(cv, b1[0], b1[1] - 8, t0[0], t0[1] + 22, WOOD, 1)
    (bx, by), (tx, ty) = pts[(0.8, 0.8)]; beam(cv, bx, by, tx, ty, WOOD, 3)
    # ladder
    lx, ly = iso_pt(cx, cy, 0.85, 0.1)
    for y in range(int(ly - top), int(ly), 4):
        cv.line(lx - 2, y, lx + 3, y + 1, q(WOOD, 0.75))
    beam(cv, lx - 3, ly, lx - 3, ly - top, WOOD, 1); beam(cv, lx + 3, ly, lx + 3, ly - top, WOOD, 1)
    # platform
    plat = [iso_pt(cx, cy, u, v, top) for u, v in ((-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0))]
    shade_poly(cv, plat, WOOD, 0.6, tex=lambda x, y: -0.25 if (x + y * 2) % 5 == 0 else 0)
    for a, b in ((plat[3], plat[2]), (plat[2], plat[1])):
        shade_poly(cv, [a, b, (b[0], b[1] + 4), (a[0], a[1] + 4)], WOOD, 0.35)
    # railing posts with stakes
    for u, v in ((-1, 1), (0, 1), (1, 1), (1, 0), (1, -1)):
        x, y = iso_pt(cx, cy, u, v, top)
        post(cv, int(x), int(y), int(y) - 9, 1, DWOOD)
    # roof (pyramid thatch)
    apex = iso_pt(cx, cy, 0, 0, top + 34)
    eav = [iso_pt(cx, cy, u, v, top + 14) for u, v in ((-1.25, -1.25), (1.25, -1.25), (1.25, 1.25), (-1.25, 1.25))]
    shade_poly(cv, [apex, eav[0], eav[1]], THATCH, 0.7, 0, thatch_tex(seed))
    shade_poly(cv, [apex, eav[3], eav[0]], THATCH, 0.62, 0, thatch_tex(seed + 1))
    shade_poly(cv, [apex, eav[2], eav[3]], THATCH, 0.45, 0.1, thatch_tex(seed + 2))
    shade_poly(cv, [apex, eav[1], eav[2]], THATCH, 0.3, 0.1, thatch_tex(seed + 3))
    for x0, y0 in (eav[3], eav[2]):
        pass
    for u, v in ((-1.25, 1.25), (1.25, 1.25), (1.25, -1.25)):
        x, y = iso_pt(cx, cy, u * 0.8, v * 0.8, top + 15); post(cv, int(x), int(y) + 14, int(y), 1, DWOOD)
    # torch on the platform
    tx, ty = iso_pt(cx, cy, 0.7, 0.9, top)
    cv.rect(tx, ty - 8, tx, ty, q(DWOOD, 0.5)); cv.px(tx, ty - 9, hexc('#ffc840')); cv.px(tx, ty - 10, hexc('#fff0a0'))
    cv.outline(INK)
    return cv, cx, cy

def totem(seed=4):
    random.seed(seed); cv = Canvas(30, 78); cx, cy = 15, 72
    ground_shadow(cv, cx + 3, cy, 10, 4)
    # stacked carved faces
    segs = [(cy, 18, 'face'), (cy - 18, 16, 'beak'), (cy - 34, 16, 'face2')]
    trunk(cv, cx, cy, cy - 50, 11, 9, WOOD, seed)
    for (yb, h, kind) in segs:
        for x in range(cx - 5, cx + 6):
            cv.px(x, int(yb - h), q(DWOOD, 0.3))
        if kind in ('face', 'face2'):
            for ex in (cx - 3, cx + 2):
                cv.rect(ex, yb - h + 5, ex + 1, yb - h + 6, hexc('#f0e0a0')); cv.px(ex + (0 if ex < cx else 1), yb - h + 6, INK)
            cv.rect(cx - 3, yb - h + 11, cx + 3, yb - h + 12, OCHRE[2]); cv.px(cx - 4, yb - h + 10, OCHRE[3]); cv.px(cx + 4, yb - h + 10, OCHRE[3])
        else:
            cv.polygon([(cx - 2, yb - h + 6), (cx + 2, yb - h + 6), (cx + 8, yb - h + 11), (cx, yb - h + 13)], fn=lambda x, y: q(OCHRE, 0.7 - (x - cx) * 0.04))
            cv.px(cx - 3, yb - h + 5, hexc('#ffe080')); cv.px(cx + 2, yb - h + 5, hexc('#ffe080'))
    # wings / top
    for k in (-1, 1):
        cv.polygon([(cx + k * 5, cy - 46), (cx + k * 14, cy - 54), (cx + k * 13, cy - 47), (cx + k * 6, cy - 42)], fn=lambda x, y: q(WOOD, 0.75 if k < 0 else 0.45))
    cv.ellipse(cx, cy - 54, 5, 4, None, fn=lambda x, y, a, b: q(HIDE, 0.7 - a * 0.3 - b * 0.2))
    for k in (-1, 0, 1):
        cv.line(cx + k * 3, cy - 57, cx + k * 6, cy - 65 - abs(k) * -2, q(R('#7a1020', '#c02838', '#f04a50', '#ff8a80'), 0.7))
    cv.px(cx, cy - 66, hexc('#ffe080'))
    cv.outline(INK)
    return cv, cx, cy - 2

# ---------------------------------------------------------------------- stations & furniture
def campfire(seed=5):
    cv = Canvas(30, 20); cx, cy = 15, 13
    for k in range(9):
        a = k / 9 * math.pi * 2
        clump(cv, cx + math.cos(a) * 8, cy + math.sin(a) * 4, 2.2, 1.6, STONE, seed + k, rough=0.1)
    for k in range(4):
        a = k / 4 * math.pi + 0.3
        cv.line(cx - math.cos(a) * 6, cy + 1 - math.sin(a) * 2, cx + math.cos(a) * 6, cy - 2 + math.sin(a) * 2, q(DWOOD, 0.5 + k * 0.08), w=2)
    cv.ellipse(cx, cy - 1, 4, 2, None, fn=lambda x, y, a, b: hexc('#ff9a20') if abs(a) < 0.5 else hexc('#c03a0a'))
    cv.outline(INK)
    return cv, cx, cy

def torch(seed=6):
    cv = Canvas(10, 30); cx, cy = 5, 27
    beam(cv, cx, cy, cx, cy - 18, DWOOD, 2)
    cv.rect(cx - 1, cy - 21, cx + 2, cy - 18, q(HIDE, 0.4)); lash(cv, cx, cy - 18)
    cv.outline(INK)
    return cv, cx, cy

def workbench(seed=7):
    cv = Canvas(40, 34); cx, cy = 20, 26
    ground_shadow(cv, cx + 2, cy, 16, 6)
    top = [iso_pt(cx, cy, u, v, 12) for u, v in ((-0.7, -0.45), (0.7, -0.45), (0.7, 0.45), (-0.7, 0.45))]
    for u, v in ((0.65, 0.4), (-0.65, 0.4), (0.65, -0.4)):
        x, y = iso_pt(cx, cy, u, v); post(cv, int(x), int(y), int(y) - 12, 2, DWOOD)
    shade_poly(cv, top, WOOD, 0.6, tex=lambda x, y: -0.25 if (x - y * 2) % 7 == 0 else (rnd(2, x, y) - 0.5) * 0.12)
    a, b, c = top[3], top[2], top[1]
    shade_poly(cv, [a, b, (b[0], b[1] + 3), (a[0], a[1] + 3)], WOOD, 0.4); shade_poly(cv, [b, c, (c[0], c[1] + 3), (b[0], b[1] + 3)], WOOD, 0.25)
    # tools on top: stone axe, flint pile, bone saw
    x, y = iso_pt(cx, cy, -0.2, 0, 12)
    cv.line(x - 6, y - 1, x + 2, y - 4, q(WOOD, 0.8)); clump(cv, x + 3, y - 5, 2.5, 1.8, STONE, 3, rough=0.1)
    clump(cv, x + 10, y + 2, 2.2, 1.3, R('#1a1820', '#2e2a36', '#4a4458', '#8a84a0'), 5, rough=0.2)
    cv.line(x - 8, y + 3, x - 2, y + 5, q(BONE, 0.85))
    cv.outline(INK)
    return cv, cx, cy

def kiln(seed=8):
    cv = Canvas(36, 40); cx, cy = 18, 32
    ground_shadow(cv, cx + 2, cy, 15, 6)
    for y in range(cy - 30, cy + 1):
        t = (cy - y) / 30
        rx = 13 * (1 - t * 0.45) if t < 0.85 else 5
        for x in range(int(cx - rx), int(cx + rx) + 1):
            dx = (x + 0.5 - cx) / rx
            v = 0.55 - dx * 0.35 + (rnd(8, x, y) - 0.5) * 0.2 - (0.2 if (y + (x % 3)) % 6 == 0 else 0)
            cv.px(x, y, q(CLAY, v))
    cv.ellipse(cx - 2, cy - 6, 5, 5, None, fn=lambda x, y, a, b: hexc('#ffc840') if a * a + b * b < 0.3 else hexc('#ea6a10') if a * a + b * b < 0.7 else hexc('#5a0e08'))
    cv.rect(cx - 7, cy - 2, cx + 3, cy, q(STONE, 0.4))
    cv.ellipse(cx, cy - 30, 3, 1.5, hexc('#2a1010'))
    cv.outline(INK)
    return cv, cx, cy

def tanning_rack(seed=9):
    cv = Canvas(38, 40); cx, cy = 19, 32
    for u in (-0.6, 0.6):
        x, y = iso_pt(cx, cy, u, 0); post(cv, int(x), int(y), int(y) - 26, 2, DWOOD)
    x0, y0 = iso_pt(cx, cy, -0.6, 0, 24); x1, y1 = iso_pt(cx, cy, 0.6, 0, 24)
    beam(cv, x0, y0, x1, y1, WOOD, 2)
    cv.polygon([(x0 + 3, y0 + 2), (x1 - 2, y1 + 2), (x1 - 3, y1 + 18), (x0 + 6, y0 + 20), (x0 + 2, y0 + 12)], fn=lambda x, y: q(HIDE, 0.75 - (y - y0) * 0.02 + (rnd(9, x, y) - 0.5) * 0.1))
    for k in range(4):
        lash(cv, int(x0 + 3 + k * (x1 - x0 - 5) / 3), int(y0 + 2 + k * (y1 - y0) / 3))
    cv.outline(INK)
    return cv, cx, cy

def loom(seed=10):
    cv = Canvas(36, 40); cx, cy = 18, 32
    for u in (-0.55, 0.55):
        x, y = iso_pt(cx, cy, u, 0); post(cv, int(x), int(y), int(y) - 26, 2, DWOOD)
    x0, y0 = iso_pt(cx, cy, -0.55, 0, 25); x1, y1 = iso_pt(cx, cy, 0.55, 0, 25)
    beam(cv, x0, y0, x1, y1, WOOD, 1); beam(cv, x0, y0 + 18, x1, y1 + 18, WOOD, 1)
    for i in range(int(x1 - x0) - 3):
        x = x0 + 2 + i
        y = y0 + 1 + (y1 - y0) * (i / max(1, (x1 - x0)))
        for j in range(16):
            cv.px(round(x), round(y) + j, q(R('#0a2a2a', '#145048', '#1e7466', '#30988a', '#5ac0b0') if j > 8 else OCHRE, 0.5 + (i % 2) * 0.2))
    cv.outline(INK)
    return cv, cx, cy

def chest(seed=11):
    cv = Canvas(30, 26); cx, cy = 15, 19
    ground_shadow(cv, cx + 2, cy, 12, 5)
    top = [iso_pt(cx, cy, u, v, 10) for u, v in ((-0.42, -0.3), (0.42, -0.3), (0.42, 0.3), (-0.42, 0.3))]
    a, b, c = top[3], top[2], top[1]
    shade_poly(cv, [a, b, (b[0], b[1] + 10), (a[0], a[1] + 10)], WOOD, 0.5, tex=lambda x, y: -0.3 if y % 4 == 0 else 0)
    shade_poly(cv, [b, c, (c[0], c[1] + 10), (b[0], b[1] + 10)], WOOD, 0.3, tex=lambda x, y: -0.3 if y % 4 == 0 else 0)
    shade_poly(cv, top, WOOD, 0.7)
    mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    cv.rect(mx - 1, my + 1, mx + 1, my + 4, q(BONE, 0.7))
    for (p0, p1) in ((a, b), (b, c)):
        cv.line(p0[0], p0[1] + 1, p1[0], p1[1] + 1, q(BONE, 0.5))
    cv.outline(INK)
    return cv, cx, cy

def bed(seed=12):
    cv = Canvas(40, 24); cx, cy = 20, 14
    pts = [iso_pt(cx, cy, u, v, 3) for u, v in ((-0.8, -0.4), (0.8, -0.4), (0.8, 0.4), (-0.8, 0.4))]
    shade_poly(cv, pts, THATCH, 0.6, tex=thatch_tex(4))
    fur = [iso_pt(cx, cy, u, v, 5) for u, v in ((-0.2, -0.38), (0.75, -0.38), (0.75, 0.38), (-0.2, 0.38))]
    shade_poly(cv, fur, HIDE, 0.6, tex=lambda x, y: (rnd(5, x, y) - 0.5) * 0.3)
    cv.ellipse(*iso_pt(cx, cy, -0.55, 0, 6), 4, 2.5, None, fn=lambda x, y, a, b: q(HIDE, 0.8 - b * 0.2))
    cv.outline(INK)
    return cv, cx, cy

def fence(seed=13):
    cv = Canvas(36, 30); cx, cy = 18, 22
    for t in (-0.45, 0, 0.45):
        x, y = iso_pt(cx, cy, t, 0); post(cv, int(x), int(y), int(y) - 16, 2, DWOOD)
        cv.px(int(x), int(y) - 17, q(DWOOD, 0.6))
    for h in (6, 12):
        x0, y0 = iso_pt(cx, cy, -0.5, 0, h); x1, y1 = iso_pt(cx, cy, 0.5, 0, h); beam(cv, x0, y0, x1, y1, WOOD, 2)
    cv.outline(INK)
    return cv, cx, cy

def banner(seed=14):
    cv = Canvas(22, 54); cx, cy = 8, 50
    beam(cv, cx, cy, cx, cy - 46, DWOOD, 2)
    beam(cv, cx - 1, cy - 44, cx + 12, cy - 44, DWOOD, 1)
    cv.polygon([(cx + 1, cy - 43), (cx + 12, cy - 43), (cx + 12, cy - 18), (cx + 6, cy - 22), (cx + 1, cy - 18)], fn=lambda x, y: q(HIDE, 0.75 - (x - cx) * 0.03 + (rnd(14, x, y) - 0.5) * 0.08))
    # painted dinosaur claw mark
    for k in range(3):
        cv.line(cx + 4 + k * 2, cy - 38, cx + 3 + k * 2, cy - 28, OCHRE[2])
    cv.outline(INK)
    return cv, cx, cy

def trough(seed=15):
    cv = Canvas(36, 20); cx, cy = 18, 13
    top = [iso_pt(cx, cy, u, v, 6) for u, v in ((-0.7, -0.25), (0.7, -0.25), (0.7, 0.25), (-0.7, 0.25))]
    a, b, c = top[3], top[2], top[1]
    shade_poly(cv, [a, b, (b[0], b[1] + 6), (a[0], a[1] + 6)], WOOD, 0.45)
    shade_poly(cv, [b, c, (c[0], c[1] + 6), (b[0], b[1] + 6)], WOOD, 0.28)
    shade_poly(cv, top, R('#2a4a20', '#3e6a28', '#5a8a34', '#7aa844'), 0.6, tex=lambda x, y: (rnd(4, x, y) - 0.5) * 0.4)
    cv.outline(INK)
    return cv, cx, cy

def crate(seed=16):
    cv, cx, cy = chest(seed)
    return cv, cx, cy

def stall(seed=17):
    random.seed(seed); cv = Canvas(64, 58); cx, cy = 32, 46
    ground_shadow(cv, cx + 2, cy, 26, 10)
    for u, v in ((-0.9, 0.6), (0.9, 0.6), (0.9, -0.6), (-0.9, -0.6)):
        x, y = iso_pt(cx, cy, u, v); post(cv, int(x), int(y), int(y) - 30, 2, DWOOD)
    counter = [iso_pt(cx, cy, u, v, 12) for u, v in ((-0.9, 0.3), (0.9, 0.3), (0.9, 0.65), (-0.9, 0.65))]
    shade_poly(cv, counter, WOOD, 0.6)
    a, b = counter[3], counter[2]
    shade_poly(cv, [a, b, (b[0], b[1] + 12), (a[0], a[1] + 12)], WOOD, 0.4)
    # goods
    for i, col in enumerate((R('#7a1020', '#c02838', '#f04a50'), R('#7a4a08', '#c08010', '#f0c030'), R('#2a4a20', '#3e6a28', '#5a8a34'))):
        x, y = iso_pt(cx, cy, -0.5 + i * 0.5, 0.45, 13)
        clump(cv, x, y - 2, 3, 2, col, i, rough=0.2)
    # striped awning
    aw = [iso_pt(cx, cy, u, v, h) for u, v, h in ((-1.1, -0.8, 34), (1.1, -0.8, 34), (1.1, 0.9, 26), (-1.1, 0.9, 26))]
    shade_poly(cv, aw, HIDE, 0.7, tex=lambda x, y: -0.35 if ((x - y * 2) // 5) % 2 == 0 else 0)
    cv.outline(INK)
    return cv, cx, cy

def ruin_pillar(seed=18):
    random.seed(seed); cv = Canvas(30, 70); cx, cy = 15, 64
    h = 46 if seed % 2 else 34
    for y in range(cy - h, cy + 1):
        for x in range(cx - 7, cx + 8):
            dx = (x + 0.5 - cx) / 7
            v = 0.55 - dx * 0.35 + (rnd(seed, x, y) - 0.5) * 0.18 - (0.3 if (y - cy) % 9 == 0 else 0)
            if y < cy - h + 6 and rnd(seed, x, y // 3) < 0.4:
                continue  # broken top
            cv.px(x, y, q(RUIN, v))
    cv.rect(cx - 9, cy - 3, cx + 9, cy, q(RUIN, 0.35))
    for i in range(14):  # moss + vines
        x, y = random.randint(cx - 7, cx + 7), random.randint(cy - h, cy)
        if cv.opaque(x, y):
            cv.px(x, y, q(MOSS, 0.6)); cv.px(x, y + 1, q(MOSS, 0.4))
    for k in range(10):  # glyphs
        cv.px(cx - 3 + (k % 4) * 2, cy - h + 14 + (k // 4) * 4, hexc('#a080ff') if seed % 2 else q(RUIN, 0.2))
    cv.outline(INK)
    return cv, cx, cy - 1

def ruin_altar(seed=19):
    cv = Canvas(40, 34); cx, cy = 20, 26
    top = [iso_pt(cx, cy, u, v, 10) for u, v in ((-0.6, -0.6), (0.6, -0.6), (0.6, 0.6), (-0.6, 0.6))]
    a, b, c = top[3], top[2], top[1]
    shade_poly(cv, [a, b, (b[0], b[1] + 10), (a[0], a[1] + 10)], RUIN, 0.45, tex=lambda x, y: (rnd(1, x, y) - 0.5) * 0.2)
    shade_poly(cv, [b, c, (c[0], c[1] + 10), (b[0], b[1] + 10)], RUIN, 0.3, tex=lambda x, y: (rnd(2, x, y) - 0.5) * 0.2)
    shade_poly(cv, top, RUIN, 0.65)
    x, y = iso_pt(cx, cy, 0, 0, 10)
    for k in range(6):
        cv.px(x - 5 + k * 2, y, hexc('#a080ff'))
    cv.ellipse(x, y - 6, 3, 4, None, fn=lambda X, Y, a2, b2: q(R('#3a1a6a', '#6a2aa8', '#a050e0', '#d8a0ff', '#f4e0ff'), 0.9 - a2 * 0.3 - b2 * 0.3))
    cv.outline(INK)
    return cv, cx, cy

def dungeon_gate(seed=20):
    cv = Canvas(52, 60); cx, cy = 26, 52
    for k in (-1, 1):
        for y in range(cy - 40, cy + 1):
            for x in range(cx + k * 14 - 5, cx + k * 14 + 5):
                cv.px(x, y, q(RUIN, 0.55 - (x - (cx + k * 14)) * 0.05 + (rnd(seed, x, y) - 0.5) * 0.2 - (0.3 if (y - cy) % 8 == 0 else 0)))
    for x in range(cx - 20, cx + 21):
        for y in range(cy - 46, cy - 38):
            cv.px(x, y, q(RUIN, 0.65 - (y - cy + 46) * 0.04 + (rnd(seed, x, y) - 0.5) * 0.2))
    cv.polygon([(cx - 9, cy), (cx - 9, cy - 30), (cx, cy - 37), (cx + 9, cy - 30), (cx + 9, cy)], fn=lambda x, y: hexc('#120818') if rnd(1, x, y) > 0.05 else hexc('#c060ff'))
    for k in range(5):
        cv.px(cx - 4 + k * 2, cy - 42, hexc('#c060ff'))
    clump(cv, cx - 16, cy - 47, 5, 3, MOSS, 2)
    cv.outline(INK)
    return cv, cx, cy

def ladder(seed=21):
    cv = Canvas(18, 36); cx, cy = 9, 32
    beam(cv, cx - 5, cy, cx - 4, cy - 30, WOOD, 1); beam(cv, cx + 4, cy, cx + 5, cy - 30, WOOD, 1)
    for y in range(cy - 27, cy, 5):
        cv.line(cx - 4, y, cx + 4, y - 1, q(WOOD, 0.7))
    cv.outline(INK)
    return cv, cx, cy

def stairs(seed=22):
    cv = Canvas(34, 30); cx, cy = 17, 22
    for i in range(3):
        h = 5 + i * 5
        top = [iso_pt(cx, cy, u, v, h) for u, v in ((-0.5, -0.5 + i * 0.33), (0.5, -0.5 + i * 0.33), (0.5, -0.17 + i * 0.33), (-0.5, -0.17 + i * 0.33))]
        shade_poly(cv, top, WOOD, 0.65)
    cv.outline(INK)
    return cv, cx, cy

GEN = {'hut': hut, 'longhouse': longhouse, 'watchtower': watchtower, 'totem': totem, 'campfire': campfire, 'torch': torch, 'workbench': workbench,
       'kiln': kiln, 'tanning_rack': tanning_rack, 'loom': loom, 'chest': chest, 'bed': bed, 'fence': fence, 'banner': banner, 'pen_trough': trough,
       'crate': crate, 'stall': stall, 'ruin_altar': ruin_altar, 'dungeon_gate': dungeon_gate, 'ladder': ladder, 'stairs': stairs}

def main():
    at = Atlas(1024)
    for name, fn in GEN.items():
        cv, ax, ay = fn()
        at.add(f'{name}_0', cv, ax, ay)
    for i in range(2):
        cv, ax, ay = ruin_pillar(18 + i)
        at.add(f'ruin_pillar_{i}', cv, ax, ay)
    n, H = at.save(f'{OUT}/props.png', f'{OUT}/props.json')
    print(f'props: {n} sprites, atlas 1024x{H}')

if __name__ == '__main__':
    main()
