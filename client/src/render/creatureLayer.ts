// Draws wildlife as animated illustrated sprites: smooth interpolation between
// host snapshots, walk/graze/rest animation, facing, juvenile scale, depth
// sorting, day/night tint and a selection ring.
import { CanvasSource, Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import type { ContentRegistry } from '../../../shared/content/registry.ts';
import { STATE } from '../../../shared/sim/animals.ts';
import type { FaunaSnapshot } from '../net/client.ts';
import { CELL_H, CELL_W, CREATURE_ART, FRAMES, renderSheet, type CreatureFrame } from './creatures.ts';
import { TILE_PX } from './tileArt.ts';

const SHEET_SCALE = matchMedia("(pointer: coarse)").matches ? 1.75 : 2.5;
const ANCHOR_X = (CELL_W / 2 - 4) / CELL_W;
const ANCHOR_Y = (CELL_H - 16) / CELL_H;

interface Ent {
  sp: number;
  st: number;
  f: number;
  age: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

export class CreatureLayer {
  readonly container = new Container();
  private sheets = new Map<string, Record<CreatureFrame, Texture>>();
  private ents = new Map<number, Ent>();
  private snapAt = 0;
  private period = 200;
  private sprites: Sprite[] = [];
  private ring = new Graphics();
  private reg: ContentRegistry | null = null;
  selectedId: number | null = null;
  visibleCount = 0;

  constructor() {
    this.container.sortableChildren = true;
    this.ring.zIndex = -1;
    this.container.addChild(this.ring);
  }

  setRegistry(reg: ContentRegistry): void {
    if (reg === this.reg) return;
    this.reg = reg;
    this.ents.clear();
  }

  private sheet(art: string): Record<CreatureFrame, Texture> {
    let s = this.sheets.get(art);
    if (s) return s;
    const def = CREATURE_ART[art] ?? CREATURE_ART.deer!;
    const canvas = renderSheet(def, SHEET_SCALE);
    const source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' });
    s = {} as Record<CreatureFrame, Texture>;
    FRAMES.forEach((f, k) => {
      s![f] = new Texture({ source, frame: new Rectangle(k * CELL_W * SHEET_SCALE, 0, CELL_W * SHEET_SCALE, CELL_H * SHEET_SCALE) });
    });
    this.sheets.set(art, s);
    return s;
  }

  /** Ingest a new authoritative snapshot (positions in tiles). */
  ingest(snap: FaunaSnapshot, now: number): void {
    const prevAlpha = Math.min(1, (now - this.snapAt) / this.period);
    if (this.snapAt) this.period = Math.max(60, Math.min(1000, (now - this.snapAt) * 0.6 + this.period * 0.4));
    this.snapAt = now;
    const next = new Map<number, Ent>();
    for (let k = 0; k < snap.count; k++) {
      const id = snap.ids[k]!;
      const old = this.ents.get(id);
      const x = snap.x[k]!;
      const y = snap.y[k]!;
      let ax = x;
      let ay = y;
      if (old) {
        ax = old.ax + (old.bx - old.ax) * prevAlpha;
        ay = old.ay + (old.by - old.ay) * prevAlpha;
        if (Math.hypot(ax - x, ay - y) > 6) {
          ax = x;
          ay = y;
        }
      }
      next.set(id, { sp: snap.species[k]!, st: snap.state[k]!, f: snap.facing[k]!, age: snap.age[k]!, ax, ay, bx: x, by: y });
    }
    this.ents = next;
  }

  /** Position of an animal right now (for follow-cam / inspector). */
  positionOf(id: number, now: number): { x: number; y: number } | null {
    const e = this.ents.get(id);
    if (!e) return null;
    const a = Math.min(1, (now - this.snapAt) / this.period);
    return { x: e.ax + (e.bx - e.ax) * a, y: e.ay + (e.by - e.ay) * a };
  }

  update(now: number, view: { x0: number; y0: number; x1: number; y1: number }, tilePx: number, tint: number): void {
    const reg = this.reg;
    if (!reg || tilePx < 1.6) {
      for (const s of this.sprites) s.visible = false;
      this.ring.clear();
      this.visibleCount = 0;
      return;
    }
    const a = Math.min(1, (now - this.snapAt) / this.period);
    let used = 0;
    this.ring.clear();
    for (const [id, e] of this.ents) {
      const x = e.ax + (e.bx - e.ax) * a;
      const y = e.ay + (e.by - e.ay) * a;
      if (x < view.x0 - 2 || y < view.y0 - 2 || x > view.x1 + 2 || y > view.y1 + 3) continue;
      const def = reg.species[e.sp];
      if (!def) continue;
      const artKey = CREATURE_ART[def.art] ? def.art : 'deer';
      const art = CREATURE_ART[artKey]!;
      const sheet = this.sheet(artKey);
      let frame: CreatureFrame = 'walk0';
      const moving = e.st === STATE.wander || e.st === STATE.flee || e.st === STATE.hunt;
      if (moving) {
        const rate = e.st === STATE.wander ? 150 : 85;
        frame = FRAMES[(Math.floor(now / rate) + id) % 4]!;
      } else if (e.st === STATE.graze || e.st === STATE.eat) frame = 'graze';
      else if (e.st === STATE.rest) frame = 'rest';
      let spr = this.sprites[used];
      if (!spr) {
        spr = new Sprite();
        spr.anchor.set(ANCHOR_X, ANCHOR_Y);
        this.container.addChild(spr);
        this.sprites.push(spr);
      }
      used++;
      spr.visible = true;
      spr.texture = sheet[frame];
      const juvenile = e.age < 100 ? 0.55 + (e.age / 100) * 0.45 : 1;
      const k = ((def.size * TILE_PX) / (art.bodyLen * SHEET_SCALE)) * juvenile * 1.15;
      spr.scale.set(k * (e.f < 0 ? -1 : 1), k);
      spr.position.set(x * TILE_PX, y * TILE_PX);
      spr.zIndex = y;
      spr.tint = tint;
      if (id === this.selectedId) {
        this.ring.ellipse(x * TILE_PX, y * TILE_PX, def.size * TILE_PX * 0.8, def.size * TILE_PX * 0.3).stroke({ color: 0xfff2a8, width: 1.2, alpha: 0.95 });
      }
    }
    for (let k = used; k < this.sprites.length; k++) this.sprites[k]!.visible = false;
    this.visibleCount = used;
  }
}
