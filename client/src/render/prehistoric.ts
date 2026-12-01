// Era-1 (Mesozoic) flora, painted at native pixel scale to sit next to the
// open-licensed creature sprites: hard alpha edges, a limited palette and a
// one-pixel dark outline (the same "sel-out" look the creature tiles use).
import type { BlockDef } from '../../../shared/content/schemas.ts';

type RGB = [number, number, number];
const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function prng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Hard alpha, colour quantisation and a dark outline around the silhouette. */
export function pixelate(c: HTMLCanvasElement, outline: RGB = [22, 26, 16], levels = 10): void {
  const ctx = c.getContext('2d')!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const W = c.width;
  const H = c.height;
  const q = (v: number) => Math.round(Math.round((v / 255) * levels) * (255 / levels));
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3]! < 110) {
      d[i + 3] = 0;
      continue;
    }
    const a = d[i + 3]! / 255;
    d[i] = q(d[i]! / a);
    d[i + 1] = q(d[i + 1]! / a);
    d[i + 2] = q(d[i + 2]! / a);
    d[i + 3] = 255;
  }
  const solid = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) solid[p] = d[p * 4 + 3]! ? 1 : 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (solid[p]) continue;
    const n = (x > 0 && solid[p - 1]) || (x < W - 1 && solid[p + 1]) || (y > 0 && solid[p - W]) || (y < H - 1 && solid[p + W]);
    if (!n) continue;
    // don't outline the shadow (semi-dark ground ellipse is drawn after)
    d[p * 4] = outline[0];
    d[p * 4 + 1] = outline[1];
    d[p * 4 + 2] = outline[2];
    d[p * 4 + 3] = 235;
  }
  ctx.putImageData(img, 0, 0);
}

