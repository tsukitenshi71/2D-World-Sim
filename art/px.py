"""Seventh Sun pixel-art toolkit (numpy + Pillow).

Small, deterministic helpers used by every generator in art/: hue-shifted ramps, tileable noise,
a Canvas with pixel-art primitives (selective outline, ramp shading, ellipses/polygons), and an
atlas packer that writes PNG + JSON for the game. Inspired by the Gamezxz pixel-art-studio workflow
(build script -> preview -> look -> fix), re-implemented here so the build has no external tool deps.
"""
from __future__ import annotations
import colorsys, json, math, os
import numpy as np
from PIL import Image

INK = (27, 18, 32)  # warm near-black, never pure black

def hexc(h: str):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def ramp(base: str, n: int = 7, hue_shift: float = 0.06, sat_shift: float = 0.08, span: float = 0.62):
    """Hue-shifted ramp dark->light around `base` (base sits in the middle)."""
    r, g, b = [c / 255 for c in hexc(base)]
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    out = []
    for i in range(n):
        t = (i / (n - 1)) * 2 - 1  # -1..1
        hh = (h + (-t) * hue_shift * (1 if h < 0.17 or h > 0.6 else -1)) % 1.0
        # shadows shift toward violet/blue, lights toward yellow
        hh = (h + (0.66 - h) * 0.12 * max(0, -t) + (0.12 - h if h > 0.12 else 0) * 0.10 * max(0, t)) % 1.0
        ll = min(0.96, max(0.06, l + t * span * 0.5))
        ss = min(1.0, max(0.0, s + (-abs(t)) * sat_shift + (0.04 if t < 0 else 0)))
        rr, gg, bb = colorsys.hls_to_rgb(hh, ll, ss)
        out.append((int(rr * 255), int(gg * 255), int(bb * 255)))
    return out

def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

def shade(c, f):
    """Scale value with a slight hue shift toward violet in shadows."""
    if f < 1:
        tint = (40, 24, 60)
        k = 1 - f
        return tuple(max(0, min(255, int(c[i] * f + tint[i] * k * 0.35))) for i in range(3))
    return tuple(max(0, min(255, int(c[i] + (255 - c[i]) * (f - 1) * 0.8 + (12 if i == 0 else 4 if i == 1 else -10) * (f - 1)))) for i in range(3))

# ---------------------------------------------------------------- noise
def _hash(ix, iy, seed):
    n = (ix * 374761393 + iy * 668265263 + seed * 2147483647) & 0xFFFFFFFF
    n = (n ^ (n >> 13)) * 1274126177 & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFF) / 65535.0

def vnoise(u, v, freq, seed, period=None):
    """Value noise in [0,1]; tileable when `period` (in cells) is given."""
    x, y = u * freq, v * freq
    x0, y0 = math.floor(x), math.floor(y)
    fx, fy = x - x0, y - y0
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    def h(i, j):
        if period:
            i %= period; j %= period
        return _hash(i, j, seed)
    a, b, c, d = h(x0, y0), h(x0 + 1, y0), h(x0, y0 + 1), h(x0 + 1, y0 + 1)
    return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy

def fbm(u, v, freq, seed, octaves=3, period=None):
    t, amp, tot = 0.0, 1.0, 0.0
    for o in range(octaves):
        p = period * (2 ** o) if period else None
        t += vnoise(u, v, freq * (2 ** o), seed + o * 17, p) * amp
        tot += amp; amp *= 0.5
    return t / tot

def rnd(seed, *k):
    v = seed
    for x in k:
        v = v * 31 + int(x * 1000)
    return _hash(v, 7, 3)

