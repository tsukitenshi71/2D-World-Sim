// Procedural art for the 3/4 top-down world. Everything is painted into
// canvases once (and cached), then used as Pixi textures. Tile = 32 px.
// Content packs drive colours and styles; PNG sprite sheets can replace any
// of these later through the content studio.
import type { BlockDef, FloorDef, ItemDef, LiquidDef } from '../../../shared/content/schemas.ts';
import type { Appearance } from '../../../shared/game/player.ts';

export const T = 32;
/** Visible front-face height of solid "cliff" blocks (rock, walls). */
export const FRONT = 20;

type RGB = [number, number, number];
export const hex = (h: string): RGB => {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
import { PREHISTORIC_TREES, paintPrehistoricPlant, paintPrehistoricTree } from './prehistoric.ts';
const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c: RGB, k: number): RGB => (k >= 1 ? mix(c, [255, 255, 255], k - 1) : [c[0] * k, c[1] * k, c[2] * k]);

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  return [c, ctx];
}

/** Small seeded PRNG for repeatable texture noise. */
function prng(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function speckle(ctx: CanvasRenderingContext2D, w: number, h: number, colors: RGB[], n: number, r: () => number, size = 2, alpha = 1): void {
  for (let k = 0; k < n; k++) {
    ctx.fillStyle = css(colors[Math.floor(r() * colors.length)]!, alpha);
    ctx.fillRect(Math.floor(r() * w), Math.floor(r() * h), size, size);
  }
}

// =================================================================== floors
export function paintFloor(f: FloorDef, variant: number): HTMLCanvasElement {
  const [c, ctx] = canvas(T, T);
  const r = prng(variant * 7919 + f.id.length * 131 + f.id.charCodeAt(0));
  const base = hex(f.color);
  const alt = hex(f.colorAlt);
  const acc = f.accent ? hex(f.accent) : shade(base, 1.15);
  ctx.fillStyle = css(base);
  ctx.fillRect(0, 0, T, T);
  // soft mottling
  for (let k = 0; k < 10; k++) {
    const g = ctx.createRadialGradient(r() * T, r() * T, 0, r() * T, r() * T, 6 + r() * 10);
    const col = r() < 0.5 ? alt : shade(base, 1.06);
    g.addColorStop(0, css(col, 0.55));
    g.addColorStop(1, css(col, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, T, T);
  }
  switch (f.style) {
    case 'grass':
    case 'jungle_grass': {
      const dense = f.style === 'jungle_grass' ? 70 : 46;
      for (let k = 0; k < dense; k++) {
        const x = r() * T;
        const y = r() * T;
        const h = 2 + r() * 4;
        ctx.strokeStyle = css(r() < 0.5 ? acc : shade(alt, 0.85), 0.9);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (r() - 0.5) * 2, y - h);
        ctx.stroke();
      }
      break;
    }
    case 'dirt':
    case 'farmland':
      speckle(ctx, T, T, [shade(base, 0.72), shade(base, 1.2)], 26, r, 2, 0.8);
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = css(shade(base, 1.3), 0.8);
        const x = r() * T;
        const y = r() * T;
        ctx.beginPath();
        ctx.ellipse(x, y, 2, 1.4, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (f.style === 'farmland') {
        for (let y = 4; y < T; y += 8) {
          ctx.fillStyle = css(shade(base, 0.7));
          ctx.fillRect(0, y, T, 2);
          ctx.fillStyle = css(shade(base, 1.18));
          ctx.fillRect(0, y - 2, T, 1);
        }
      }
      break;
    case 'sand':
      speckle(ctx, T, T, [shade(base, 0.9), shade(base, 1.08), shade(alt, 0.95)], 60, r, 1);
      ctx.strokeStyle = css(shade(base, 0.9), 0.5);
      for (let k = 0; k < 2; k++) {
        const y = 6 + r() * 20;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.quadraticCurveTo(16, y - 3, 32, y);
        ctx.stroke();
      }
      break;
    case 'snow':
    case 'ice':
      speckle(ctx, T, T, [shade(alt, 0.95), [255, 255, 255]], 30, r, 1);
      if (f.style === 'ice') {
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath();
        ctx.moveTo(r() * T, 0);
        ctx.lineTo(r() * T, T);
        ctx.stroke();
        ctx.strokeStyle = css(shade(base, 0.85), 0.6);
        ctx.beginPath();
        ctx.moveTo(0, r() * T);
        ctx.lineTo(T, r() * T);
        ctx.stroke();
      }
      break;
    case 'mud':
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = css(shade(base, 0.75), 0.7);
        ctx.beginPath();
        ctx.ellipse(r() * T, r() * T, 4 + r() * 4, 2 + r() * 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(200,220,255,0.18)';
        ctx.fillRect(r() * T, r() * T, 3, 1);
      }
      break;
    case 'stone':
    case 'cave':
    case 'gravel':
    case 'path':
    case 'ash': {
      const stones = f.style === 'gravel' || f.style === 'path' ? 14 : 6;
      for (let k = 0; k < stones; k++) {
        const x = r() * T;
        const y = r() * T;
        const s = f.style === 'path' || f.style === 'gravel' ? 1.5 + r() * 2.5 : 3 + r() * 5;
        ctx.fillStyle = css(shade(r() < 0.5 ? base : alt, 0.85 + r() * 0.3));
        ctx.beginPath();
        ctx.ellipse(x, y, s, s * 0.7, r() * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = css(shade(base, 1.25), 0.6);
        ctx.fillRect(x - s * 0.4, y - s * 0.5, s * 0.6, 1);
      }
      if (f.style === 'cave' || f.style === 'stone') {
        ctx.strokeStyle = css(shade(base, 0.7), 0.6);
        ctx.beginPath();
        const x = r() * T;
        ctx.moveTo(x, r() * T);
        ctx.lineTo(x + 6, r() * T);
        ctx.stroke();
      }
      if (f.style === 'ash' && f.accent) speckle(ctx, T, T, [hex(f.accent)], 2 + Math.floor(r() * 3), r, 1);
      break;
    }
    case 'planks': {
      for (let y = 0; y < T; y += 8) {
        ctx.fillStyle = css(shade(y % 16 ? base : alt, 0.95 + r() * 0.1));
        ctx.fillRect(0, y, T, 8);
        ctx.fillStyle = css(shade(base, 0.6));
        ctx.fillRect(0, y + 7, T, 1);
        const seam = Math.floor(r() * 24) + 4;
        ctx.fillRect(seam, y, 1, 7);
        ctx.strokeStyle = css(shade(base, 0.82), 0.5);
        ctx.beginPath();
        ctx.moveTo(0, y + 3 + r() * 2);
        ctx.lineTo(T, y + 3 + r() * 2);
        ctx.stroke();
      }
      break;
    }
    case 'tiles':
      for (let y = 0; y < T; y += 16) for (let x = 0; x < T; x += 16) {
        ctx.fillStyle = css(shade(base, 0.92 + r() * 0.16));
        ctx.fillRect(x + 1, y + 1, 14, 14);
        ctx.fillStyle = css(shade(base, 1.18), 0.7);
        ctx.fillRect(x + 1, y + 1, 14, 1);
        ctx.fillStyle = css(shade(base, 0.62));
        ctx.fillRect(x, y + 15, 16, 1);
        ctx.fillRect(x + 15, y, 1, 16);
      }
      break;
  }
  return c;
}

/** Layering order for floor transitions: higher priority spills over lower neighbours. */
export function floorPriority(f: FloorDef): number {
  return ({ snow: 9, grass: 8, jungle_grass: 8, mud: 6, sand: 5, dirt: 4, farmland: 3, ice: 7, stone: 2, cave: 1, ash: 1, gravel: 2, planks: 0, tiles: 0, path: 0 } as Record<string, number>)[f.style] ?? 0;
}

/** Fringe overlay of floor `f` spilling into a neighbour on side (0 N,1 E,2 S,3 W). */
export function paintFringe(floorTex: HTMLCanvasElement, side: number, seed: number): HTMLCanvasElement {
  const [c, ctx] = canvas(T, T);
  const r = prng(seed * 97 + side * 13);
  ctx.drawImage(floorTex, 0, 0);
  // alpha mask: irregular edge band ~4-9 px deep
  const mask = ctx.getImageData(0, 0, T, T);
  const depth: number[] = [];
  let d = 5;
  for (let k = 0; k < T; k++) {
    d = Math.max(2, Math.min(10, d + (r() - 0.5) * 3));
    depth.push(d);
  }
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const along = side === 0 || side === 2 ? x : y;
    const dist = side === 0 ? y : side === 2 ? T - 1 - y : side === 1 ? T - 1 - x : x;
    const dd = depth[along]!;
    const a = dist < dd ? 1 - Math.max(0, (dist - dd + 3) / 3) : 0;
    mask.data[(y * T + x) * 4 + 3] = Math.round(mask.data[(y * T + x) * 4 + 3]! * Math.max(0, Math.min(1, a)));
  }
  ctx.putImageData(mask, 0, 0);
  return c;
}

// =================================================================== liquids
export function paintLiquid(l: LiquidDef, frame: number, deep: boolean): HTMLCanvasElement {
  const [c, ctx] = canvas(T, T);
  const r = prng(frame * 31 + (deep ? 7 : 3));
  const base = hex(l.color);
  const lava = l.light > 0.3;
  const col = deep ? shade(base, lava ? 0.9 : 0.72) : base;
  ctx.fillStyle = css(col, lava ? 1 : 0.92);
  ctx.fillRect(0, 0, T, T);
  if (lava) {
    for (let k = 0; k < 4; k++) {
      ctx.fillStyle = css(shade(base, 0.45), 0.85);
      ctx.beginPath();
      ctx.ellipse(r() * T, r() * T, 3 + r() * 6, 2 + r() * 3, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    speckle(ctx, T, T, [[255, 230, 120], [255, 160, 60]], 10, r, 2);
  } else {
    for (let k = 0; k < 5; k++) {
      const y = ((k * 7 + frame * 3 + r() * 4) % T);
      const x = r() * T;
      ctx.strokeStyle = `rgba(255,255,255,${0.12 + r() * 0.18})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - 4, y);
      ctx.quadraticCurveTo(x, y - 1.5, x + 4, y);
      ctx.stroke();
    }
  }
  return c;
}

/** Shoreline: foam and wet darkening along a liquid tile's side touching land (0 N,1 E,2 S,3 W). */
export function paintShore(side: number, lava: boolean, frame: number): HTMLCanvasElement {
  const [c, ctx] = canvas(T, T);
  const r = prng(side * 17 + frame * 5);
  const horiz = side === 0 || side === 2;
  for (let k = 0; k < T; k++) {
    const d = 2 + r() * 2.5 + Math.sin((k + frame * 4) / 3) * 0.8;
    for (let j = 0; j < d; j++) {
      const a = lava ? 0.9 - j * 0.2 : 0.95 - j * 0.22;
      ctx.fillStyle = lava ? `rgba(40,20,20,${a})` : `rgba(235,248,255,${a})`;
      const x = horiz ? k : side === 1 ? T - 1 - j : j;
      const y = horiz ? (side === 0 ? j : T - 1 - j) : k;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return c;
}

// =================================================================== blocks
export interface BlockArt {
  canvas: HTMLCanvasElement;
  /** anchor in px from the canvas' top-left to the tile's top-left corner */
  ox: number;
  oy: number;
}

/** Cliff-style blocks (rock, ores, walls): top face with exposed-edge bevels. mask bits: 1 N, 2 E, 4 S, 8 W neighbour is same family. */
export function paintCliffTop(b: BlockDef, mask: number, variant: number): HTMLCanvasElement {
  const [c, ctx] = canvas(T, T);
  const r = prng(variant * 101 + b.id.length * 17 + b.id.charCodeAt(1));
  const base = hex(b.color);
  const alt = hex(b.colorAlt);
  if (b.style === 'wall') {
    // timber / masonry pattern seen from above
    ctx.fillStyle = css(base);
    ctx.fillRect(0, 0, T, T);
    const plank = b.tool === 'axe';
    for (let y = 0; y < T; y += plank ? 8 : 10) {
      ctx.fillStyle = css(shade(base, 0.62));
      ctx.fillRect(0, y, T, 1);
      if (!plank) for (let x = ((y / 10) % 2) * 8; x < T; x += 16) ctx.fillRect(x, y, 1, 10);
    }
  } else if (b.style === 'glass') {
    ctx.fillStyle = css(base, 0.55);
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillRect(6, 4, 2, 12);
    ctx.fillRect(10, 4, 1, 6);
  } else {
    ctx.fillStyle = css(base);
    ctx.fillRect(0, 0, T, T);
    // chunky rock facets
    for (let k = 0; k < 7; k++) {
      ctx.fillStyle = css(shade(r() < 0.5 ? base : alt, 0.85 + r() * 0.3));
      ctx.beginPath();
      const x = r() * T;
      const y = r() * T;
      const s = 4 + r() * 7;
      ctx.moveTo(x - s, y);
      ctx.lineTo(x - s * 0.3, y - s * 0.8);
      ctx.lineTo(x + s, y - s * 0.3);
      ctx.lineTo(x + s * 0.6, y + s * 0.7);
      ctx.closePath();
      ctx.fill();
    }
    speckle(ctx, T, T, [shade(base, 1.25), shade(base, 0.7)], 18, r, 1);
    if (b.style === 'ore' && b.accent) paintGems(ctx, hex(b.accent), r, 5, 0, 0, T, T);
    if (b.style === 'bedrock') speckle(ctx, T, T, [[10, 8, 12]], 40, r, 2);
  }
  // bevels on exposed edges: light from the north-west
  const hi = 'rgba(255,255,255,0.28)';
  const lo = 'rgba(0,0,0,0.32)';
  if (!(mask & 1)) {
    ctx.fillStyle = hi;
    ctx.fillRect(0, 0, T, 2);
  }
  if (!(mask & 8)) {
    ctx.fillStyle = hi;
    ctx.fillRect(0, 0, 2, T);
  }
  if (!(mask & 2)) {
    ctx.fillStyle = lo;
    ctx.fillRect(T - 2, 0, 2, T);
  }
  if (!(mask & 4)) {
    ctx.fillStyle = lo;
    ctx.fillRect(0, T - 2, T, 2);
  }
  return c;
}

function paintGems(ctx: CanvasRenderingContext2D, col: RGB, r: () => number, n: number, x0: number, y0: number, w: number, h: number): void {
  for (let k = 0; k < n; k++) {
    const x = x0 + 3 + r() * (w - 6);
    const y = y0 + 3 + r() * (h - 6);
    const s = 1.5 + r() * 2;
    ctx.fillStyle = css(shade(col, 0.6));
    ctx.beginPath();
    ctx.moveTo(x, y - s - 1);
    ctx.lineTo(x + s + 1, y);
    ctx.lineTo(x, y + s + 1);
    ctx.lineTo(x - s - 1, y);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = css(col);
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.lineTo(x + s, y);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x - s, y);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(x - 1, y - s + 1, 1, 1);
  }
}

/** Front (south) face of a cliff block. edges bit 1 = left neighbour also shows a front, 2 = right. */
export function paintCliffFront(b: BlockDef, edges: number, variant: number): HTMLCanvasElement {
  const [c, ctx] = canvas(T, FRONT);
  const r = prng(variant * 53 + b.id.charCodeAt(0) * 7);
  const base = shade(hex(b.color), 0.7);
  const g = ctx.createLinearGradient(0, 0, 0, FRONT);
  g.addColorStop(0, css(shade(base, 1.05)));
  g.addColorStop(1, css(shade(base, 0.65)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, T, FRONT);
  if (b.style === 'wall') {
    const plank = b.tool === 'axe';
    ctx.fillStyle = css(shade(base, 0.6));
    if (plank) for (let x = 0; x < T; x += 8) ctx.fillRect(x, 0, 1, FRONT);
    else for (let y = 0; y < FRONT; y += 7) {
      ctx.fillRect(0, y, T, 1);
      for (let x = ((y / 7) % 2) * 8; x < T; x += 16) ctx.fillRect(x, y, 1, 7);
    }
  } else if (b.style === 'glass') {
    ctx.clearRect(0, 0, T, FRONT);
    ctx.fillStyle = css(hex(b.color), 0.4);
    ctx.fillRect(0, 0, T, FRONT);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillRect(5, 2, 2, FRONT - 6);
  } else {
    // vertical strata and cracks
    for (let k = 0; k < 6; k++) {
      ctx.strokeStyle = css(shade(base, 0.7 + r() * 0.15), 0.8);
      ctx.beginPath();
      const x = r() * T;
      ctx.moveTo(x, 0);
      ctx.lineTo(x + (r() - 0.5) * 4, FRONT);
      ctx.stroke();
    }
    ctx.fillStyle = css(shade(base, 1.2), 0.5);
    for (let k = 0; k < 4; k++) ctx.fillRect(r() * T, 2 + r() * (FRONT - 6), 3 + r() * 5, 1);
    if (b.style === 'ore' && b.accent) paintGems(ctx, hex(b.accent), r, 3, 0, 2, T, FRONT - 4);
  }
  if (!(edges & 1)) {
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(0, 0, 2, FRONT);
  }
  if (!(edges & 2)) {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(T - 2, 0, 2, FRONT);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(0, FRONT - 2, T, 2);
  return c;
}

export const CLIFF_STYLES = new Set(['rock', 'ore', 'wall', 'glass', 'bedrock']);

function groundShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, a = 0.32): void {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
  g.addColorStop(0, `rgba(0,0,0,${a})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.restore();
  ctx.fill();
}

function leafBlob(ctx: CanvasRenderingContext2D, x: number, y: number, rad: number, dark: RGB, mid: RGB, light: RGB, r: () => number, snow = 0): void {
  // a clump of leaves: dark base, mid body, lit top-left, leaf flecks
  ctx.fillStyle = css(dark);
  ctx.beginPath();
  ctx.arc(x, y + 1.5, rad, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(x - rad * 0.35, y - rad * 0.4, rad * 0.1, x, y, rad);
  g.addColorStop(0, css(light));
  g.addColorStop(0.55, css(mid));
  g.addColorStop(1, css(shade(mid, 0.8)));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, rad * 0.94, 0, Math.PI * 2);
  ctx.fill();
  for (let k = 0; k < rad * 2.2; k++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * rad * 0.85;
    const px = x + Math.cos(a) * d;
    const py = y + Math.sin(a) * d;
    const lit = py < y - rad * 0.1 && px < x + rad * 0.2;
    ctx.fillStyle = css(lit ? shade(light, 1.08) : shade(mid, 0.78), 0.9);
    ctx.beginPath();
    ctx.ellipse(px, py, 1.8, 1.1, a, 0, Math.PI * 2);
    ctx.fill();
  }
  if (snow > 0) {
    ctx.fillStyle = `rgba(250,252,255,${0.9 * snow})`;
    ctx.beginPath();
    ctx.ellipse(x - rad * 0.15, y - rad * 0.5, rad * 0.75, rad * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

const SEASON_LEAVES: Record<string, [RGB, RGB, RGB][]> = {
  spring: [[[38, 92, 38], [76, 150, 62], [140, 205, 100]]],
  summer: [[[30, 74, 34], [60, 128, 52], [110, 180, 80]]],
  autumn: [[[120, 46, 18], [205, 108, 40], [244, 176, 74]], [[110, 30, 22], [190, 64, 40], [236, 120, 72]], [[120, 92, 20], [210, 170, 50], [246, 216, 98]]],
  winter: [[[30, 74, 34], [60, 128, 52], [110, 180, 80]]],
};

/** Trees: 96×128 canvas, trunk base at (48, 116). */
export function paintTree(b: BlockDef, season: number, variant: number): BlockArt {
  const W = 96;
  const H = 128;
  if (PREHISTORIC_TREES.has(b.variant ?? '')) return { canvas: paintPrehistoricTree(b, season, variant), ox: W / 2 - T / 2, oy: 116 - T + 4 };
  const [c, ctx] = canvas(W, H);
  const r = prng(variant * 977 + b.id.length * 41 + season);
  const v = b.variant ?? 'oak';
  const bark = hex(b.color);
  const leaf = hex(b.colorAlt);
  const leafLight = hex(b.accent ?? b.colorAlt);
  const bx = 48;
  const by = 116;
  const seasonName = (['spring', 'summer', 'autumn', 'winter'] as const)[season]!;
  const evergreen = v === 'pine' || v === 'palm' || v === 'jungle';
  const bare = season === 3 && !evergreen;
  const snow = season === 3 ? 1 : 0;
  groundShadow(ctx, bx + 6, by + 2, v === 'jungle' ? 34 : 26, 9, 0.38);
  // roots + trunk
  const trunk = (w: number, h: number, lean = 0) => {
    const g = ctx.createLinearGradient(bx - w, 0, bx + w, 0);
    g.addColorStop(0, css(shade(bark, 1.18)));
    g.addColorStop(0.6, css(bark));
    g.addColorStop(1, css(shade(bark, 0.62)));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(bx - w - 3, by);
    ctx.quadraticCurveTo(bx - w, by - 6, bx - w * 0.7 + lean, by - h);
    ctx.lineTo(bx + w * 0.7 + lean, by - h);
    ctx.quadraticCurveTo(bx + w, by - 6, bx + w + 3, by);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = css(shade(bark, 0.55), 0.7);
    for (let k = 0; k < 5; k++) {
      const x = bx - w * 0.6 + r() * w * 1.2;
      ctx.beginPath();
      ctx.moveTo(x, by - 2 - r() * 6);
      ctx.lineTo(x + lean * 0.3, by - h * (0.4 + r() * 0.5));
      ctx.stroke();
    }
    if (v === 'birch') {
      ctx.fillStyle = 'rgba(30,26,24,0.8)';
      for (let k = 0; k < 7; k++) ctx.fillRect(bx - w * 0.6 + r() * w * 0.9, by - 6 - r() * (h - 10), 3 + r() * 3, 1.5);
    }
  };
  const pal = SEASON_LEAVES[seasonName]!;
  const leaves = (dark: RGB, mid: RGB, light: RGB) => {
    // tint content colours by season palette (keeps pack colours meaningful)
    const sp = pal[Math.floor(r() * pal.length)]!;
    const k = evergreen ? 0 : season === 2 ? 0.85 : 0.35;
    return [mix(dark, sp[0], k), mix(mid, sp[1], k), mix(light, sp[2], k)] as [RGB, RGB, RGB];
  };
  if (v === 'pine') {
    trunk(4, 26);
    const [d, m, l] = leaves(shade(leaf, 0.7), leaf, leafLight);
    for (let tier = 0; tier < 5; tier++) {
      const ty = by - 18 - tier * 17;
      const w = 30 - tier * 5.5;
      ctx.fillStyle = css(d);
      ctx.beginPath();
      ctx.moveTo(bx, ty - 28);
      ctx.lineTo(bx + w, ty + 2);
      ctx.lineTo(bx - w, ty + 2);
      ctx.closePath();
      ctx.fill();
      const g = ctx.createLinearGradient(bx - w, 0, bx + w, 0);
      g.addColorStop(0, css(l));
      g.addColorStop(0.5, css(m));
      g.addColorStop(1, css(shade(m, 0.7)));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(bx, ty - 26);
      ctx.lineTo(bx + w - 3, ty - 1);
      ctx.lineTo(bx - w + 3, ty - 1);
      ctx.closePath();
      ctx.fill();
      for (let k = 0; k < 14; k++) {
        ctx.fillStyle = css(r() < 0.5 ? l : d, 0.8);
        ctx.fillRect(bx - w * 0.8 + r() * w * 1.6, ty - 4 - r() * 18, 2, 1);
      }
      if (snow) {
        ctx.fillStyle = 'rgba(250,252,255,0.92)';
        ctx.beginPath();
        ctx.moveTo(bx, ty - 26);
        ctx.lineTo(bx + w * 0.5, ty - 12);
        ctx.lineTo(bx - w * 0.6, ty - 10);
        ctx.closePath();
        ctx.fill();
      }
    }
  } else if (v === 'palm') {
    // curved trunk with rings
    ctx.strokeStyle = css(bark);
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + 14, by - 50, bx + 6, by - 92);
    ctx.stroke();
    ctx.strokeStyle = css(shade(bark, 0.6));
    ctx.lineWidth = 1;
    for (let k = 1; k < 12; k++) {
      const t = k / 12;
      const x = (1 - t) * (1 - t) * bx + 2 * (1 - t) * t * (bx + 14) + t * t * (bx + 6);
      const y = (1 - t) * (1 - t) * by + 2 * (1 - t) * t * (by - 50) + t * t * (by - 92);
      ctx.beginPath();
      ctx.moveTo(x - 4, y);
      ctx.lineTo(x + 4, y + 1);
      ctx.stroke();
    }
    const top = { x: bx + 6, y: by - 94 };
    for (let k = 0; k < 7; k++) {
      const a = -Math.PI / 2 + (k - 3) * 0.55 + (r() - 0.5) * 0.2;
      const len = 34 + r() * 8;
      const ex = top.x + Math.cos(a) * len;
      const ey = top.y + Math.sin(a) * len * 0.55 + len * 0.45;
      ctx.strokeStyle = css(shade(leaf, 0.7));
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.quadraticCurveTo(top.x + Math.cos(a) * len * 0.6, top.y + Math.sin(a) * len * 0.6 - 6, ex, ey);
      ctx.stroke();
      ctx.strokeStyle = css(leafLight);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.fillStyle = '#5a3a20';
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.arc(top.x - 3 + k * 3, top.y + 4, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    const big = v === 'jungle';
    const flat = v === 'acacia';
    trunk(big ? 9 : v === 'birch' ? 4.5 : 6, big ? 60 : flat ? 46 : 40, flat ? 4 : 0);
    if (bare) {
      // bare branches with snow
      ctx.strokeStyle = css(shade(bark, 0.85));
      ctx.lineCap = 'round';
      const branch = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
        const ex = x + Math.cos(a) * len;
        const ey = y + Math.sin(a) * len;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        if (snow && w > 1.5) {
          ctx.strokeStyle = 'rgba(250,252,255,0.85)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(x, y - w * 0.4);
          ctx.lineTo(ex, ey - w * 0.4);
          ctx.stroke();
          ctx.strokeStyle = css(shade(bark, 0.85));
        }
        if (depth > 0) {
          branch(ex, ey, a - 0.45 - r() * 0.2, len * 0.72, w * 0.68, depth - 1);
          branch(ex, ey, a + 0.45 + r() * 0.2, len * 0.68, w * 0.66, depth - 1);
        }
      };
      branch(bx, by - 38, -Math.PI / 2, 18, 5, 3);
    } else {
      const [d, m, l] = leaves(shade(leaf, 0.66), leaf, leafLight);
      const clumps: [number, number, number][] = [];
      if (flat) {
        for (let k = 0; k < 7; k++) clumps.push([bx - 28 + k * 9.5 + 4, by - 56 - r() * 8, 11 + r() * 3]);
      } else {
        const cy = by - (big ? 78 : 64);
        const rad = big ? 30 : v === 'birch' ? 20 : 25;
        const n = big ? 12 : 9;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + r();
          const dd = rad * (0.4 + r() * 0.55);
          clumps.push([bx + Math.cos(a) * dd, cy + Math.sin(a) * dd * 0.75, rad * (0.45 + r() * 0.25)]);
        }
        clumps.push([bx, cy - rad * 0.3, rad * 0.62]);
      }
      clumps.sort((a, b2) => a[1] - b2[1]);
      for (const [x, y, rad] of clumps) leafBlob(ctx, x, y, rad, d, m, l, r, snow * 0.6);
      if (b.id.includes('oak') && season === 1 && variant % 2 === 0) {
        // a few apples in summer
        for (let k = 0; k < 4; k++) {
          ctx.fillStyle = '#c8322a';
          ctx.beginPath();
          ctx.arc(bx - 18 + r() * 36, by - 74 + r() * 26, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (big) {
        ctx.strokeStyle = 'rgba(40,90,40,0.8)';
        for (let k = 0; k < 4; k++) {
          const x = bx - 22 + r() * 44;
          ctx.beginPath();
          ctx.moveTo(x, by - 70);
          ctx.quadraticCurveTo(x + 3, by - 50, x - 2, by - 34 - r() * 12);
          ctx.stroke();
        }
      }
    }
  }
  return { canvas: c, ox: W / 2 - T / 2, oy: by - T + 4 };
}

/** Everything else that stands on a tile (bushes, plants, furniture, stairs…). Anchored so the tile is at (ox, oy). */
export function paintObject(b: BlockDef, variant: number, frame = 0, season = 1): BlockArt {
  const W = 48;
  const H = 64;
  if (b.style === 'horsetail' || b.style === 'fern') return { canvas: paintPrehistoricPlant(b, variant, season), ox: (W - T) / 2, oy: H - T - 2 };
  const [c, ctx] = canvas(W, H);
  const r = prng(variant * 313 + b.id.length * 7 + b.id.charCodeAt(0));
  const base = hex(b.color);
  const alt = hex(b.colorAlt);
  const acc = b.accent ? hex(b.accent) : shade(base, 1.3);
  const cx = W / 2;
  const gy = H - 10; // ground line (tile centre-bottom)
  switch (b.style) {
    case 'boulder': {
      groundShadow(ctx, cx + 3, gy + 1, 15, 5);
      const g = ctx.createRadialGradient(cx - 5, gy - 14, 2, cx, gy - 8, 16);
      g.addColorStop(0, css(shade(base, 1.25)));
      g.addColorStop(0.6, css(base));
      g.addColorStop(1, css(shade(alt, 0.7)));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cx - 14, gy);
      ctx.quadraticCurveTo(cx - 16, gy - 16, cx - 3, gy - 20);
      ctx.quadraticCurveTo(cx + 13, gy - 21, cx + 15, gy - 6);
      ctx.quadraticCurveTo(cx + 15, gy + 1, cx - 14, gy);
      ctx.fill();
      speckle(ctx, W, H, [shade(base, 0.75)], 0, r);
      ctx.strokeStyle = css(shade(base, 0.6), 0.7);
      ctx.beginPath();
      ctx.moveTo(cx - 4, gy - 18);
      ctx.lineTo(cx + 1, gy - 9);
      ctx.lineTo(cx + 7, gy - 7);
      ctx.stroke();
      break;
    }
    case 'crystal': {
      groundShadow(ctx, cx + 2, gy, 14, 4);
      const col = acc;
      for (let k = 0; k < 5; k++) {
        const x = cx - 12 + k * 6 + (r() - 0.5) * 3;
        const h = 16 + r() * 20;
        const w = 4 + r() * 2;
        const lean = (r() - 0.5) * 8;
        ctx.fillStyle = css(shade(col, 0.6));
        ctx.beginPath();
        ctx.moveTo(x - w, gy);
        ctx.lineTo(x + lean, gy - h);
        ctx.lineTo(x + w, gy);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = css(col, 0.95);
        ctx.beginPath();
        ctx.moveTo(x - w * 0.4, gy);
        ctx.lineTo(x + lean, gy - h);
        ctx.lineTo(x + w * 0.8, gy - 2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.fillRect(x + lean * 0.6 - 1, gy - h * 0.7, 1, h * 0.4);
      }
      break;
    }
    case 'bush': {
      groundShadow(ctx, cx + 3, gy + 1, 17, 5);
      const snow = season === 3 ? 0.7 : 0;
      leafBlob(ctx, cx - 7, gy - 9, 9, shade(base, 0.7), base, alt, r, snow);
      leafBlob(ctx, cx + 7, gy - 10, 9, shade(base, 0.7), base, alt, r, snow);
      leafBlob(ctx, cx, gy - 16, 10, shade(base, 0.7), base, alt, r, snow);
      if (season !== 3) for (let k = 0; k < 9; k++) {
        ctx.fillStyle = css(acc);
        const x = cx - 12 + r() * 24;
        const y = gy - 20 + r() * 14;
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillRect(x - 1, y - 1, 1, 1);
      }
      break;
    }
    case 'cactus': {
      groundShadow(ctx, cx + 4, gy + 1, 11, 4);
      const body = (x: number, y: number, w: number, h: number) => {
        const g = ctx.createLinearGradient(x - w, 0, x + w, 0);
        g.addColorStop(0, css(shade(base, 1.2)));
        g.addColorStop(0.5, css(base));
        g.addColorStop(1, css(shade(alt, 0.7)));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(x - w, y - h, w * 2, h, w);
        ctx.fill();
        ctx.strokeStyle = css(shade(base, 0.7), 0.6);
        ctx.beginPath();
        ctx.moveTo(x, y - h + 3);
        ctx.lineTo(x, y - 2);
        ctx.stroke();
      };
      body(cx, gy, 6, 44);
      body(cx - 11, gy - 18, 4, 16);
      ctx.fillStyle = css(base);
      ctx.fillRect(cx - 11, gy - 22, 8, 5);
      body(cx + 11, gy - 24, 4, 14);
      ctx.fillRect(cx + 4, gy - 28, 8, 5);
      ctx.fillStyle = css(acc);
      ctx.beginPath();
      ctx.arc(cx, gy - 45, 3, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'plant': {
      const n = b.id === 'reeds' ? 7 : 10;
      for (let k = 0; k < n; k++) {
        const x = cx - 11 + r() * 22;
        const h = (b.id === 'reeds' ? 16 : 8) + r() * 8;
        ctx.strokeStyle = css(r() < 0.5 ? base : alt);
        ctx.lineWidth = b.id === 'reeds' ? 1.6 : 1.2;
        ctx.beginPath();
        ctx.moveTo(x, gy);
        ctx.quadraticCurveTo(x + (r() - 0.5) * 6, gy - h * 0.6, x + (r() - 0.5) * 8, gy - h);
        ctx.stroke();
        if (b.id === 'reeds' && k % 2 === 0) {
          ctx.fillStyle = css(acc);
          ctx.beginPath();
          ctx.ellipse(x, gy - h + 2, 1.6, 3.5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case 'flower': {
      for (let k = 0; k < 3; k++) {
        const x = cx - 8 + k * 8 + (r() - 0.5) * 3;
        const h = 8 + r() * 6;
        ctx.strokeStyle = css(base);
        ctx.beginPath();
        ctx.moveTo(x, gy);
        ctx.lineTo(x, gy - h);
        ctx.stroke();
        const petals = [acc, [255, 255, 255], [240, 140, 180]][(variant + k) % 3] as RGB;
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * Math.PI * 2;
          ctx.fillStyle = css(petals);
          ctx.beginPath();
          ctx.ellipse(x + Math.cos(a) * 2.4, gy - h + Math.sin(a) * 2.4, 2, 1.4, a, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#f6c33a';
        ctx.beginPath();
        ctx.arc(x, gy - h, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'mushroom': {
      for (let k = 0; k < 2 + (variant % 2); k++) {
        const x = cx - 7 + k * 8;
        const s = 5 + r() * 3;
        groundShadow(ctx, x + 1, gy, s, 2);
        ctx.fillStyle = css(alt);
        ctx.fillRect(x - 1.5, gy - s - 2, 3, s + 2);
        const g = ctx.createRadialGradient(x - 2, gy - s - 4, 0.5, x, gy - s - 2, s);
        g.addColorStop(0, css(shade(base, 1.3)));
        g.addColorStop(1, css(base));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(x, gy - s - 2, s, s * 0.6, 0, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = css(acc);
        for (let d = 0; d < 3; d++) ctx.fillRect(x - s * 0.6 + r() * s * 1.2, gy - s - 4 + r() * 2, 1.5, 1.5);
      }
      break;
    }
    case 'torch': {
      groundShadow(ctx, cx + 1, gy, 5, 2);
      ctx.fillStyle = css(base);
      ctx.fillRect(cx - 1.5, gy - 20, 3, 20);
      ctx.fillStyle = css(shade(base, 0.6));
      ctx.fillRect(cx - 2.5, gy - 22, 5, 3);
      const fl = [0, 1.5, -1][frame % 3]!;
      const g = ctx.createRadialGradient(cx, gy - 27, 0, cx, gy - 27, 12);
      g.addColorStop(0, 'rgba(255,220,140,0.55)');
      g.addColorStop(1, 'rgba(255,160,60,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - 12, gy - 40, 24, 24);
      ctx.fillStyle = css(acc);
      ctx.beginPath();
      ctx.moveTo(cx - 3.5, gy - 22);
      ctx.quadraticCurveTo(cx - 4, gy - 30, cx + fl, gy - 34);
      ctx.quadraticCurveTo(cx + 4, gy - 29, cx + 3.5, gy - 22);
      ctx.fill();
      ctx.fillStyle = '#fff2b0';
      ctx.beginPath();
      ctx.ellipse(cx + fl * 0.3, gy - 25, 1.6, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'workbench': {
      groundShadow(ctx, cx + 2, gy + 1, 18, 5);
      ctx.fillStyle = css(shade(base, 0.6));
      ctx.fillRect(cx - 14, gy - 12, 3, 12);
      ctx.fillRect(cx + 11, gy - 12, 3, 12);
      ctx.fillStyle = css(base);
      ctx.fillRect(cx - 16, gy - 20, 32, 9);
      ctx.fillStyle = css(shade(base, 1.2));
      ctx.fillRect(cx - 16, gy - 20, 32, 2);
      ctx.fillStyle = css(shade(base, 0.7));
      for (let x = -16; x < 16; x += 8) ctx.fillRect(cx + x, gy - 20, 1, 9);
      // tools on top
      ctx.fillStyle = '#9aa0a8';
      ctx.fillRect(cx - 10, gy - 23, 8, 2);
      ctx.fillStyle = '#6a4a2c';
      ctx.fillRect(cx + 2, gy - 24, 9, 2);
      ctx.fillStyle = '#c9cdd2';
      ctx.fillRect(cx + 9, gy - 26, 3, 5);
      break;
    }
    case 'furnace': {
      groundShadow(ctx, cx + 2, gy + 1, 17, 5);
      ctx.fillStyle = css(base);
      ctx.beginPath();
      ctx.roundRect(cx - 14, gy - 30, 28, 30, 6);
      ctx.fill();
      ctx.strokeStyle = css(shade(base, 0.65));
      for (let y = gy - 26; y < gy; y += 7) {
        ctx.beginPath();
        ctx.moveTo(cx - 14, y);
        ctx.lineTo(cx + 14, y);
        ctx.stroke();
      }
      ctx.fillStyle = '#1a1210';
      ctx.beginPath();
      ctx.roundRect(cx - 7, gy - 14, 14, 12, 5);
      ctx.fill();
      const glow = ctx.createRadialGradient(cx, gy - 7, 0, cx, gy - 7, 8);
      glow.addColorStop(0, frame % 2 ? '#ffd070' : '#ffb040');
      glow.addColorStop(1, 'rgba(255,90,20,0.2)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.roundRect(cx - 6, gy - 12, 12, 9, 4);
      ctx.fill();
      ctx.fillStyle = css(shade(base, 0.5));
      ctx.fillRect(cx + 4, gy - 38, 6, 9);
      break;
    }
    case 'chest': {
      groundShadow(ctx, cx + 2, gy + 1, 15, 4);
      ctx.fillStyle = css(base);
      ctx.fillRect(cx - 13, gy - 16, 26, 16);
      ctx.fillStyle = css(shade(base, 1.15));
      ctx.beginPath();
      ctx.roundRect(cx - 14, gy - 22, 28, 8, 4);
      ctx.fill();
      ctx.fillStyle = css(acc);
      ctx.fillRect(cx - 14, gy - 15, 28, 2);
      ctx.fillRect(cx - 2, gy - 17, 4, 6);
      break;
    }
    case 'fence': {
      groundShadow(ctx, cx + 2, gy, 16, 3, 0.25);
      ctx.fillStyle = css(base);
      ctx.fillRect(cx - 16, gy - 16, 32, 3);
      ctx.fillRect(cx - 16, gy - 9, 32, 3);
      for (const x of [-12, 9]) {
        ctx.fillStyle = css(shade(base, 1.1));
        ctx.fillRect(cx + x, gy - 22, 4, 22);
        ctx.fillStyle = css(shade(base, 0.7));
        ctx.fillRect(cx + x + 3, gy - 22, 1, 22);
      }
      break;
    }
    case 'stairs_down': {
      // a dark shaft with the top of a ladder
      ctx.fillStyle = '#0a0706';
      ctx.beginPath();
      ctx.roundRect(cx - 14, gy - 30, 28, 26, 4);
      ctx.fill();
      ctx.strokeStyle = '#5a3e24';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - 7, gy - 6);
      ctx.lineTo(cx - 7, gy - 28);
      ctx.moveTo(cx + 7, gy - 6);
      ctx.lineTo(cx + 7, gy - 28);
      ctx.stroke();
      ctx.lineWidth = 2;
      for (let y = gy - 25; y < gy - 6; y += 5) {
        ctx.beginPath();
        ctx.moveTo(cx - 7, y);
        ctx.lineTo(cx + 7, y);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(cx - 14, gy - 30, 28, 26, 4);
      ctx.stroke();
      break;
    }
    case 'stairs_up': {
      const g = ctx.createRadialGradient(cx, gy - 40, 2, cx, gy - 30, 22);
      g.addColorStop(0, 'rgba(255,245,210,0.55)');
      g.addColorStop(1, 'rgba(255,245,210,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = css(base);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - 7, gy);
      ctx.lineTo(cx - 5, gy - 50);
      ctx.moveTo(cx + 7, gy);
      ctx.lineTo(cx + 9, gy - 50);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = css(shade(base, 1.2));
      for (let y = gy - 4; y > gy - 48; y -= 6) {
        ctx.beginPath();
        ctx.moveTo(cx - 6, y);
        ctx.lineTo(cx + 8, y);
        ctx.stroke();
      }
      break;
    }
    case 'door':
    default: {
      ctx.fillStyle = css(base);
      ctx.fillRect(cx - 12, gy - 24, 24, 24);
    }
  }
  return { canvas: c, ox: (W - T) / 2, oy: H - T - 2 };
}

// ================================================================ characters
export const CHAR_W = 40;
export const CHAR_H = 60;

/** Draw a character. dir: 0 down,1 left,2 right,3 up. frame 0 idle, 1-4 walk, 5-6 swing. */
export function paintCharacter(a: Appearance, dir: number, frame: number): HTMLCanvasElement {
  const [c, ctx] = canvas(CHAR_W, CHAR_H);
  const flip = dir === 2;
  if (flip) {
    ctx.translate(CHAR_W, 0);
    ctx.scale(-1, 1);
  }
  const side = dir === 1 || dir === 2;
  const back = dir === 3;
  const skin = hex(a.skin);
  const hair = hex(a.hair);
  const shirt = hex(a.shirt);
  const pants = hex(a.pants);
  const shoes = hex(a.shoes);
  const cx = CHAR_W / 2;
  const foot = CHAR_H - 4;
  const walk = frame >= 1 && frame <= 4 ? Math.sin(((frame - 1) / 4) * Math.PI * 2) : 0;
  const bob = frame >= 1 && frame <= 4 ? -Math.abs(walk) * 1.2 : 0;
  const broad = a.body ? 1.5 : 0;
  groundShadow(ctx, cx, foot, 11, 3.5, 0.35);
  const outline = 'rgba(30,20,16,0.85)';
  // legs
  const leg = (x: number, swing: number, near: boolean) => {
    ctx.fillStyle = css(shade(pants, near ? 1 : 0.8));
    ctx.beginPath();
    ctx.roundRect(x - 2.6, foot - 13 + bob, 5.2, 11 + (side ? 0 : swing * 1.5), 2);
    ctx.fill();
    ctx.fillStyle = css(shoes);
    ctx.beginPath();
    ctx.roundRect(x - 3 + (side ? swing * 2.5 : 0), foot - 3.5 + (side ? 0 : swing * 1.2), side ? 7 : 6, 4, 2);
    ctx.fill();
  };
  if (side) {
    leg(cx - 1, -walk, false);
    leg(cx + 1, walk, true);
  } else {
    leg(cx - 3.5, walk, true);
    leg(cx + 3.5, -walk, true);
  }
  // torso
  const ty = foot - 26 + bob;
  const tg = ctx.createLinearGradient(cx - 8, 0, cx + 8, 0);
  tg.addColorStop(0, css(shade(shirt, 1.12)));
  tg.addColorStop(1, css(shade(shirt, 0.78)));
  ctx.fillStyle = tg;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(cx - (side ? 5.5 : 7.5) - broad / 2, ty, (side ? 11 : 15) + broad, 14, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = css(shade(pants, 0.7));
  ctx.fillRect(cx - (side ? 5.5 : 7.5) - broad / 2, ty + 12, (side ? 11 : 15) + broad, 2);
  // arms
  const swing = frame === 5 ? -1 : frame === 6 ? 1 : 0;
  const arm = (x: number, phase: number) => {
    ctx.save();
    ctx.translate(x, ty + 2);
    ctx.rotate(swing ? swing * 1.1 : phase * 0.5);
    ctx.fillStyle = css(shade(shirt, 0.92));
    ctx.beginPath();
    ctx.roundRect(-2.2, 0, 4.4, 9, 2);
    ctx.fill();
    ctx.fillStyle = css(skin);
    ctx.beginPath();
    ctx.arc(0, 10.5, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  if (side) arm(cx + 1, walk);
  else {
    arm(cx - 8.5 - broad / 2, walk);
    arm(cx + 8.5 + broad / 2, -walk);
  }
  // head
  const hy = ty - 10;
  ctx.fillStyle = css(skin);
  ctx.strokeStyle = outline;
  ctx.beginPath();
  ctx.ellipse(cx + (side ? 1 : 0), hy, 8.5, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.beginPath();
  ctx.ellipse(cx + 3, hy + 3, 5, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  // face
  if (!back) {
    ctx.fillStyle = '#20160f';
    if (side) {
      ctx.fillRect(cx + 5, hy - 1, 2, 3);
    } else {
      ctx.fillRect(cx - 4, hy - 1, 2, 3);
      ctx.fillRect(cx + 2, hy - 1, 2, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(cx - 4, hy - 1, 1, 1);
      ctx.fillRect(cx + 2, hy - 1, 1, 1);
      ctx.fillStyle = 'rgba(220,110,100,0.35)';
      ctx.fillRect(cx - 6, hy + 2.5, 2.5, 1.5);
      ctx.fillRect(cx + 3.5, hy + 2.5, 2.5, 1.5);
      ctx.strokeStyle = 'rgba(80,40,30,0.7)';
      ctx.beginPath();
      ctx.moveTo(cx - 1.5, hy + 4.5);
      ctx.quadraticCurveTo(cx, hy + 5.5, cx + 1.5, hy + 4.5);
      ctx.stroke();
    }
  }
  // hair
  ctx.fillStyle = css(hair);
  const hs = a.hairStyle % 8;
  const hl = shade(hair, 1.3);
  ctx.beginPath();
  if (hs === 6) {
    // bald: just a shine
  } else if (back) {
    ctx.ellipse(cx, hy - 1, 9, 9, 0, 0, Math.PI * 2);
  } else {
    ctx.ellipse(cx + (side ? 0 : 0), hy - 4, 9.2, 6.5, 0, Math.PI, 0);
    if (side) ctx.rect(cx - 8.5, hy - 4, 7, 7);
  }
  ctx.fill();
  if (hs === 1 || hs === 4) {
    // long hair / ponytail
    ctx.beginPath();
    if (side) ctx.roundRect(cx - 9, hy - 3, 6, hs === 1 ? 14 : 7, 3);
    else ctx.roundRect(cx - 9, hy - 3, 18, back ? 15 : hs === 1 ? 12 : 4, 4);
    ctx.fill();
    if (hs === 4 && (side || back)) {
      ctx.beginPath();
      ctx.ellipse(cx - (side ? 10 : 0), hy + (back ? 8 : 2), 3, 6, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (hs === 2) {
    // spiky
    for (let k = -3; k <= 3; k++) {
      ctx.beginPath();
      ctx.moveTo(cx + k * 2.6 - 2, hy - 7);
      ctx.lineTo(cx + k * 3, hy - 13 - Math.abs(k % 2) * 2);
      ctx.lineTo(cx + k * 2.6 + 2, hy - 7);
      ctx.fill();
    }
  } else if (hs === 3) {
    // bob
    ctx.beginPath();
    ctx.roundRect(cx - 9.5, hy - 5, 19, back ? 12 : 9, 4);
    ctx.fill();
    if (!back && !side) {
      ctx.fillStyle = css(skin);
      ctx.fillRect(cx - 6, hy - 2, 12, 9);
      ctx.fillStyle = '#20160f';
      ctx.fillRect(cx - 4, hy - 1, 2, 3);
      ctx.fillRect(cx + 2, hy - 1, 2, 3);
      ctx.fillStyle = css(hair);
    }
  } else if (hs === 5) {
    // mohawk
    ctx.beginPath();
    ctx.roundRect(cx - 2, hy - 14, 4, 10, 2);
    ctx.fill();
  } else if (hs === 7) {
    // braids
    ctx.beginPath();
    ctx.roundRect(cx - 10, hy - 2, 3, 13, 1.5);
    ctx.roundRect(cx + 7, hy - 2, 3, 13, 1.5);
    ctx.fill();
  }
  if (hs !== 6) {
    ctx.fillStyle = css(hl, 0.6);
    ctx.beginPath();
    ctx.ellipse(cx - 3, hy - 7, 3, 1.2, -0.3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.beginPath();
    ctx.ellipse(cx - 3, hy - 6, 3, 1.5, -0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

// ===================================================================== items
export function paintItemIcon(it: ItemDef, blockArt?: HTMLCanvasElement | null): HTMLCanvasElement {
  const [c, ctx] = canvas(T, T);
  const col = it.color ? hex(it.color) : [180, 160, 120] as RGB;
  const r = prng(it.id.length * 37 + it.id.charCodeAt(0));
  const wood: RGB = [140, 96, 56];
  const icon = it.icon ?? (it.tool ? it.tool.type : 'block');
  const tool = (head: () => void) => {
    ctx.save();
    ctx.translate(16, 16);
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = css(wood);
    ctx.fillRect(-1.8, -4, 3.6, 18);
    ctx.fillStyle = css(shade(wood, 0.6));
    ctx.fillRect(0.8, -4, 1, 18);
    head();
    ctx.restore();
  };
  switch (icon) {
    case 'pickaxe':
      tool(() => {
        ctx.fillStyle = css(col);
        ctx.beginPath();
        ctx.moveTo(-13, -2);
        ctx.quadraticCurveTo(0, -11, 13, -2);
        ctx.lineTo(11, 0);
        ctx.quadraticCurveTo(0, -6, -11, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.fillRect(-7, -6, 8, 1);
      });
      break;
    case 'axe':
      tool(() => {
        ctx.fillStyle = css(col);
        ctx.beginPath();
        ctx.moveTo(1, -6);
        ctx.lineTo(10, -10);
        ctx.quadraticCurveTo(13, -3, 10, 4);
        ctx.lineTo(1, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.fillRect(9, -8, 1, 9);
      });
      break;
    case 'hammer':
      tool(() => {
        ctx.fillStyle = css(shade(col, 0.8));
        ctx.fillRect(-7, -10, 14, 7);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(-7, -10, 14, 2);
      });
      break;
    case 'hoe':
      tool(() => {
        ctx.fillStyle = css(col);
        ctx.fillRect(-1, -8, 10, 4);
      });
      break;
    case 'bar': {
      ctx.fillStyle = css(shade(col, 0.7));
      ctx.beginPath();
      ctx.moveTo(4, 22);
      ctx.lineTo(9, 13);
      ctx.lineTo(27, 13);
      ctx.lineTo(28, 22);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.moveTo(9, 13);
      ctx.lineTo(12, 9);
      ctx.lineTo(25, 9);
      ctx.lineTo(27, 13);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(13, 10, 9, 1);
      break;
    }
    case 'ore':
    case 'stone':
    case 'lump': {
      const base: RGB = icon === 'lump' ? [40, 40, 44] : [130, 124, 118];
      ctx.fillStyle = css(base);
      ctx.beginPath();
      ctx.moveTo(6, 22);
      ctx.lineTo(9, 10);
      ctx.lineTo(19, 7);
      ctx.lineTo(27, 14);
      ctx.lineTo(25, 24);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = css(shade(base, 1.3));
      ctx.fillRect(10, 11, 7, 2);
      if (icon === 'ore') paintGems(ctx, col, r, 4, 8, 9, 16, 14);
      break;
    }
    case 'shard':
      ctx.fillStyle = css(shade(col, 0.6));
      ctx.beginPath();
      ctx.moveTo(16, 3);
      ctx.lineTo(24, 16);
      ctx.lineTo(16, 29);
      ctx.lineTo(8, 16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.moveTo(16, 5);
      ctx.lineTo(21, 16);
      ctx.lineTo(16, 26);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(15, 8, 1, 8);
      break;
    case 'log':
      ctx.fillStyle = css(wood);
      ctx.beginPath();
      ctx.roundRect(4, 11, 22, 11, 5);
      ctx.fill();
      ctx.fillStyle = css(shade(wood, 1.3));
      ctx.beginPath();
      ctx.ellipse(25, 16.5, 4, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = css(shade(wood, 0.8));
      ctx.beginPath();
      ctx.ellipse(25, 16.5, 2, 3, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'fiber':
      ctx.strokeStyle = css(col);
      for (let k = 0; k < 6; k++) {
        ctx.beginPath();
        ctx.moveTo(8 + k * 3, 26);
        ctx.quadraticCurveTo(12 + k * 2, 14, 10 + k * 3, 5);
        ctx.stroke();
      }
      break;
    case 'seed':
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = css(shade(col, 0.85 + k * 0.08));
        ctx.beginPath();
        ctx.ellipse(10 + (k % 2) * 9, 12 + Math.floor(k / 2) * 8, 4, 3, 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case 'fruit':
    case 'berries': {
      const n = icon === 'berries' ? 5 : 1;
      for (let k = 0; k < n; k++) {
        const x = n === 1 ? 16 : 10 + (k % 3) * 6;
        const y = n === 1 ? 18 : 13 + Math.floor(k / 3) * 7;
        const rad = n === 1 ? 9 : 4;
        const g = ctx.createRadialGradient(x - rad * 0.4, y - rad * 0.4, 1, x, y, rad);
        g.addColorStop(0, css(shade(col, 1.35)));
        g.addColorStop(1, css(col));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#3f7a30';
      ctx.beginPath();
      ctx.ellipse(19, 7, 4, 2, -0.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'mushroom':
      ctx.fillStyle = '#efe6d6';
      ctx.fillRect(13, 15, 6, 11);
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.ellipse(16, 15, 11, 8, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(10, 10, 2, 2);
      ctx.fillRect(18, 8, 2, 2);
      break;
    case 'meal':
      ctx.fillStyle = '#e8e2d6';
      ctx.beginPath();
      ctx.ellipse(16, 20, 12, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.ellipse(16, 17, 9, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'flower':
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        ctx.fillStyle = css(col);
        ctx.beginPath();
        ctx.ellipse(16 + Math.cos(a) * 5, 14 + Math.sin(a) * 5, 4, 3, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#f6c33a';
      ctx.beginPath();
      ctx.arc(16, 14, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3f7a30';
      ctx.beginPath();
      ctx.moveTo(16, 19);
      ctx.lineTo(16, 29);
      ctx.stroke();
      break;
    case 'ladder':
      ctx.strokeStyle = css(col);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(10, 4);
      ctx.lineTo(10, 28);
      ctx.moveTo(22, 4);
      ctx.lineTo(22, 28);
      ctx.stroke();
      ctx.lineWidth = 2;
      for (let y = 8; y < 28; y += 6) {
        ctx.beginPath();
        ctx.moveTo(10, y);
        ctx.lineTo(22, y);
        ctx.stroke();
      }
      break;
    case 'torch':
      ctx.fillStyle = css(wood);
      ctx.fillRect(14, 12, 4, 17);
      ctx.fillStyle = '#ff9a2a';
      ctx.beginPath();
      ctx.moveTo(11, 13);
      ctx.quadraticCurveTo(12, 3, 16, 2);
      ctx.quadraticCurveTo(21, 6, 21, 13);
      ctx.fill();
      ctx.fillStyle = '#fff2b0';
      ctx.beginPath();
      ctx.ellipse(16, 10, 2, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'spear':
      ctx.save();
      ctx.translate(16, 16);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = css(wood);
      ctx.fillRect(-1.5, -6, 3, 21);
      ctx.fillStyle = css(shade(wood, 0.6));
      ctx.fillRect(0.5, -6, 1, 21);
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.moveTo(0, -15);
      ctx.lineTo(4, -6);
      ctx.lineTo(-4, -6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(-1, -12, 1, 5);
      ctx.fillStyle = '#c9b98a';
      ctx.fillRect(-2, -6, 4, 2);
      ctx.restore();
      break;
    case 'knife':
      ctx.save();
      ctx.translate(16, 16);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = css(shade(wood, 0.8));
      ctx.fillRect(-2, 3, 4, 10);
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.moveTo(-3, 3);
      ctx.lineTo(3, 3);
      ctx.quadraticCurveTo(3, -8, 0, -13);
      ctx.quadraticCurveTo(-3, -6, -3, 3);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(-1, -8, 1, 9);
      ctx.restore();
      break;
    case 'club':
      ctx.save();
      ctx.translate(16, 16);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = css(shade(col, 0.8));
      ctx.fillRect(-2, 0, 4, 14);
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.ellipse(0, -6, 6, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = css(shade(col, 0.65));
      for (let k = 0; k < 4; k++) ctx.fillRect(-5 + (k % 2) * 8, -11 + k * 3, 2, 2);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(-3, -12, 2, 8);
      ctx.restore();
      break;
    case 'armor': {
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.moveTo(9, 6);
      ctx.lineTo(13, 4);
      ctx.quadraticCurveTo(16, 8, 19, 4);
      ctx.lineTo(23, 6);
      ctx.lineTo(27, 12);
      ctx.lineTo(23, 14);
      ctx.lineTo(23, 27);
      ctx.lineTo(9, 27);
      ctx.lineTo(9, 14);
      ctx.lineTo(5, 12);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = css(shade(col, 0.7));
      for (let y = 12; y < 26; y += 4) for (let x = 10 + ((y / 4) % 2) * 2; x < 22; x += 4) ctx.fillRect(x, y, 3, 1);
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.fillRect(10, 8, 2, 16);
      break;
    }
    case 'meat':
      ctx.fillStyle = '#efe6cf';
      ctx.fillRect(20, 19, 8, 3);
      ctx.beginPath();
      ctx.arc(28, 18, 2, 0, Math.PI * 2);
      ctx.arc(28, 23, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.ellipse(13, 17, 10, 8, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = css(shade(col, 1.25));
      ctx.beginPath();
      ctx.ellipse(11, 14, 5, 3, -0.3, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'fish':
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.ellipse(14, 16, 10, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(23, 16);
      ctx.lineTo(29, 10);
      ctx.lineTo(29, 22);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = css(shade(col, 1.3));
      ctx.fillRect(7, 15, 12, 1);
      ctx.fillStyle = '#111';
      ctx.fillRect(8, 14, 2, 2);
      break;
    case 'hide':
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.moveTo(6, 8);
      ctx.quadraticCurveTo(16, 4, 26, 8);
      ctx.lineTo(28, 16);
      ctx.lineTo(25, 26);
      ctx.quadraticCurveTo(16, 29, 7, 26);
      ctx.lineTo(4, 16);
      ctx.closePath();
      ctx.fill();
      ctx.save();
      ctx.clip();
      speckle(ctx, T, T, [shade(col, 0.75)], 18, r, 2, 0.6);
      ctx.restore();
      break;
    case 'bone':
      ctx.save();
      ctx.translate(16, 16);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = css(col);
      ctx.fillRect(-2.5, -9, 5, 18);
      for (const y of [-10, 10]) for (const x of [-3, 3]) {
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = css(shade(col, 0.78));
      ctx.fillRect(1, -8, 1.5, 16);
      ctx.restore();
      break;
    case 'feather':
      ctx.save();
      ctx.translate(16, 16);
      ctx.rotate(Math.PI / 5);
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.ellipse(0, -2, 5, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = css(shade(col, 0.6));
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(0, 14);
      ctx.stroke();
      ctx.restore();
      break;
    case 'claw':
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.moveTo(8, 26);
      ctx.quadraticCurveTo(10, 8, 25, 5);
      ctx.quadraticCurveTo(17, 12, 16, 27);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.fillRect(12, 14, 2, 8);
      break;
    case 'horn':
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.moveTo(6, 26);
      ctx.quadraticCurveTo(4, 10, 24, 4);
      ctx.quadraticCurveTo(14, 14, 16, 27);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = css(shade(col, 0.7));
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        ctx.moveTo(7 + k * 2, 22 - k * 4);
        ctx.lineTo(15 + k * 1.5, 24 - k * 5);
        ctx.stroke();
      }
      break;
    case 'scute':
      ctx.fillStyle = css(col);
      ctx.beginPath();
      ctx.moveTo(16, 4);
      ctx.lineTo(27, 12);
      ctx.lineTo(23, 27);
      ctx.lineTo(9, 27);
      ctx.lineTo(5, 12);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = css(shade(col, 1.3));
      ctx.beginPath();
      ctx.moveTo(16, 8);
      ctx.lineTo(21, 14);
      ctx.lineTo(16, 22);
      ctx.lineTo(11, 14);
      ctx.closePath();
      ctx.fill();
      break;
    default:
      if (blockArt) {
        const s = Math.min(T / blockArt.width, T / blockArt.height) * 0.95;
        ctx.drawImage(blockArt, (T - blockArt.width * s) / 2, (T - blockArt.height * s) / 2, blockArt.width * s, blockArt.height * s);
      } else {
        ctx.fillStyle = css(col);
        ctx.fillRect(6, 6, 20, 20);
      }
  }
  return c;
}