function shadow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number): void {
  const g = ctx.createRadialGradient(x, y, 1, x, y, rx);
  g.addColorStop(0, 'rgba(0,0,0,0.34)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.scale(1, ry / rx);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y * (rx / ry), rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A fern frond: curved midrib with paired leaflets, shading from base to tip. */
function frond(ctx: CanvasRenderingContext2D, x: number, y: number, ang: number, len: number, droop: number, dark: RGB, light: RGB, r: () => number, leaflet = 1): void {
  const steps = Math.max(6, Math.round(len / 2.2));
  let px = x;
  let py = y;
  let a = ang;
  for (let k = 0; k < steps; k++) {
    const t = k / steps;
    a += droop / steps;
    const nx = px + Math.cos(a) * (len / steps);
    const ny = py + Math.sin(a) * (len / steps);
    const col = mix(dark, light, Math.min(1, t * 1.3 + (r() - 0.5) * 0.2));
    ctx.strokeStyle = css(mix(col, [40, 50, 20], 0.35));
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(nx, ny);
    ctx.stroke();
    const ll = (1 - t * 0.75) * 6.5 * leaflet;
    if (k > 0) {
      for (const side of [-1, 1]) {
        const la = a + side * (1.05 - t * 0.3);
        ctx.strokeStyle = css(col);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(nx, ny);
        ctx.lineTo(nx + Math.cos(la) * ll, ny + Math.sin(la) * ll + ll * 0.25);
        ctx.stroke();
      }
    }
    px = nx;
    py = ny;
  }
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

export const PREHISTORIC_TREES = new Set(['tree_fern', 'cycad', 'araucaria', 'ginkgo']);

/** 96×128 canvas, trunk base at (48, 116) like the other trees. */
export function paintPrehistoricTree(b: BlockDef, season: number, variant: number): HTMLCanvasElement {
  const [c, ctx] = canvas(96, 128);
  const r = prng(variant * 7919 + b.id.length * 31 + season);
  const bark = hex(b.color);
  const leaf = hex(b.colorAlt);
  const light = hex(b.accent ?? b.colorAlt);
  const bx = 48;
  const by = 116;
  const v = b.variant;
  const dark = mix(leaf, [10, 20, 8], 0.45);
  if (v === 'tree_fern') {
    const h = 58 + variant * 9;
    const lean = (r() - 0.5) * 8;
    // fibrous trunk with old frond scars
    for (let y = 0; y < h; y++) {
      const t = y / h;
      const x = bx + lean * t;
      const w = 4.5 - t * 1.2;
      const g = ctx.createLinearGradient(x - w, 0, x + w, 0);
      g.addColorStop(0, css(mix(bark, [255, 230, 190], 0.15)));
      g.addColorStop(0.55, css(bark));
      g.addColorStop(1, css(mix(bark, [0, 0, 0], 0.45)));
      ctx.fillStyle = g;
      ctx.fillRect(x - w, by - y, w * 2, 1.2);
      if (y % 5 === 0) {
        ctx.fillStyle = css(mix(bark, [0, 0, 0], 0.35));
        ctx.fillRect(x - w + ((y / 5) % 2) * 2, by - y, 2, 1);
      }
    }
    const tx = bx + lean;
    const ty = by - h;
    // back fronds (darker), then front fronds
    const n = 11;
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < n; k++) {
        const a = -Math.PI / 2 + ((k / (n - 1)) - 0.5) * 3.6 + (r() - 0.5) * 0.2;
        const back = Math.abs(a + Math.PI / 2) < 0.9;
        if ((pass === 0) !== back) continue;
        frond(ctx, tx, ty, a, 30 + r() * 10, (a > -Math.PI / 2 ? 1 : -1) * (1.1 + r() * 0.5), pass ? dark : mix(dark, [0, 0, 0], 0.25), pass ? light : leaf, r);
      }
    }
    // fiddleheads
    ctx.fillStyle = css(light);
    ctx.fillRect(tx - 1, ty - 4, 2, 3);
  } else if (v === 'cycad') {
    // squat, armoured trunk
    const h = 18 + variant * 4;
    for (let y = 0; y < h; y++) {
      const w = 8 - (y / h) * 2;
      for (let x = -w; x < w; x++) {
        const diamond = ((Math.floor((x + 20) / 3) + Math.floor(y / 3)) % 2) === 0;
        const sh = 0.75 + ((x + w) / (2 * w)) * -0.35;
        ctx.fillStyle = css(mix(diamond ? bark : mix(bark, [255, 220, 160], 0.2), [0, 0, 0], 1 - sh - 0.25));
        ctx.fillRect(bx + x, by - y, 1, 1);
      }
    }
    const ty = by - h;
    // stiff, spiky fronds
    const n = 12;
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + ((k / (n - 1)) - 0.5) * 3.3;
      const back = k % 2 === 0;
      frond(ctx, bx, ty, a, 24 + r() * 7, (a > -Math.PI / 2 ? 1 : -1) * 0.45, back ? mix(dark, [0, 0, 0], 0.2) : dark, back ? leaf : light, r, 0.8);
    }
    // central cone
    const g = ctx.createRadialGradient(bx - 2, ty - 5, 1, bx, ty - 3, 7);
    g.addColorStop(0, css([236, 170, 70]));
    g.addColorStop(1, css([150, 82, 30]));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(bx, ty - 4, 5, 7, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (v === 'araucaria') {
    // tall straight trunk with whorls of horizontal branches and tufted tips (Jurassic monkey-puzzle)
    const h = 92 + variant * 6;
    for (let y = 0; y < h; y++) {
      const w = 3.6 - (y / h) * 2.4;
      const g = ctx.createLinearGradient(bx - w, 0, bx + w, 0);
      g.addColorStop(0, css(mix(bark, [255, 230, 200], 0.18)));
      g.addColorStop(1, css(mix(bark, [0, 0, 0], 0.5)));
      ctx.fillStyle = g;
      ctx.fillRect(bx - w, by - y, w * 2, 1.2);
    }
    const tiers = 7;
    for (let t = 0; t < tiers; t++) {
      const y = by - h + 6 + t * ((h * 0.62) / tiers);
      const span = 10 + t * 4.2 + r() * 3;
      for (const side of [-1, 1]) {
        const ex = bx + side * span;
        const ey = y + 3 + t * 0.6;
        ctx.strokeStyle = css(mix(bark, [0, 0, 0], 0.3));
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(bx, y);
        ctx.quadraticCurveTo(bx + side * span * 0.6, y - 2, ex, ey);
        ctx.stroke();
        // ropy needle tufts along the branch, heavier at the tip
        for (let k = 0; k < 4; k++) {
          const f = 0.45 + k * 0.18;
          const px = bx + side * span * f;
          const py = y - 1 + (ey - y) * f;
          const rad = 3 + k * 0.9;
          const g = ctx.createRadialGradient(px - 1, py - 2, 0.5, px, py, rad + 1);
          g.addColorStop(0, css(light));
          g.addColorStop(0.6, css(leaf));
          g.addColorStop(1, css(dark));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(px, py, rad + 1, rad * 0.75, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // crown
    const g = ctx.createRadialGradient(bx - 2, by - h - 2, 1, bx, by - h + 2, 9);
    g.addColorStop(0, css(light));
    g.addColorStop(1, css(dark));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(bx, by - h + 2, 8, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    if (season === 3) {
      ctx.fillStyle = 'rgba(240,246,255,0.9)';
      for (let t = 0; t < tiers; t++) ctx.fillRect(bx - 8 - t * 3, by - h + 4 + t * ((h * 0.62) / tiers), 16 + t * 6, 1);
    }
  } else {
    // ginkgo: forked trunk, clustered fan-leaf crown, gold in autumn, bare in winter
    const h = 46 + variant * 6;
    const g = ctx.createLinearGradient(bx - 5, 0, bx + 5, 0);
    g.addColorStop(0, css(mix(bark, [255, 230, 200], 0.2)));
    g.addColorStop(1, css(mix(bark, [0, 0, 0], 0.5)));
    ctx.strokeStyle = g;
    ctx.lineCap = 'round';
    const limb = (x0: number, y0: number, x1: number, y1: number, w: number) => {
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    };
    limb(bx, by, bx, by - h * 0.55, 7);
    limb(bx, by - h * 0.5, bx - 14, by - h, 4);
    limb(bx, by - h * 0.5, bx + 12, by - h * 1.05, 4);
    limb(bx, by - h * 0.6, bx + 2, by - h * 1.2, 3);
    if (season !== 3) {
      const fall = season === 2;
      const base = fall ? ([214, 170, 40] as RGB) : leaf;
      const hi = fall ? ([250, 220, 90] as RGB) : light;
      const lo = fall ? ([150, 100, 20] as RGB) : dark;
      for (let k = 0; k < 26; k++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r()) * 22;
        const px = bx + Math.cos(a) * d * 1.2;
        const py = by - h - 4 + Math.sin(a) * d * 0.8;
        const col = mix(lo, hi, (1 - (py - (by - h - 30)) / 50) * 0.9);
        ctx.fillStyle = css(col);
        // fan leaf: a little wedge
        ctx.beginPath();
        ctx.moveTo(px, py + 3);
        ctx.arc(px, py + 3, 4.5, -Math.PI * 0.85, -Math.PI * 0.15);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = css(mix(col, base, 0.5));
        ctx.fillRect(px - 0.5, py - 1, 1, 4);
      }
    }
  }
  pixelate(c);
  shadow(ctx, bx + 6, by + 2, v === 'araucaria' ? 22 : v === 'cycad' ? 16 : 20, 6);
  return c;
}

/** 48×64 canvas, ground line at y = 54, like other objects. */
export function paintPrehistoricPlant(b: BlockDef, variant: number, season: number): HTMLCanvasElement {
  const [c, ctx] = canvas(48, 64);
  const r = prng(variant * 4513 + b.id.length * 17);
  const leaf = hex(b.colorAlt);
  const light = hex(b.accent ?? b.colorAlt);
  const dark = mix(leaf, [10, 20, 8], 0.45);
  const cx = 24;
  const gy = 54;
  if (b.style === 'horsetail') {
    // jointed green stems with whorls of needle leaves and tan strobili
    const n = 7 + variant * 2;
    for (let k = 0; k < n; k++) {
      const x = cx - 12 + (k / (n - 1)) * 24 + (r() - 0.5) * 3;
      const h = 22 + r() * 18;
      const lean = (r() - 0.5) * 5;
      for (let y = 0; y < h; y++) {
        const px = x + (lean * y) / h;
        const joint = y % 6 === 0;
        ctx.fillStyle = css(joint ? dark : mix(leaf, light, y / h));
        ctx.fillRect(px - 1, gy - y, 2, 1);
        if (joint && y > 4 && y < h - 4) {
          ctx.fillStyle = css(mix(dark, leaf, 0.5));
          ctx.fillRect(px - 4, gy - y, 3, 1);
          ctx.fillRect(px + 1, gy - y, 3, 1);
        }
      }
      if (r() < 0.6) {
        ctx.fillStyle = css(season === 2 ? [190, 140, 70] : [170, 150, 90]);
        ctx.fillRect(x + lean - 1.5, gy - h - 4, 3, 5);
      }
    }
  } else {
    // ground fern clump
    const n = 9 + variant;
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + ((k / (n - 1)) - 0.5) * 2.9 + (r() - 0.5) * 0.25;
      frond(ctx, cx + (r() - 0.5) * 4, gy - 1, a, 13 + r() * 7, (a > -Math.PI / 2 ? 1 : -1) * (0.9 + r() * 0.6), k % 2 ? dark : mix(dark, [0, 0, 0], 0.2), season === 2 ? mix(light, [200, 160, 60], 0.45) : light, r, 0.75);
    }
  }
  pixelate(c);
  shadow(ctx, cx + 2, gy + 1, 13, 4);
  return c;
}