# ---------------------------------------------------------------- canvas
class Canvas:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.a = np.zeros((h, w, 4), dtype=np.uint8)

    def px(self, x, y, c, a=255):
        x, y = int(x), int(y)
        if 0 <= x < self.w and 0 <= y < self.h and c is not None:
            self.a[y, x, :3] = c[:3]; self.a[y, x, 3] = a

    def get(self, x, y):
        if 0 <= x < self.w and 0 <= y < self.h and self.a[y, x, 3]:
            return tuple(int(v) for v in self.a[y, x, :3])
        return None

    def opaque(self, x, y):
        return 0 <= x < self.w and 0 <= y < self.h and self.a[y, x, 3] > 0

    def rect(self, x0, y0, x1, y1, c):
        for y in range(int(y0), int(y1) + 1):
            for x in range(int(x0), int(x1) + 1):
                self.px(x, y, c)

    def ellipse(self, cx, cy, rx, ry, c, only_empty=False, fn=None):
        for y in range(int(cy - ry - 1), int(cy + ry + 2)):
            for x in range(int(cx - rx - 1), int(cx + rx + 2)):
                dx, dy = (x + 0.5 - cx) / max(rx, 0.01), (y + 0.5 - cy) / max(ry, 0.01)
                d = dx * dx + dy * dy
                if d <= 1:
                    if only_empty and self.opaque(x, y):
                        continue
                    self.px(x, y, fn(x, y, dx, dy) if fn else c)

    def line(self, x0, y0, x1, y1, c, w=1):
        n = int(max(abs(x1 - x0), abs(y1 - y0)) * 2) + 1
        for i in range(n + 1):
            t = i / n
            x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
            if w <= 1:
                self.px(round(x - 0.5), round(y - 0.5), c)
            else:
                self.ellipse(x, y, w / 2, w / 2, c)

    def polygon(self, pts, c=None, fn=None):
        ys = [p[1] for p in pts]
        for y in range(int(min(ys)), int(max(ys)) + 1):
            yc = y + 0.5
            xs = []
            for i in range(len(pts)):
                (x0, y0), (x1, y1) = pts[i], pts[(i + 1) % len(pts)]
                if (y0 <= yc < y1) or (y1 <= yc < y0):
                    xs.append(x0 + (yc - y0) / (y1 - y0) * (x1 - x0))
            xs.sort()
            for i in range(0, len(xs) - 1, 2):
                for x in range(int(math.ceil(xs[i] - 0.5)), int(math.floor(xs[i + 1] - 0.5)) + 1):
                    self.px(x, y, fn(x, y) if fn else c)

    def outline(self, c=INK, inside_ramp=False):
        """Outside 1px outline (4-neighbour) around all opaque pixels."""
        src = self.a[:, :, 3] > 0
        out = np.zeros_like(src)
        out[1:, :] |= src[:-1, :]; out[:-1, :] |= src[1:, :]
        out[:, 1:] |= src[:, :-1]; out[:, :-1] |= src[:, 1:]
        out &= ~src
        self.a[out, :3] = c; self.a[out, 3] = 255

    def selout(self, darken=0.55):
        """Selective outline: the outermost opaque pixels become a darker version of themselves,
        and pixels next to transparency on the lower/right side darken more (light from upper-left)."""
        al = self.a[:, :, 3] > 0
        h, w = al.shape
        res = self.a.copy()
        for y in range(h):
            for x in range(w):
                if not al[y, x]:
                    continue
                edge_lr = (x + 1 >= w or not al[y, x + 1]) or (y + 1 >= h or not al[y + 1, x])
                edge_ul = (x - 1 < 0 or not al[y, x - 1]) or (y - 1 < 0 or not al[y - 1, x])
                if edge_lr or edge_ul:
                    c = tuple(int(v) for v in self.a[y, x, :3])
                    res[y, x, :3] = shade(c, darken if edge_lr else darken + 0.2)
        self.a = res

    def blit(self, other: 'Canvas', ox, oy):
        for y in range(other.h):
            for x in range(other.w):
                if other.a[y, x, 3]:
                    self.px(ox + x, oy + y, tuple(other.a[y, x, :3]), other.a[y, x, 3])

    def image(self):
        return Image.fromarray(self.a, 'RGBA')

    def save(self, path, scale=1):
        im = self.image()
        if scale != 1:
            im = im.resize((self.w * scale, self.h * scale), Image.NEAREST)
        im.save(path)

    def trim_box(self):
        al = np.argwhere(self.a[:, :, 3] > 0)
        if len(al) == 0:
            return (0, 0, 1, 1)
        (y0, x0), (y1, x1) = al.min(0), al.max(0)
        return (int(x0), int(y0), int(x1) + 1, int(y1) + 1)

# ---------------------------------------------------------------- atlas
class Atlas:
    """Shelf packer. add(name, canvas, anchor) where anchor is the pivot (feet / tile origin) in the sprite."""
    def __init__(self, width=1024):
        self.width = width
        self.items = []

    def add(self, name, cv: Canvas, ax=0, ay=0, trim=True, meta=None):
        x0, y0, x1, y1 = cv.trim_box() if trim else (0, 0, cv.w, cv.h)
        sub = Canvas(x1 - x0, y1 - y0)
        sub.a = cv.a[y0:y1, x0:x1].copy()
        self.items.append((name, sub, ax - x0, ay - y0, meta))

    def save(self, png_path, json_path):
        items = sorted(self.items, key=lambda it: -it[1].h)
        x = y = shelf_h = 0
        placed = []
        for name, cv, ax, ay, meta in items:
            if x + cv.w + 1 > self.width:
                x = 0; y += shelf_h + 1; shelf_h = 0
            placed.append((name, cv, x, y, ax, ay, meta))
            x += cv.w + 1; shelf_h = max(shelf_h, cv.h)
        H = y + shelf_h + 1
        H = 1 << (H - 1).bit_length()
        img = np.zeros((H, self.width, 4), dtype=np.uint8)
        frames = {}
        for name, cv, px_, py_, ax, ay, meta in placed:
            img[py_:py_ + cv.h, px_:px_ + cv.w] = cv.a
            f = {'x': px_, 'y': py_, 'w': cv.w, 'h': cv.h, 'ax': ax, 'ay': ay}
            if meta:
                f.update(meta)
            frames[name] = f
        os.makedirs(os.path.dirname(png_path), exist_ok=True)
        Image.fromarray(img, 'RGBA').save(png_path, optimize=True)
        with open(json_path, 'w') as fh:
            json.dump({'image': os.path.basename(png_path), 'frames': frames}, fh, separators=(',', ':'))
        return len(frames), H
