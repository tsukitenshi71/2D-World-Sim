"""Plants, trees, rocks and crops -> public/assets/flora.png/json. Anchor = tile centre on the ground."""
import math, random, sys
from px import Canvas, Atlas, hexc, vnoise, fbm, rnd, shade, INK
from terrain import R

OUT = sys.argv[1] if len(sys.argv) > 1 else 'public/assets'
LX, LY = -0.62, -0.78  # light direction (upper-left)

LEAF = R('#0f2a1c', '#173d22', '#1f5228', '#2b6a2e', '#3c8434', '#549e3a', '#74b844', '#9ad052', '#c4e470')
JLEAF = R('#0c2620', '#123a26', '#18502c', '#216a30', '#2e8436', '#43a03c', '#66ba46', '#94d454')
PALMLEAF = R('#173418', '#20481e', '#2c6024', '#3c7a2a', '#529432', '#70ae3a', '#98c84a')
PINE = R('#0c1e1e', '#122c28', '#1a3c32', '#244e3a', '#306244', '#40784e', '#58905a')
GINKGO = R('#2a3a14', '#3e5218', '#566c1e', '#728a26', '#92a630', '#b4c040', '#d8dc5a')
FERN = R('#123218', '#1a4820', '#246028', '#30782e', '#429236', '#5aac3e', '#82c84c')
BARK = R('#1e120e', '#2e1c14', '#42281a', '#5a3822', '#74482c', '#8e5c38')
PBARK = R('#2a1c14', '#423020', '#5c442c', '#7a5c3a', '#987650', '#b89468')
GRASSR = R('#1e4424', '#2a5e2a', '#3a7a30', '#529638', '#72b240', '#98cc52', '#c0e070')
STONE = R('#1f1724', '#2e2232', '#3f3040', '#544250', '#6c5862', '#8a7478', '#a89090', '#c4b0a8')
BONE = R('#5a4a3a', '#8a7860', '#b4a488', '#d8ccb0', '#f2ead4')
SNOWR = R('#7a8cac', '#9aacc8', '#bccce0', '#d8e4f2', '#eef4fc', '#ffffff')
CACT = R('#163a20', '#205028', '#2c6a30', '#3e863a', '#56a246', '#7cbc58')
FLOWERS = [R('#7a1020', '#c02838', '#f04a50', '#ff8a80'), R('#7a4a08', '#c08010', '#f0c030', '#fff080'),
           R('#3a1a6a', '#6a2aa8', '#a050e0', '#d8a0ff'), R('#7a2a08', '#c05010', '#f08a30', '#ffc070'),
           R('#2a3a8a', '#3a62c8', '#60a0f0', '#b0dcff'), R('#7a2050', '#c03a7a', '#f070a8', '#ffc0dc')]

def q(ramp, v):
    return ramp[max(0, min(len(ramp) - 1, int(round(v * (len(ramp) - 1)))))]

def lit(dx, dy):
    """Sphere-ish lighting from a local offset in [-1,1]."""
    dz = math.sqrt(max(0, 1 - dx * dx - dy * dy))
    return max(0, -(dx * LX + dy * LY) * 0.7 + dz * 0.55)

