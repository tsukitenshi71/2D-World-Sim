// Isometric block renderer. Draws into a low-resolution buffer at native art pixels, then scales by an
// integer zoom with nearest-neighbour. Painter's order: diagonal rows (x+y) back to front; inside a row,
// blocks first, then decor and entities. Only blocks with an exposed face are drawn.
import { World } from '../../sim/world.ts';
import { BLOCKS, DECOR, AIR, bid } from '../../sim/content.ts';
import { hash2 } from '../../sim/rng.ts';
import { Atlas, draw, type Frame } from './assets.ts';

export const TW = 32, TH = 16, ZH = 16;
export const iso = (x: number, y: number, z: number) => ({ sx: (x - y) * (TW / 2), sy: (x + y) * (TH / 2) - z * ZH });

export interface Drawable {
  x: number; y: number; z: number;   // feet position in world units
  draw(ctx: CanvasRenderingContext2D, sx: number, sy: number, t: number): void;
  shadow?: number;                     // shadow radius in px
  light?: { r: number; color: string; i?: number };
  silhouette?: boolean;                // draw an outline when hidden behind terrain
}
export interface Camera { x: number; y: number; z: number; zoom: number }
export interface LightSrc { sx: number; sy: number; r: number; color: string; i: number; halo: boolean }
export interface RenderOpts {
  time: number;          // seconds, for animations
  dayLight: number;      // 0 night .. 1 noon
  sunset: number;        // 0..1 warm grade strength
  cutZ: number | null;   // cut-away level (underground / indoors)
  cursor?: { x: number; y: number; z: number; face?: string } | null;
  crack?: { x: number; y: number; z: number; stage: number } | null;
  weather?: { rain: number; snow: number; fog: number; storm: number };
  highlightDecor?: { x: number; y: number; z: number } | null;
  focus?: { x: number; y: number; z: number } | null; // the player: tall things in front of it fade
}

