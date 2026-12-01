/// <reference types="vite/client" />
// Draws creatures from the host's creature snapshots: open-licensed pixel-art
// sprites from the content pack (see content/packs/core/art/CREDITS.md),
// mirrored for facing, with a walking bob, idle breathing, attack lunge, hit
// flash, health bars for wounded animals and name plates for bosses.
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { ContentRegistry } from '../../../shared/content/registry.ts';
import type { SpeciesDef } from '../../../shared/content/schemas.ts';
import type { CreatureSnap } from '../net/client.ts';

const T = 32;

// Every PNG under the core pack's art folder, bundled by Vite (inlined in the single-file demo).
const FILES = import.meta.glob('../../../content/packs/core/art/creatures/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const URLS = new Map(Object.entries(FILES).map(([k, v]) => [k.split('/').pop()!, v]));

interface Entry {
  id: number;
  sp: number;
  x: number;
  y: number;
  flags: number;
  hp: number;
}

interface Gfx {
  body: Sprite;
  shadow: Sprite;
  bar: Graphics;
  tag: Sprite | null;
  lastHp: number;
  flashUntil: number;
  phase: number;
}

function decode(list: number[]): Map<number, Entry> {
  const out = new Map<number, Entry>();
  for (let i = 0; i + 5 < list.length; i += 6) {
    out.set(list[i]!, { id: list[i]!, sp: list[i + 1]!, x: list[i + 2]! / 16, y: list[i + 3]! / 16, flags: list[i + 4]!, hp: list[i + 5]! });
  }
  return out;
}

function nameplate(text: string, boss: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = 'bold 11px system-ui, sans-serif';
  const w = Math.ceil(ctx.measureText(text).width) + 12;
  c.width = w;
  c.height = 17;
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.fillStyle = boss ? 'rgba(70,10,10,0.82)' : 'rgba(0,0,0,0.6)';
  ctx.beginPath();
  ctx.roundRect(0, 0, w, 17, 4);
  ctx.fill();
  ctx.fillStyle = boss ? '#ffd58a' : '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 6, 9);
  return c;
}

export class CreatureLayer {
  private layer: Container;
  private reg: ContentRegistry;
  private prev = new Map<number, Entry>();
  private cur = new Map<number, Entry>();
  private snapAt = 0;
  private period = 100;
  private z = 0;
  private gfx = new Map<number, Gfx>();
  private textures = new Map<string, Texture | null>();
  private shadowTex: Texture;

  constructor(layer: Container, reg: ContentRegistry) {
    this.layer = layer;
    this.reg = reg;
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 12;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(16, 6, 1, 16, 6, 16);
    grd.addColorStop(0, 'rgba(0,0,0,0.42)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.ellipse(16, 6, 16, 6, 0, 0, Math.PI * 2);
    g.fill();
    this.shadowTex = Texture.from(c);
  }

  onSnapshot(s: CreatureSnap): void {
    const now = performance.now();
    if (this.snapAt) this.period = Math.max(40, Math.min(300, (now - this.snapAt) * 0.5 + this.period * 0.5));
    this.snapAt = now;
    this.prev = s.z === this.z ? this.cur : new Map();
    this.cur = decode(s.list);
    this.z = s.z;
  }

  /** Number of creatures currently drawn. */
  get count(): number {
    return this.cur.size;
  }

  private texture(def: SpeciesDef): Texture | null {
    const img = def.sprite?.image;
    if (!img) return null;
    if (this.textures.has(img)) return this.textures.get(img)!;
    this.textures.set(img, null);
    const url = URLS.get(img.split('/').pop()!);
    if (!url) return null;
    const el = new Image();
    el.onload = () => {
      const t = Texture.from(el);
      t.source.scaleMode = 'nearest';
      this.textures.set(img, t);
    };
    el.src = url;
    return null;
  }

  /** Frame of a 3×4 walk grid (rows: up, right, down, left). */
  private frame(base: Texture, def: SpeciesDef, left: boolean, moving: boolean, now: number): Texture {
    if (def.sprite?.layout !== 'grid3x4') return base;
    const key = `${def.sprite.image}:${left ? 3 : 1}:${moving ? Math.floor(now / 160) % 3 : 1}`;
    let t = this.textures.get(key);
    if (!t) {
      const fw = base.width / 3;
      const fh = base.height / 4;
      const col = moving ? Math.floor(now / 160) % 3 : 1;
      t = new Texture({ source: base.source, frame: { x: col * fw, y: (left ? 3 : 1) * fh, width: fw, height: fh } as never });
      this.textures.set(key, t);
    }
    return t;
  }

  draw(now: number, viewZ: number): void {
    const alpha = Math.min(1, (now - this.snapAt) / this.period);
    const seen = new Set<number>();
    if (viewZ === this.z) {
      for (const [id, e] of this.cur) {
        const def = this.reg.species[e.sp];
        if (!def) continue;
        const base = this.texture(def);
        if (!base) continue;
        seen.add(id);
        const p = this.prev.get(id);
        const x = p ? p.x + (e.x - p.x) * alpha : e.x;
        const y = p ? p.y + (e.y - p.y) * alpha : e.y;
        let g = this.gfx.get(id);
        if (!g) {
          const shadow = new Sprite(this.shadowTex);
          shadow.anchor.set(0.5);
          const body = new Sprite();
          body.anchor.set(0.5, 0.95);
          const bar = new Graphics();
          this.layer.addChild(shadow, body, bar);
          g = { body, shadow, bar, tag: null, lastHp: e.hp, flashUntil: 0, phase: (id * 0.7) % 6.28 };
          this.gfx.set(id, g);
        }
        const left = (e.flags & 1) === 1;
        const state = (e.flags >> 1) & 7;
        const stage = (e.flags >> 4) & 3;
        const faction = ((e.flags >> 6) & 15) - 1;
        const attacking = (e.flags >> 10) & 1;
        const moving = state === 1 || state === 2 || state === 3 || state === 5;
        const sp = def.sprite!;
        const scale = sp.scale * (stage === 1 ? 0.62 : stage === 2 ? 1.18 : 1);
        const flip = (sp.facing === 'right') === left ? -1 : 1;
        const t = (now / 1000) * (2 + def.speed * 40) + g.phase;
        const bob = moving && !def.aquatic ? Math.abs(Math.sin(t * 2.2)) * 1.6 * scale : 0;
        const breathe = state === 4 ? 1 + 0.02 * Math.sin(now / 900 + g.phase) : 1 + 0.012 * Math.sin(now / 520 + g.phase);
        const lunge = attacking ? (left ? -1 : 1) * 4 * scale : 0;
        const hover = def.flying ? 6 + Math.sin(now / 180 + g.phase) * 2 : 0;
        g.body.texture = this.frame(base, def, left, moving, now);
        g.body.scale.set(scale * flip, scale * breathe);
        g.body.rotation = moving && !def.flying ? Math.sin(t * 2.2) * 0.035 : 0;
        g.body.position.set(Math.round(x * T + lunge), Math.round(y * T - bob - hover));
        g.body.zIndex = y * T;
        g.body.alpha = def.aquatic ? 0.82 : 1;
        if (e.hp < g.lastHp) g.flashUntil = now + 140;
        g.lastHp = e.hp;
        g.body.tint = now < g.flashUntil ? 0xff6a5a : sp.tint ? parseInt(sp.tint.slice(1), 16) : stage === 2 ? 0xd9c2b0 : 0xffffff;
        g.body.visible = true;
        g.shadow.visible = !sp.shadow && !def.aquatic;
        g.shadow.scale.set(Math.max(0.4, (g.body.texture.width * scale) / 40), Math.max(0.4, scale * 0.8));
        g.shadow.position.set(x * T, y * T - 1);
        g.shadow.zIndex = y * T - 2;
        g.shadow.alpha = def.flying ? 0.5 : 1;
        // health bar when wounded, always for bosses and war beasts
        const showBar = e.hp < 255 || def.boss || faction >= 0;
        g.bar.clear();
        g.bar.visible = showBar;
        const topY = y * T - g.body.texture.height * scale - hover - 6;
        if (showBar) {
          const w = Math.max(18, Math.min(60, g.body.texture.width * scale * 0.6));
          g.bar.rect(x * T - w / 2 - 1, topY - 1, w + 2, 5).fill({ color: 0x000000, alpha: 0.6 });
          g.bar.rect(x * T - w / 2, topY, (w * e.hp) / 255, 3).fill(def.boss ? 0xe0b040 : faction >= 0 ? 0xd04848 : 0x7ad06a);
          g.bar.zIndex = 1e9 - 1;
        }
        if (def.boss || faction >= 0) {
          if (!g.tag) {
            g.tag = new Sprite(Texture.from(nameplate(def.boss ? def.name : `Rival war beast: ${def.name}`, def.boss)));
            g.tag.anchor.set(0.5, 1);
            this.layer.addChild(g.tag);
          }
          g.tag.position.set(x * T, topY - 3);
          g.tag.zIndex = 1e9;
          g.tag.visible = true;
        }
      }
    }
    for (const [id, g] of this.gfx) {
      if (seen.has(id)) continue;
      g.body.destroy();
      g.shadow.destroy();
      g.bar.destroy();
      g.tag?.destroy();
      this.gfx.delete(id);
    }
  }

  /** Name of the creature nearest a world point (for hover hints). */
  nameAt(wx: number, wy: number): string | null {
    let best: string | null = null;
    let bd = 1.2;
    for (const e of this.cur.values()) {
      const def = this.reg.species[e.sp];
      if (!def) continue;
      const d = Math.hypot(e.x - wx, e.y - 0.3 * def.size - wy);
      if (d < bd + def.size * 0.3) {
        bd = d;
        best = def.name;
      }
    }
    return best;
  }

  dispose(): void {
    for (const g of this.gfx.values()) {
      g.body.destroy();
      g.shadow.destroy();
      g.bar.destroy();
      g.tag?.destroy();
    }
    this.gfx.clear();
  }
}