def clump(cv, cx, cy, rx, ry, ramp, seed, bias=0.0, rough=0.35):
    """A shaded foliage clump with a ragged edge and leaf speckles."""
    for y in range(int(cy - ry - 2), int(cy + ry + 3)):
        for x in range(int(cx - rx - 2), int(cx + rx + 3)):
            dx, dy = (x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry
            d = math.hypot(dx, dy)
            edge = 1 + (vnoise(x * 0.31, y * 0.31, 1, seed) - 0.5) * rough * 2
            if d > edge:
                continue
            v = lit(max(-1, min(1, dx)), max(-1, min(1, dy))) * 0.85 + bias
            n = rnd(seed, x, y)
            if n < 0.12:
                v += 0.18  # leaf glint
            elif n > 0.9:
                v -= 0.2
            if d > edge - 0.14 and dy > -0.2:
                v -= 0.15  # rim shadow under
            cv.px(x, y, q(ramp, v))

def trunk(cv, x0, ybot, ytop, w0, w1, ramp, seed, lean=0.0, rings=False):
    for y in range(int(ytop), int(ybot) + 1):
        t = (ybot - y) / max(1, ybot - ytop)
        w = w0 + (w1 - w0) * t
        cx = x0 + lean * t * t
        for x in range(int(cx - w / 2 - 1), int(cx + w / 2 + 2)):
            dx = (x + 0.5 - cx) / max(0.5, w / 2)
            if abs(dx) > 1:
                continue
            v = 0.55 - dx * 0.35 + (rnd(seed, x, y) - 0.5) * 0.15
            if rings and (y + seed) % 4 == 0:
                v -= 0.25
            elif (x * 3 + int(y * 0.4) + seed) % 7 == 0:
                v -= 0.18  # bark furrow
            cv.px(x, y, q(ramp, v))

def frond(cv, x0, y0, ang, length, droop, ramp, seed, width=3.0, comb=True):
    """Palm / fern frond: curved midrib with leaflets."""
    pts = []
    for i in range(int(length * 2) + 1):
        t = i / (length * 2)
        x = x0 + math.cos(ang) * length * t
        y = y0 + math.sin(ang) * length * t + droop * t * t * length * 0.6
        pts.append((x, y, t))
    for (x, y, t) in pts:
        w = width * (1 - t * 0.75)
        nx, ny = -math.sin(ang), math.cos(ang)
        for k in range(-int(w) - 1, int(w) + 2):
            if comb and abs(k) > 0 and (int(t * length * 1.3) + seed) % 2 == 0 and abs(k) > w * 0.5:
                continue
            px_, py_ = x + nx * k * 0.9, y + ny * k * 0.6 + abs(k) * 0.35 * (1 + t)
            v = 0.62 - t * 0.25 - k / (w + 1) * 0.25 * (1 if ny > 0 else -1) + (rnd(seed, int(px_), int(py_)) - 0.5) * 0.2
            if k == 0:
                v += 0.12
            cv.px(round(px_ - 0.5), round(py_ - 0.5), q(ramp, v))

def finish(cv, outline=True):
    if outline:
        cv.outline(INK)

def new(w, h):
    return Canvas(w, h)

# ------------------------------------------------------------------------ trees
def palm(seed):
    random.seed(seed); cv = new(64, 84)
    lean = random.choice([-1, 1]) * random.uniform(5, 10)
    trunk(cv, 32, 80, 22, 5, 3.5, PBARK, seed, lean=lean, rings=True)
    tx = 32 + lean
    for i in range(9):
        a = -math.pi / 2 + (i - 4) * 0.42 + random.uniform(-0.12, 0.12)
        if i % 2 == 0:
            a += math.pi
        a = (i / 9) * 2 * math.pi + random.uniform(-0.2, 0.2)
        L = random.uniform(15, 22)
        frond(cv, tx, 22, a, L, 1.2 if math.sin(a) > -0.6 else 0.5, PALMLEAF, seed + i, width=3)
    for i in range(3):  # coconuts
        cv.ellipse(tx - 2 + i * 2, 25 + (i % 2), 1.6, 1.6, None, fn=lambda x, y, dx, dy: q(R('#2a1a10', '#4a3018', '#6a4a24', '#8a6a3a'), 0.5 - dx * 0.3 - dy * 0.3))
    finish(cv)
    return cv, 32, 80

def jungle_tree(seed):
    random.seed(seed); cv = new(96, 112)
    # buttress roots
    for k in (-1, 1):
        for i in range(10):
            cv.line(48 + k * i * 0.9, 104 - i * 1.6, 48 + k * (10 + i * 0.4), 106, q(BARK, 0.35 + i * 0.02))
    trunk(cv, 48, 106, 34, 11, 7, BARK, seed)
    # side branches
    cv.line(48, 52, 30, 40, q(BARK, 0.4), w=3); cv.line(48, 48, 68, 36, q(BARK, 0.45), w=3)
    # canopy clumps back->front, bottom first
    clumps = [(48, 30, 30, 18, -0.1), (26, 40, 18, 12, -0.08), (70, 38, 18, 12, -0.08), (36, 22, 18, 12, 0.02),
              (60, 20, 19, 12, 0.02), (48, 14, 16, 10, 0.08), (30, 34, 13, 9, 0.05), (66, 31, 14, 9, 0.05)]
    for i, (x, y, rx, ry, bi) in enumerate(clumps):
        clump(cv, x + random.uniform(-2, 2), y + random.uniform(-2, 2), rx, ry, JLEAF, seed + i * 13, bias=bi)
    # hanging vines
    for i in range(6):
        vx = random.randint(22, 74); vy = random.randint(36, 46); L = random.randint(8, 22)
        for j in range(L):
            cv.px(vx + int(math.sin(j * 0.5 + i) * 1.2), vy + j, q(JLEAF, 0.35 + (j % 3) * 0.1))
    # blossoms
    if seed % 3 != 2:
        col = FLOWERS[seed % 2 * 3]
        for i in range(7):
            fx, fy = random.randint(24, 72), random.randint(10, 40)
            if cv.opaque(fx, fy):
                cv.px(fx, fy, col[2]); cv.px(fx + 1, fy, col[1]); cv.px(fx, fy - 1, col[3])
    finish(cv)
    return cv, 48, 105

def fern_tree(seed):
    random.seed(seed); cv = new(56, 76)
    h = random.randint(36, 48)
    trunk(cv, 28, 72, 72 - h, 5, 4, R('#241810', '#3a2618', '#523822', '#6c4a2c', '#86603a'), seed)
    for y in range(72 - h, 72, 3):  # shaggy old frond bases
        cv.px(26 + (y % 2), y, q(BARK, 0.6)); cv.px(30 - (y % 2), y + 1, q(BARK, 0.2))
    top = 72 - h
    for i in range(11):
        a = (i / 11) * 2 * math.pi + random.uniform(-0.15, 0.15)
        frond(cv, 28, top, a, random.uniform(14, 19), 1.6, FERN, seed + i, width=2.6)
    clump(cv, 28, top - 1, 4, 3, FERN, seed, bias=0.15)
    finish(cv)
    return cv, 28, 72

def conifer(seed, snow=False):
    random.seed(seed); cv = new(56, 96)
    trunk(cv, 28, 92, 20, 5, 2, BARK, seed)
    ramp = PINE
    tiers = 6 if not snow else 5
    for i in range(tiers):
        t = i / (tiers - 1)
        y = 24 + t * 56
        rx = 6 + t * 17 if not snow else 5 + t * 19
        ry = 5 + t * 2.5
        if snow:
            # cone tier
            for yy in range(int(y - ry * 2), int(y + ry) + 1):
                for xx in range(int(28 - rx - 1), int(28 + rx + 2)):
                    k = (yy - (y - ry * 2)) / (ry * 3)
                    if abs(xx + 0.5 - 28) > rx * k + (vnoise(xx * 0.4, yy * 0.4, 1, seed) - 0.5) * 3:
                        continue
                    dx = (xx + 0.5 - 28) / max(1, rx * k)
                    v = 0.55 - dx * 0.3 + (rnd(seed, xx, yy) - 0.5) * 0.2 - (1 - k) * 0.1
                    col = q(ramp, v)
                    if k < 0.35 + (vnoise(xx * 0.3, yy, 1, seed + 5)) * 0.25 and dx < 0.6:
                        col = q(SNOWR, 0.7 - dx * 0.25)
                    cv.px(xx, yy, col)
        else:  # araucaria: flat branch whorls
            for j in range(-1, 2):
                clump(cv, 28 + j * rx * 0.55, y, rx * 0.55, ry * 0.75, ramp, seed + i * 7 + j, bias=0.05 - t * 0.1, rough=0.5)
    finish(cv)
    return cv, 28, 92

def broadleaf(seed):
    random.seed(seed); cv = new(72, 84)
    trunk(cv, 36, 80, 40, 7, 4, BARK, seed)
    cv.line(36, 52, 22, 42, q(BARK, 0.4), w=2); cv.line(36, 50, 52, 40, q(BARK, 0.45), w=2)
    for i, (x, y, rx, ry, bi) in enumerate([(36, 32, 26, 18, -0.08), (22, 38, 13, 10, -0.04), (52, 37, 13, 10, -0.04), (30, 24, 15, 11, 0.06), (44, 22, 15, 11, 0.06), (37, 16, 11, 8, 0.12)]):
        clump(cv, x, y, rx, ry, GINKGO if seed % 3 == 0 else LEAF, seed + i * 11, bias=bi)
    finish(cv)
    return cv, 36, 80

def dead_tree(seed):
    random.seed(seed); cv = new(48, 64)
    ash = R('#120c10', '#1e161a', '#2c2226', '#3e3236', '#524448')
    trunk(cv, 24, 60, 16, 5, 2, ash, seed)
    for i in range(5):
        y = 22 + i * 7
        a = (-1) ** i
        cv.line(24, y, 24 + a * random.randint(8, 14), y - random.randint(5, 10), q(ash, 0.4), w=1.6)
    for i in range(6):
        cv.px(random.randint(18, 30), random.randint(30, 58), hexc('#ff7a20'))
    finish(cv)
    return cv, 24, 60

def cycad(seed):
    random.seed(seed); cv = new(44, 44)
    trunk(cv, 22, 40, 30, 7, 6, R('#2a2014', '#40321e', '#5a482a', '#76603a', '#927a4c'), seed, rings=True)
    for i in range(12):
        a = (i / 12) * 2 * math.pi + random.uniform(-0.1, 0.1)
        frond(cv, 22, 29, a, random.uniform(10, 14), 0.9, FERN, seed + i, width=2.2)
    cv.ellipse(22, 28, 3, 2.5, None, fn=lambda x, y, dx, dy: q(R('#7a3a08', '#c06810', '#f0a020'), 0.6 - dx * 0.3 - dy * 0.3))
    finish(cv)
    return cv, 22, 40

# ------------------------------------------------------------------------ small plants
def fern(seed):
    random.seed(seed); cv = new(30, 22)
    for i in range(7):
        a = math.pi + (i / 6) * math.pi + random.uniform(-0.15, 0.15)
        frond(cv, 15, 18, a, random.uniform(7, 11), 1.0, FERN, seed + i, width=1.8)
    finish(cv)
    return cv, 15, 18

def tall_grass(seed):
    random.seed(seed); cv = new(24, 20)
    for i in range(14):
        x = random.uniform(5, 19); h = random.uniform(7, 15); bend = random.uniform(-3, 3)
        for j in range(int(h)):
            t = j / h
            cv.px(round(x + bend * t * t), 18 - j, q(GRASSR, 0.25 + t * 0.7 + (rnd(seed, i, j) - 0.5) * 0.2))
    if seed % 2 == 0:  # seed heads
        for i in range(3):
            x = random.randint(7, 17); cv.px(x, random.randint(4, 7), hexc('#d8c870'))
    finish(cv)
    return cv, 12, 18

def flowers(seed):
    random.seed(seed); cv = new(22, 16)
    col = FLOWERS[seed % len(FLOWERS)]
    for i in range(6):
        x = random.uniform(4, 18); h = random.randint(3, 7)
        for j in range(h):
            cv.px(round(x), 14 - j, q(GRASSR, 0.3 + j * 0.08))
        fx, fy = round(x), 14 - h
        for (ox, oy, k) in ((0, 0, 3), (-1, 0, 2), (1, 0, 2), (0, -1, 2), (0, 1, 1)):
            cv.px(fx + ox, fy + oy, col[k])
        cv.px(fx, fy, hexc('#fff4a0'))
    finish(cv)
    return cv, 11, 14

def jungle_flower(seed):
    random.seed(seed); cv = new(24, 26)
    for i in range(4):
        frond(cv, 12, 22, math.pi + 0.3 + i * 0.8, 8, 1.2, JLEAF, seed + i, width=2, comb=False)
    col = FLOWERS[[0, 3, 5][seed % 3]]
    for i in range(2):
        cx, cy = 9 + i * 7, 9 + i * 3
        cv.line(12, 20, cx, cy + 3, q(GRASSR, 0.4))
        for k in range(6):
            a = k / 6 * 2 * math.pi
            cv.line(cx, cy, cx + math.cos(a) * 3.5, cy + math.sin(a) * 2.5, col[2 if k < 3 else 1])
        cv.px(cx, cy, hexc('#fff080')); cv.px(cx - 1, cy - 1, col[3])
    finish(cv)
    return cv, 12, 22

def herb(seed):
    random.seed(seed); cv = new(18, 16)
    for i in range(5):
        frond(cv, 9, 14, math.pi + 0.4 + i * 0.6, 6, 0.8, R('#1a4a3a', '#246a4a', '#34905a', '#4cb46c', '#7cd890'), seed + i, width=1.6, comb=False)
    for i in range(3):
        cv.px(6 + i * 3, 6 + (i % 2), hexc('#f0f0ff')); cv.px(6 + i * 3, 5 + (i % 2), hexc('#c0c8ff'))
    finish(cv)
    return cv, 9, 14

def bush(seed, bare=False):
    random.seed(seed); cv = new(32, 26)
    if bare:
        for i in range(8):
            cv.line(16, 22, 16 + random.uniform(-12, 12), random.uniform(6, 14), q(BARK, 0.5))
    else:
        for i, (x, y, rx, ry) in enumerate([(16, 15, 13, 9), (10, 16, 7, 6), (22, 16, 7, 6), (15, 11, 8, 6)]):
            clump(cv, x, y, rx, ry, LEAF, seed + i * 3, bias=-0.05 + i * 0.03)
        for i in range(9):
            x, y = random.randint(5, 27), random.randint(8, 21)
            if cv.opaque(x, y):
                cv.px(x, y, hexc('#e02848')); cv.px(x, y - 1, hexc('#ff7080'))
    finish(cv)
    return cv, 16, 22

def reeds(seed):
    random.seed(seed); cv = new(20, 28)
    for i in range(9):
        x = random.uniform(4, 16); h = random.uniform(12, 24); bend = random.uniform(-2, 2)
        for j in range(int(h)):
            t = j / h
            cv.px(round(x + bend * t), 26 - j, q(R('#2a4a20', '#3e6a28', '#5a8a34', '#7aa844', '#a0c460'), 0.3 + t * 0.6))
        if i % 3 == 0:
            for j in range(4):
                cv.px(round(x + bend * 0.9), int(26 - h + j), q(R('#3a2010', '#5a341a', '#7a4a26'), 0.6 - j * 0.1))
    finish(cv)
    return cv, 10, 26

def lily(seed):
    random.seed(seed); cv = new(22, 12)
    for i in range(2 + seed % 2):
        cx, cy = 6 + i * 6, 6 + (i % 2) * 2
        cv.ellipse(cx, cy, 4, 2.3, None, fn=lambda x, y, dx, dy: q(R('#1a4a20', '#2a6a2a', '#3e8a34', '#5aaa44'), 0.55 - dx * 0.2 - dy * 0.3))
        cv.px(cx + 1, cy, hexc('#14301a'))
    if seed % 3 == 0:
        cv.px(10, 4, hexc('#f8c0d8')); cv.px(11, 4, hexc('#f070a8')); cv.px(10, 3, hexc('#ffe0f0'))
    finish(cv)
    return cv, 11, 8

def cactus(seed):
    random.seed(seed); cv = new(26, 38)
    def arm(x, y0, y1, w):
        for y in range(y1, y0 + 1):
            for x_ in range(x - w, x + w + 1):
                dx = (x_ + 0.5 - x) / (w + 0.5)
                v = 0.6 - dx * 0.35 + (0.15 if (x_ - x) % 2 == 0 else -0.05)
                cv.px(x_, y, q(CACT, v))
        cv.ellipse(x + 0.5, y1, w + 0.5, w * 0.6, None, fn=lambda xx, yy, dx, dy: q(CACT, 0.7 - dx * 0.3))
    arm(13, 35, 8, 3)
    if seed % 3 != 2:
        arm(6, 22, 14, 2); cv.rect(7, 22, 10, 23, q(CACT, 0.5))
    if seed % 3 != 1:
        arm(20, 26, 12, 2); cv.rect(16, 26, 19, 27, q(CACT, 0.45))
    if seed % 2 == 0:
        cv.px(13, 6, hexc('#f070a8')); cv.px(12, 6, hexc('#ffc0dc'))
    finish(cv)
    return cv, 13, 35

def desert_shrub(seed):
    random.seed(seed); cv = new(24, 18)
    for i in range(10):
        cv.line(12, 16, 12 + random.uniform(-10, 10), random.uniform(3, 10), q(R('#3a2a14', '#5a4220', '#7a6030', '#9a8044', '#bca060'), random.uniform(0.3, 0.9)))
    finish(cv)
    return cv, 12, 16

def mushroom(seed):
    random.seed(seed); cv = new(18, 16)
    cap = R('#0a3a3a', '#107060', '#20a088', '#50d0b0', '#a0f4dc')
    for i in range(2 + seed % 2):
        cx, h = 5 + i * 5, 5 + (i * 3 + seed) % 4
        cv.rect(cx - 1, 14 - h, cx, 14, q(BONE, 0.7))
        cv.ellipse(cx, 14 - h, 3.5 - i * 0.3, 2.2, None, fn=lambda x, y, dx, dy: q(cap, 0.75 - dx * 0.3 - dy * 0.4))
        cv.px(cx - 1, 13 - h, hexc('#e0fff4'))
    finish(cv)
    return cv, 9, 14

def boulder(seed):
    random.seed(seed); cv = new(34, 26)
    for i, (x, y, rx, ry) in enumerate([(17, 15, 13, 9), (10, 18, 7, 5), (24, 17, 7, 6)][: 1 + seed % 3]):
        clump(cv, x, y, rx, ry, STONE, seed + i, bias=-0.05, rough=0.25)
    for i in range(6):  # moss
        x, y = random.randint(8, 26), random.randint(6, 12)
        if cv.opaque(x, y):
            cv.px(x, y, hexc('#56963e'))
    finish(cv)
    return cv, 17, 21

def pebbles(seed):
    random.seed(seed); cv = new(22, 12)
    for i in range(4):
        clump(cv, random.uniform(5, 17), random.uniform(5, 8), random.uniform(1.5, 3), random.uniform(1.2, 2), STONE, seed + i, rough=0.1)
    finish(cv)
    return cv, 11, 8

def sticks(seed):
    random.seed(seed); cv = new(22, 12)
    for i in range(3):
        x, y = random.uniform(4, 16), random.uniform(4, 8)
        cv.line(x, y, x + random.uniform(4, 8), y + random.uniform(-2, 3), q(BARK, 0.5 + i * 0.1), w=1)
    finish(cv)
    return cv, 11, 8

def bones(seed):
    random.seed(seed); cv = new(30, 16)
    if seed % 3 == 0:  # skull
        clump(cv, 12, 9, 7, 5, BONE, seed, rough=0.1); cv.px(10, 9, INK); cv.px(14, 9, INK)
        cv.line(17, 10, 26, 8, q(BONE, 0.7))
    else:
        for i in range(4):  # ribs
            cv.line(6 + i * 5, 12, 8 + i * 5, 4, q(BONE, 0.75 - i * 0.05))
        cv.line(4, 12, 26, 11, q(BONE, 0.6))
    finish(cv)
    return cv, 15, 11

def crystal(seed):
    random.seed(seed); cv = new(28, 30)
    cr = R('#0e2a6a', '#1a4a9a', '#2a7ad0', '#5ad0ff', '#a0ecff', '#e8fcff')
    for i in range(5):
        x = 14 + (i - 2) * 4 + random.uniform(-1, 1); h = random.uniform(10, 24) * (1.2 if i == 2 else 0.8)
        w = 2.5
        a = (i - 2) * 0.18
        for j in range(int(h)):
            t = j / h
            ww = w * (1 - max(0, t - 0.7) / 0.3)
            for k in range(-int(ww) - 1, int(ww) + 1):
                if abs(k + 0.5) > ww:
                    continue
                v = 0.55 + (0.3 if k < 0 else -0.15) + t * 0.2
                cv.px(round(x + a * j + k), 27 - j, q(cr, v))
    finish(cv)
    return cv, 14, 26

def ember_vent(seed):
    cv = new(24, 14)
    clump(cv, 12, 8, 9, 4, R('#120c12', '#1c141c', '#281c26', '#352632', '#443240'), seed)
    cv.ellipse(12, 7, 4, 1.6, None, fn=lambda x, y, dx, dy: q(R('#8a1a08', '#ea6a10', '#ffc840', '#fff080'), 0.8 - abs(dx) * 0.5))
    finish(cv)
    return cv, 12, 9

def snow_rock(seed):
    cv, ax, ay = boulder(seed)
    for y in range(cv.h):
        for x in range(cv.w):
            c = cv.get(x, y)
            if c and c != INK and y < 12 + (x % 3):
                above = cv.get(x, y - 2)
                if above is None or above == INK:
                    cv.px(x, y, q(SNOWR, 0.8 - (x / cv.w) * 0.3))
                    cv.px(x, y + 1, q(SNOWR, 0.6))
    return cv, ax, ay

def stump(seed):
    cv = new(24, 18)
    trunk(cv, 12, 15, 8, 9, 9, BARK, seed)
    cv.ellipse(12, 8, 4.5, 2.2, None, fn=lambda x, y, dx, dy: q(R('#6a4a2a', '#8a643a', '#a8804e', '#c49c66'), 0.6 + math.sin(math.hypot(dx, dy) * 9) * 0.25))
    finish(cv)
    return cv, 12, 15

def nest(seed):
    cv = new(26, 14)
    cv.ellipse(13, 8, 11, 4.5, None, fn=lambda x, y, dx, dy: q(R('#3a2a10', '#5a4218', '#7a5a22', '#9a7630', '#b89040'), 0.5 + rnd(seed, x, y) * 0.4 - dy * 0.2))
    cv.ellipse(13, 7, 7, 2.5, None, fn=lambda x, y, dx, dy: q(R('#2a1c0c', '#3a2a10'), 0.5))
    for i, ex in enumerate((10, 14, 17)):
        cv.ellipse(ex, 6, 2, 2.4, None, fn=lambda x, y, dx, dy: q(R('#8a7a5a', '#c8b890', '#efe4c8', '#fffaf0'), 0.7 - dx * 0.3 - dy * 0.3))
    finish(cv)
    return cv, 13, 9

def sapling(seed):
    cv = new(16, 18)
    cv.line(8, 16, 8, 8, q(BARK, 0.6))
    clump(cv, 8, 7, 4, 3.5, LEAF, seed, bias=0.1)
    finish(cv)
    return cv, 8, 16

# ------------------------------------------------------------------------ crops
def crop(kind, stage, seed=3):
    random.seed(seed + stage); cv = new(26, 28)
    # tilled mound
    gr = GRASSR
    n = [3, 4, 5, 5][stage]
    h = [3, 7, 12, 15][stage]
    for i in range(n):
        x = 5 + i * (16 / max(1, n - 1)) if n > 1 else 13
        y = 23 - (i % 2) * 2
        if kind == 'grain':
            for j in range(h):
                cv.px(round(x + math.sin(j * 0.4) * 0.6), y - j, q(gr if stage < 3 else DRYG, 0.3 + j / h * 0.6))
            if stage == 3:
                for j in range(4):
                    cv.px(round(x) + (j % 2), y - h - j, hexc('#e8c860')); cv.px(round(x) - 1 + (j % 2), y - h - j, hexc('#b88a30'))
        elif kind in ('berry', 'herb', 'tuber', 'gourd'):
            if stage == 0:
                cv.px(round(x), y, q(gr, 0.6)); cv.px(round(x), y - 1, q(gr, 0.8))
                continue
            clump(cv, x, y - h / 2, 2 + stage * 0.9, 1.5 + h / 4, gr if kind != 'herb' else R('#1a4a3a', '#246a4a', '#34905a', '#4cb46c', '#7cd890'), seed + i, bias=0.05)
            if stage == 3:
                if kind == 'berry':
                    for k in range(3):
                        cv.px(round(x) - 1 + k, round(y - h / 2) + (k % 2), hexc('#e02848'))
                elif kind == 'gourd':
                    cv.ellipse(x + 2, y, 3, 2.4, None, fn=lambda xx, yy, dx, dy: q(R('#7a3a08', '#c06810', '#f0a020', '#ffd070'), 0.6 - dx * 0.3 - dy * 0.3))
                elif kind == 'tuber':
                    cv.px(round(x), y + 1, hexc('#a07040')); cv.px(round(x) + 1, y + 1, hexc('#c09060'))
                else:
                    cv.px(round(x), round(y - h), hexc('#f0f0ff'))
    finish(cv)
    return cv, 13, 23

DRYG = R('#3a3418', '#544a20', '#6e6428', '#8a7e34', '#a49a44', '#c0b45a', '#d8cc78')

GEN = {
    'palm': (palm, 3), 'jungle_tree': (jungle_tree, 3), 'fern_tree': (fern_tree, 3), 'conifer': (conifer, 3),
    'snow_pine': (lambda s: conifer(s, True), 2), 'broadleaf': (broadleaf, 3), 'dead_tree': (dead_tree, 2), 'cycad': (cycad, 2),
    'stump': (stump, 1), 'bush': (bush, 2), 'bush_bare': (lambda s: bush(s, True), 1), 'fern': (fern, 4), 'tall_grass': (tall_grass, 4),
    'flowers': (flowers, 6), 'jungle_flower': (jungle_flower, 3), 'herb': (herb, 2), 'reeds': (reeds, 3), 'lily': (lily, 3),
    'cactus': (cactus, 3), 'desert_shrub': (desert_shrub, 2), 'mushroom': (mushroom, 3), 'boulder': (boulder, 3), 'pebbles': (pebbles, 3),
    'sticks': (sticks, 2), 'bones': (bones, 3), 'crystal_cluster': (crystal, 2), 'ember_vent': (ember_vent, 1), 'snow_rock': (snow_rock, 2),
    'nest': (nest, 1), 'sapling': (sapling, 1),
}

def main():
    at = Atlas(1024)
    for name, (fn, nv) in GEN.items():
        for i in range(nv):
            cv, ax, ay = fn(1000 + i * 37 + len(name) * 3 + (i if name == 'flowers' else 0))
            if name == 'flowers':
                cv, ax, ay = flowers(i)
            if name == 'jungle_flower':
                cv, ax, ay = jungle_flower(i)
            at.add(f'{name}_{i}', cv, ax, ay)
    for kind in ('grain', 'berry', 'herb', 'tuber', 'gourd'):
        for s in range(4):
            cv, ax, ay = crop(kind, s)
            at.add(f'crop_{kind}_{s}_0', cv, ax, ay)
    n, H = at.save(f'{OUT}/flora.png', f'{OUT}/flora.json')
    print(f'flora: {n} sprites, atlas 1024x{H}')

if __name__ == '__main__':
    main()