export class Renderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  buf: HTMLCanvasElement; b: CanvasRenderingContext2D;
  light: HTMLCanvasElement; l: CanvasRenderingContext2D;
  atlas: Atlas;
  blockFrames: (Frame | undefined)[][] = [];
  water = 0; lava = 0;
  lightCache = new Map<string, HTMLCanvasElement>();
  lights: LightSrc[] = [];
  stats = { blocks: 0, decor: 0, sprites: 0, ms: 0 };
  vw = 0; vh = 0; ox = 0; oy = 0;
  private edgeTypes: (string | undefined)[] = [];
  private opaque: Uint8Array;
  private clouds: { x: number; y: number; r: number }[] = [];

  constructor(canvas: HTMLCanvasElement, atlas: Atlas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.buf = document.createElement('canvas');
    this.b = this.buf.getContext('2d')!;
    this.light = document.createElement('canvas');
    this.l = this.light.getContext('2d')!;
    this.atlas = atlas;
    this.opaque = new Uint8Array(BLOCKS.length);
    for (const b of BLOCKS) {
      this.blockFrames[b.id] = Array.from({ length: b.variants }, (_, i) => atlas.get(`${b.sprite}_${i}`));
      this.opaque[b.id] = b.solid ? 1 : 0;
      this.edgeTypes[b.id] = b.edge;
    }
    this.water = bid('water'); this.lava = bid('lava');
    for (let i = 0; i < 9; i++) this.clouds.push({ x: i * 137 % 600, y: i * 89 % 400, r: 60 + (i * 37) % 70 });
  }

  resize(w: number, h: number, zoom: number) {
    this.canvas.width = w; this.canvas.height = h;
    this.vw = Math.ceil(w / zoom); this.vh = Math.ceil(h / zoom);
    this.buf.width = this.vw; this.buf.height = this.vh;
    this.light.width = this.vw; this.light.height = this.vh;
  }

  /** World point -> buffer pixel. */
  toScreen(x: number, y: number, z: number) {
    const p = iso(x, y, z);
    return { sx: p.sx + this.ox, sy: p.sy + this.oy };
  }

  /** Buffer pixel -> first solid block (or decor) hit along the view ray. */
  pick(world: World, px: number, py: number, cutZ: number | null): { x: number; y: number; z: number; face: 'top' | 'left' | 'right'; decor?: boolean } | null {
    const a = (px - this.ox) / 16, bb = (py - this.oy) / 8; // x - y = a ; x + y - 2z = bb
    const zTop = Math.min(world.H - 1, cutZ !== null ? cutZ - 1 : world.H - 1);
    let prev: [number, number, number] | null = null;
    for (let s = (zTop + 1) * 2 + bb + 2; s > bb - 2; s -= 0.04) {
      const z = (s - bb) / 2, x = (s + a) / 2, y = (s - a) / 2;
      const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
      if (iz < 0) break;
      if (iz > zTop || !world.inside(ix, iy)) { prev = [ix, iy, iz]; continue; }
      const d = world.decorAt(ix, iy, iz);
      if (d && DECOR[d].solid) return { x: ix, y: iy, z: iz, face: 'top', decor: true };
      const blk = world.get(ix, iy, iz);
      if (blk !== AIR && (BLOCKS[blk].solid)) {
        let face: 'top' | 'left' | 'right' = 'top';
        if (prev) { if (prev[0] > ix) face = 'right'; else if (prev[1] > iy) face = 'left'; }
        return { x: ix, y: iy, z: iz, face };
      }
      prev = [ix, iy, iz];
    }
    return null;
  }

  render(world: World, cam: Camera, sprites: Drawable[], o: RenderOpts) {
    const t0 = performance.now();
    const b = this.b, vw = this.vw, vh = this.vh;
    const c = iso(cam.x, cam.y, cam.z);
    this.ox = Math.round(vw / 2 - c.sx); this.oy = Math.round(vh / 2 - c.sy);
    const ox = this.ox, oy = this.oy;
    b.imageSmoothingEnabled = false;
    b.globalAlpha = 1; b.globalCompositeOperation = 'source-over';
    // sky / void
    const under = o.cutZ !== null;
    b.fillStyle = under ? '#0d0a10' : '#10283c';
    b.fillRect(0, 0, vw, vh);
    this.lights.length = 0;
    this.stats.blocks = 0; this.stats.decor = 0; this.stats.sprites = sprites.length;

    // bucket sprites by row
    const rows = new Map<number, Drawable[]>();
    for (const s of sprites) {
      const r = Math.floor(s.x) + Math.floor(s.y);
      let a = rows.get(r); if (!a) rows.set(r, (a = [])); a.push(s);
    }
    const W = world.W, D = world.D, H = world.H;
    const zCap = o.cutZ !== null ? Math.min(H, o.cutZ) : H;
    // visible rows: a row r at height z sits at sy = r*8 - z*16 + oy
    const rMin = Math.max(0, Math.floor((-oy - 16) / 8));
    const rMax = Math.min(W + D - 2, Math.ceil((vh - oy + zCap * 16 + 32) / 8));
    const frameW = Math.floor(o.time * 6) % 8;
    const tAnim = o.time;
    const fr = this.blockFrames, opq = this.opaque, edges = this.edgeTypes;
    const at = this.atlas;
    const waterId = this.water, lavaId = this.lava;
    const blocks = world.blocks;
    const get = (x: number, y: number, z: number) => (x < 0 || y < 0 || x >= W || y >= D || z < 0 || z >= H) ? AIR : blocks[(y * W + x) * H + z];
    const isOpaque = (x: number, y: number, z: number) => z >= zCap ? false : opq[get(x, y, z)] === 1;
    const decorList: [number, number, number, number, number][] = [];

    for (let r = rMin; r <= rMax; r++) {
      const x0 = Math.max(0, r - (D - 1)), x1 = Math.min(W - 1, r);
      decorList.length = 0;
      for (let x = x0; x <= x1; x++) {
        const y = r - x;
        const sxc = (x - y) * 16 + ox;
        if (sxc < -24 || sxc > vw + 24) continue;
        const col = y * W + x;
        let top = world.top[col];
        if (top >= zCap) top = zCap - 1;
        const syBase = r * 8 + oy;
        if (syBase - top * 16 - 40 > vh) continue;
        // lowest z we may need: below neighbours' surfaces faces are hidden
        let zlo: number;
        if (o.cutZ !== null) zlo = Math.max(0, zCap - 14);
        else {
          const sR = x + 1 < W ? Math.min(world.top[col + 1], zCap - 1) : -1;
          const sL = y + 1 < D ? Math.min(world.top[col + W], zCap - 1) : -1;
          zlo = Math.max(0, Math.min(top, sR + 1, sL + 1));
          // see the bed under liquids
          while (zlo > 0 && !opq[get(x, y, zlo)] && get(x, y, zlo) !== AIR) zlo--;
        }
        if (syBase - zlo * 16 + 16 < 0) continue;
        for (let z = zlo; z <= top; z++) {
          const id = get(x, y, z);
          if (id === AIR) {
            continue;
          }
          const sy = syBase - z * 16;
          if (sy - 16 > vh || sy + 16 < 0) { if (z === top) break; continue; }
          if (id === waterId || id === lavaId) {
            const aboveL = get(x, y, z + 1);
            const lav = id === lavaId;
            if (aboveL !== id || z + 1 >= zCap) {
              // surface
              let depth = 1; while (depth < 4 && get(x, y, z - depth) === id) depth++;
              const f = at.get(`${lav ? 'lava' : depth >= 3 ? 'deepwater' : 'water'}_${frameW}`);
              if (f) draw(b, f, sxc, sy - 8 + 3);
              if (!lav) { // shore foam
                for (let e = 0; e < 4; e++) {
                  const nx = x + (e === 1 ? 1 : e === 3 ? -1 : 0), ny = y + (e === 0 ? -1 : e === 2 ? 1 : 0);
                  if (opq[get(nx, ny, z)] || opq[get(nx, ny, z + 1)]) {
                    const ff = at.get(`foam_${e}_${(Math.floor(tAnim * 3) + x + y) % 4}`);
                    if (ff) draw(b, ff, sxc, sy - 8 + 3);
                  }
                }
              } else this.addLight(sxc, sy - 6, 34, '#ff7a20', 0.9, (x + y) % 3 === 0);
            }
            // falls on exposed sides
            const lE = get(x, y + 1, z), rE = get(x + 1, y, z);
            if (lE === AIR || (lE !== id && !opq[lE])) { const f = at.get(`${lav ? 'lavafall' : 'fall'}_l_${(frameW) % 8}`); if (f) { b.globalAlpha = 0.9; draw(b, f, sxc, sy + 3); b.globalAlpha = 1; } }
            if (rE === AIR || (rE !== id && !opq[rE])) { const f = at.get(`${lav ? 'lavafall' : 'fall'}_r_${(frameW) % 8}`); if (f) { b.globalAlpha = 0.9; draw(b, f, sxc, sy + 3); b.globalAlpha = 1; } }
            continue;
          }
          if (!opq[id]) continue;
          const upOpen = !isOpaque(x, y, z + 1);
          const lOpen = !isOpaque(x, y + 1, z);
          const rOpen = !isOpaque(x + 1, y, z);
          const capped = o.cutZ !== null && z === zCap - 1 && get(x, y, z + 1) !== AIR && opq[get(x, y, z + 1)];
          if (!upOpen && !lOpen && !rOpen && !capped) continue;
          const vars = fr[id];
          const f = vars.length === 4 && edges[id] ? vars[tonePick(x, y, z)] : vars[(hash2(x, y, z) * vars.length) | 0];
          if (f) draw(b, f, sxc, sy);
          this.stats.blocks++;
          if (capped) { const cf = at.get('cap'); if (cf) draw(b, cf, sxc, sy - 8); }
          else if (upOpen && !edges[id]) {
            // grass / sand creeping onto this top face from neighbours at the same level
            for (let e = 0; e < 4; e++) {
              const nx = x + (e === 1 ? 1 : e === 3 ? -1 : 0), ny = y + (e === 0 ? -1 : e === 2 ? 1 : 0);
              const nid = get(nx, ny, z);
              const et = edges[nid];
              if (et && !opq[get(nx, ny, z + 1)]) { const ef = at.get(`edge_${et}_${e}`); if (ef) draw(b, ef, sxc, sy - 8); }
            }
          }
          // ambient occlusion: darken top face corners next to taller neighbours
          if (upOpen && (isOpaque(x - 1, y, z + 1) || isOpaque(x, y - 1, z + 1))) {
            b.globalAlpha = 0.28; b.fillStyle = '#1b1220';
            if (isOpaque(x - 1, y, z + 1)) { b.beginPath(); b.moveTo(sxc - 16, sy - 8); b.lineTo(sxc, sy - 16); b.lineTo(sxc + 4, sy - 14); b.lineTo(sxc - 12, sy - 6); b.fill(); }
            if (isOpaque(x, y - 1, z + 1)) { b.beginPath(); b.moveTo(sxc + 16, sy - 8); b.lineTo(sxc, sy - 16); b.lineTo(sxc - 4, sy - 14); b.lineTo(sxc + 12, sy - 6); b.fill(); }
            b.globalAlpha = 1;
          }
          const bl = BLOCKS[id].light;
          if (bl && (upOpen || lOpen || rOpen)) this.addLight(sxc, sy - 8, bl * 4, '#5ad0ff', 0.6, true);
          if (o.crack && o.crack.x === x && o.crack.y === y && o.crack.z === z) { const cf = at.get(`crack_${o.crack.stage}`); if (cf) draw(b, cf, sxc, sy); }
        }
        // decor in this column (surface and, in cut-away, inside caves)
        if (world.decor.size) {
          const zl = o.cutZ !== null ? Math.max(0, zCap - 14) : Math.max(0, top - 1);
          for (let z = zl; z <= Math.min(top + 1, zCap - 1); z++) {
            const v = world.decor.get(col * H + z);
            if (v) decorList.push([x, y, z, v & 0xffff, (v >>> 16) & 0xff]);
          }
        }
        // cursor
        if (o.cursor && o.cursor.x === x && o.cursor.y === y) {
          const sf = at.get('select');
          if (sf) { b.globalAlpha = 0.7 + Math.sin(tAnim * 6) * 0.3; draw(b, sf, sxc, syBase - o.cursor.z * 16); b.globalAlpha = 1; }
        }
      }
      // decor + sprites of this row (sorted by screen x for stability)
      for (const [x, y, z, id, data] of decorList) this.drawDecor(x, y, z, id, data, tAnim, o);
      const rs = rows.get(r);
      if (rs) {
        rs.sort((p, q) => (p.x + p.y) - (q.x + q.y));
        for (const s of rs) {
          const p = iso(s.x, s.y, s.z);
          const sx = p.sx + ox, sy = p.sy + oy;
          if (sx < -120 || sx > vw + 120 || sy < -160 || sy > vh + 60) continue;
          if (s.shadow) { b.globalAlpha = 0.32; b.fillStyle = '#1b1220'; b.beginPath(); b.ellipse(sx, sy, s.shadow, s.shadow / 2, 0, 0, Math.PI * 2); b.fill(); b.globalAlpha = 1; }
          s.draw(b, sx, sy, tAnim);
          if (s.light) this.addLight(sx, sy - 14, s.light.r, s.light.color, s.light.i ?? 1, true, false);
        }
      }
    }
    // silhouettes of important sprites hidden behind terrain
    for (const s of sprites) if (s.silhouette) {
      const p = iso(s.x, s.y, s.z), sx = p.sx + ox, sy = p.sy + oy;
      if (this.occluded(world, s.x, s.y, s.z, zCap)) { b.globalAlpha = 0.45; s.draw(b, sx, sy, tAnim); b.globalAlpha = 1; }
    }
    this.atmosphere(o, cam, world);
    this.composeLight(o);
    // present
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.buf, 0, 0, vw, vh, 0, 0, vw * (this.canvas.width / vw), vh * (this.canvas.height / vh));
    this.stats.ms = performance.now() - t0;
  }

  /** True when terrain or a tall plant in front covers the sprite's upper body on screen. */
  occluded(world: World, x: number, y: number, z: number, zCap: number) {
    const fx = Math.floor(x), fy = Math.floor(y);
    for (let d = 1; d <= 26; d++) for (let dx = 0; dx <= d; dx++) {
      const dy = d - dx;
      if (Math.abs(dx - dy) > 1) continue;
      const cx = fx + dx, cy = fy + dy;
      if (!world.inside(cx, cy)) continue;
      let top = Math.min(world.top[world.col(cx, cy)], zCap - 1);
      const dec = world.decorAt(cx, cy, top + 1);
      if (dec && DECOR[dec].tall) top += 3;
      if (top + 1 > z + 0.9 + d / 2) return true;
    }
    return false;
  }

  drawDecor(x: number, y: number, z: number, id: number, data: number, t: number, o: RenderOpts) {
    const def = DECOR[id];
    const p = iso(x + 0.5, y + 0.5, z);
    const sx = p.sx + this.ox, sy = p.sy + this.oy;
    if (sx < -100 || sx > this.vw + 100 || sy < -10 || sy > this.vh + 200) return;
    const f = this.atlas.get(`${def.sprite}_${data % Math.max(1, def.variants)}`) ?? this.atlas.get(`${def.sprite}_0`);
    if (def.light) this.addLight(sx, sy - 10, def.light * 5.5, def.lightColor ?? '#ffb45a', def.name === 'campfire' || def.name === 'torch' ? 0.95 + Math.sin(t * 9 + x) * 0.08 : 0.8, true);
    if (!f) return;
    this.stats.decor++;
    const b = this.b;
    let faded = false;
    if (def.tall && o.focus && x + y > Math.floor(o.focus.x) + Math.floor(o.focus.y) && x + y < Math.floor(o.focus.x) + Math.floor(o.focus.y) + 7) {
      const fp = iso(o.focus.x, o.focus.y, o.focus.z + 1);
      const fx = fp.sx + this.ox, fy = fp.sy + this.oy;
      if (Math.abs(fx - sx) < f.w * 0.5 + 6 && fy > sy - f.ay - 10 && fy < sy) { b.globalAlpha = 0.4; faded = true; }
    }
    const hl = o.highlightDecor && o.highlightDecor.x === x && o.highlightDecor.y === y && o.highlightDecor.z === z;
    if (def.sway) {
      // sway: top part shifts by whole pixels (keeps the pixel grid intact)
      const ph = Math.sin(t * 1.6 + x * 0.7 + y * 1.3) * def.sway * (1 + (o.weather?.storm ?? 0) * 2);
      const split = Math.floor(f.h * 0.55);
      const dx = Math.round(ph);
      const fx = Math.round(sx - f.ax), fy = Math.round(sy - f.ay);
      b.drawImage(f.img, f.x, f.y + split, f.w, f.h - split, fx, fy + split, f.w, f.h - split);
      b.drawImage(f.img, f.x, f.y, f.w, split, fx + dx, fy, f.w, split);
    } else draw(b, f, sx, sy);
    if (faded) b.globalAlpha = 1;
    if (hl) { b.globalAlpha = 0.35 + Math.sin(t * 6) * 0.15; b.globalCompositeOperation = 'lighter'; draw(b, f, sx, sy); b.globalCompositeOperation = 'source-over'; b.globalAlpha = 1; }
    if (def.name === 'campfire') this.flame(sx, sy - 4, t, x);
    if (def.name === 'torch') this.flame(sx, sy - 22, t, x, 0.6);
  }

  flame(sx: number, sy: number, t: number, seed: number, s = 1) {
    const b = this.b;
    const cols = ['#fff4a0', '#ffc840', '#ff8a20', '#e04a10'];
    for (let i = 0; i < 4; i++) {
      const k = (t * 3 + i * 0.37 + seed * 0.13) % 1;
      const h = (1 - k) * 8 * s;
      b.fillStyle = cols[Math.min(3, Math.floor(k * 4))];
      const wob = Math.round(Math.sin(t * 13 + i * 2) * s);
      b.fillRect(Math.round(sx - 1 + wob + (i - 1.5) * s), Math.round(sy - k * 10 * s), Math.max(1, Math.round(2 * s * (1 - k) + 1)), Math.max(1, Math.round(h / 3)));
    }
  }

  addLight(sx: number, sy: number, r: number, color: string, i: number, important = false, halo = true) {
    if (!important && this.lights.length > 220) return;
    if (sx < -r || sy < -r || sx > this.vw + r || sy > this.vh + r) return;
    this.lights.push({ sx, sy, r, color, i, halo });
  }

  lightSprite(color: string): HTMLCanvasElement {
    let c = this.lightCache.get(color);
    if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, color); gr.addColorStop(0.35, color + 'b0'); gr.addColorStop(1, color + '00');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    this.lightCache.set(color, c); return c;
  }

  atmosphere(o: RenderOpts, cam: Camera, _w: World) {
    const b = this.b;
    if (o.cutZ === null) {
      // drifting cloud shadows
      b.globalAlpha = 0.07 * (0.4 + o.dayLight * 0.6);
      b.fillStyle = '#1b1220';
      for (const c of this.clouds) {
        const cx = ((c.x + o.time * 4 - cam.x * 8 + cam.y * 8) % (this.vw + 300) + this.vw + 300) % (this.vw + 300) - 150;
        const cy = ((c.y + o.time * 1.5 - (cam.x + cam.y) * 4) % (this.vh + 300) + this.vh + 300) % (this.vh + 300) - 150;
        b.beginPath(); b.ellipse(cx, cy, c.r, c.r * 0.5, 0, 0, Math.PI * 2); b.fill();
      }
      b.globalAlpha = 1;
    }
    const wth = o.weather;
    if (wth && o.cutZ === null) {
      if (wth.fog > 0) { b.globalAlpha = wth.fog * 0.35; b.fillStyle = '#c8d0d8'; b.fillRect(0, 0, this.vw, this.vh); b.globalAlpha = 1; }
      if (wth.rain > 0) {
        b.strokeStyle = 'rgba(180,210,240,0.55)'; b.lineWidth = 1; b.beginPath();
        const n = Math.floor(260 * wth.rain);
        for (let i = 0; i < n; i++) {
          const k = (i * 7919) % 1000 / 1000, k2 = (i * 104729) % 1000 / 1000;
          const x = (k * (this.vw + 60) + o.time * 60) % (this.vw + 60) - 30;
          const y = (k2 * (this.vh + 60) + o.time * 380 * (0.8 + k * 0.4)) % (this.vh + 60) - 30;
          b.moveTo(Math.round(x), Math.round(y)); b.lineTo(Math.round(x - 3), Math.round(y + 8));
        }
        b.stroke();
      }
      if (wth.snow > 0) {
        b.fillStyle = '#f4f8ff';
        const n = Math.floor(200 * wth.snow);
        for (let i = 0; i < n; i++) {
          const k = (i * 7919) % 1000 / 1000, k2 = (i * 104729) % 1000 / 1000;
          const x = (k * this.vw + Math.sin(o.time + i) * 12 + o.time * 8) % this.vw;
          const y = (k2 * this.vh + o.time * 22 * (0.6 + k)) % this.vh;
          b.fillRect(Math.round(x), Math.round(y), k > 0.7 ? 2 : 1, k > 0.7 ? 2 : 1);
        }
      }
    }
  }

  composeLight(o: RenderOpts) {
    const l = this.l, vw = this.vw, vh = this.vh;
    const d = o.cutZ !== null ? 0.12 : o.dayLight;
    // ambient: night blue -> day white, warm at sunset
    const amb = mixColor(mixColor(o.cutZ !== null ? '#1c1a2a' : '#34407a', '#ffffff', d), '#ffb070', o.sunset * 0.55);
    const storm = o.weather?.storm ?? 0;
    l.globalCompositeOperation = 'source-over';
    l.fillStyle = storm > 0 ? mixColor(amb, '#40485a', storm * 0.5) : amb;
    l.fillRect(0, 0, vw, vh);
    l.globalCompositeOperation = 'lighter';
    const strength = 1 - d * 0.85;
    if (strength > 0.05) for (const s of this.lights) {
      const spr = this.lightSprite(s.color);
      l.globalAlpha = Math.min(1, s.i * strength);
      l.drawImage(spr, s.sx - s.r, s.sy - s.r, s.r * 2, s.r * 2);
    }
    l.globalAlpha = 1;
    const b = this.b;
    b.globalCompositeOperation = 'multiply';
    b.drawImage(this.light, 0, 0);
    // glow halo for bright sources (bloom-ish), stronger at night
    b.globalCompositeOperation = 'lighter';
    for (const s of this.lights) {
      if (s.r < 24 || !s.halo) continue; // halos only for fires, lava and crystals
      b.globalAlpha = 0.12 * s.i * (0.4 + strength);
      b.drawImage(this.lightSprite(s.color), s.sx - s.r * 0.5, s.sy - s.r * 0.5, s.r, s.r);
    }
    b.globalAlpha = 1;
    b.globalCompositeOperation = 'source-over';
    // golden-hour grade + vignette
    if (o.sunset > 0.01 && o.cutZ === null) {
      b.globalCompositeOperation = 'soft-light';
      b.globalAlpha = o.sunset * 0.5; b.fillStyle = '#ff8a3a'; b.fillRect(0, 0, vw, vh);
      b.globalAlpha = 1; b.globalCompositeOperation = 'source-over';
    }
    if (storm > 0.5) {
      // lightning: rare, irregular double flicker (~0.1 s)
      const slot = Math.floor(o.time * 10), seed = Math.floor(o.time / 7);
      const at = Math.floor(hash2(seed, 3, 99) * 60);
      const k = slot - seed * 70;
      if (k === at || k === at + 2) { b.globalAlpha = 0.32 * storm; b.fillStyle = '#e8f0ff'; b.fillRect(0, 0, vw, vh); b.globalAlpha = 1; }
    }
    const vg = b.createRadialGradient(vw / 2, vh / 2, Math.min(vw, vh) * 0.45, vw / 2, vh / 2, Math.max(vw, vh) * 0.75);
    vg.addColorStop(0, 'rgba(20,10,20,0)'); vg.addColorStop(1, 'rgba(20,10,20,0.38)');
    b.fillStyle = vg; b.fillRect(0, 0, vw, vh);
  }
}

/** Patchy tone variant for grass-like blocks: large soft patches from noise, with dither at the edges. */
function tonePick(x: number, y: number, z: number): number {
  const n = Math.sin(x * 0.21 + Math.sin(y * 0.13) * 2) + Math.sin(y * 0.17 - x * 0.07 + 1.3) + (hash2(x, y, z) - 0.5) * 0.7;
  return n < -0.75 ? 1 : n > 0.9 ? 3 : (hash2(x, y, 9) < 0.5 ? 0 : 2);
}

export function mixColor(a: string, c: string, t: number): string {
  const pa = parseInt(a.slice(1), 16), pc = parseInt(c.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - t) + ((pc >> s) & 255) * t);
  return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}
