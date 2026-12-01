// PixiJS renderer for the layered 3/4 top-down world, plus input and
// client-side movement prediction. The server stays authoritative.
import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { ContentRegistry } from '../../../shared/content/registry.ts';
import type { BlockDef } from '../../../shared/content/schemas.ts';
import type { PlayerView } from '../../../shared/game/game.ts';
import { PHYS_DT, moveBody, type Body, type MoveInput } from '../../../shared/game/player.ts';
import { CHUNK, type TileWorld } from '../../../shared/game/world.ts';
import { hash3 } from '../../../shared/rng.ts';
import { dateFromTick, daylight, BASE_TICKS_PER_SECOND } from '../../../shared/sim/clock.ts';
import type { WorldClient } from '../net/client.ts';
import { CreatureLayer } from './creatureLayer.ts';
import {
  CHAR_H, CHAR_W, CLIFF_STYLES, FRONT, T, floorPriority, hex, paintCharacter, paintCliffFront, paintCliffTop, paintFloor, paintFringe,
  paintItemIcon, paintLiquid, paintObject, paintShore, paintTree,
} from './art.ts';

const VARIANTS = 8;

interface ChunkGfx {
  ground: Container;
  objects: Sprite[];
  stale: boolean;
  lastUsed: number;
}

export interface Controls {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  run: boolean;
  /** analog stick (touch) overrides keys when non-zero */
  stickX: number;
  stickY: number;
  using: boolean;
}

export class GameView {
  app = new Application();
  private el: HTMLElement;
  private client: WorldClient;
  private world = new Container();
  private groundLayer = new Container();
  private objectLayer = new Container();
  private fxLayer = new Container();
  private glowLayer = new Container();
  private lightSprite: Sprite | null = null;
  private lightCanvas = document.createElement('canvas');
  private mapSprite: Sprite | null = null;
  private mapZ = -1;
  private mapAt = 0;
  private chunks = new Map<number, ChunkGfx>();
  private tex = new Map<string, Texture>();
  private reg: ContentRegistry | null = null;
  private tw: TileWorld | null = null;
  private worldVersion = -1;
  private unsub: (() => void)[] = [];
  private disposed = false;
  private cursorG = new Graphics();
  creatureLayer: CreatureLayer | null = null;
  private crackG = new Graphics();
  private playerSprites = new Map<string, { body: Sprite; held: Sprite; tag: Sprite | null; name: string }>();
  private prev = new Map<string, PlayerView>();
  private cur = new Map<string, PlayerView>();
  private snapAt = 0;
  private snapPeriod = 50;
  private season = -1;
  private lastLight = 0;
  private lastView = 0;
  private lastViewKey = '';
  private physAcc = 0;
  private seq = 0;
  private history: { seq: number; x: number; y: number }[] = [];
  /** locally predicted own body */
  me: Body | null = null;
  private meZ = -1;
  cam = { x: 0, y: 0, zoom: 2 };
  hover: { x: number; y: number } | null = null;
  controls: Controls = { up: false, down: false, left: false, right: false, run: false, stickX: 0, stickY: 0, using: false };
  freeCam = false;
  private nextUse = 0;
  onInteractStation?: (station: string) => void;
  stats = { fps: 0, chunks: 0, sprites: 0, resolution: 1, renderer: '' };

  constructor(el: HTMLElement, client: WorldClient) {
    this.el = el;
    this.client = client;
  }

  async init(): Promise<void> {
    const coarse = matchMedia('(pointer: coarse)').matches;
    await this.app.init({
      resizeTo: this.el, background: '#0b0f14', antialias: false, autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2), preference: 'webgl', powerPreference: 'high-performance',
    });
    if (this.disposed) return;
    this.el.appendChild(this.app.canvas);
    this.app.canvas.style.touchAction = 'none';
    try {
      const gl = (this.app.renderer as unknown as { gl?: WebGL2RenderingContext }).gl;
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      this.stats.renderer = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    } catch { /* ignore */ }
    this.objectLayer.sortableChildren = true;
    this.glowLayer.blendMode = 'add';
    this.world.addChild(this.groundLayer, this.objectLayer, this.fxLayer, this.glowLayer);
    this.fxLayer.addChild(this.crackG, this.cursorG);
    this.app.stage.addChild(this.world);
    this.app.ticker.add(() => this.update());
    this.bindInput();
    this.unsub.push(this.client.subscribe(() => this.sync()));
    this.unsub.push(this.client.onChunks((c) => this.onChunks(c)));
    this.unsub.push(this.client.onPlayers((s) => this.onPlayers(s.list)));
    this.unsub.push(this.client.onCreatures((s) => this.creatureLayer?.onSnapshot(s)));
    this.sync();
  }

  dispose(): void {
    this.disposed = true;
    this.unsub.forEach((u) => u());
    try {
      this.app.destroy(true, { children: true, texture: true });
    } catch { /* not initialised */ }
  }

  private sync(): void {
    const s = this.client.state;
    if (s.worldVersion === this.worldVersion || !this.client.world || !this.client.registry) return;
    this.worldVersion = s.worldVersion;
    this.reg = this.client.registry;
    this.tw = this.client.world;
    this.creatureLayer?.dispose();
    this.creatureLayer = new CreatureLayer(this.objectLayer, this.reg);
    for (const c of this.chunks.values()) this.destroyChunk(c);
    this.chunks.clear();
    this.tex.clear();
    this.me = null;
    this.lastViewKey = '';
    const sp = s.meta!.spawn;
    this.cam.x = sp.x * T;
    this.cam.y = sp.y * T;
  }

  // ------------------------------------------------------------- textures
  private texture(key: string, make: () => HTMLCanvasElement): Texture {
    let t = this.tex.get(key);
    if (!t) {
      t = Texture.from(make());
      t.source.scaleMode = 'nearest';
      this.tex.set(key, t);
    }
    return t;
  }

  private floorTex(f: number, v: number): Texture {
    return this.texture(`f${f}:${v}`, () => paintFloor(this.reg!.floors[f]!, v));
  }

  private fringeTex(f: number, side: number): Texture {
    return this.texture(`fr${f}:${side}`, () => paintFringe(paintFloor(this.reg!.floors[f]!, 1), side, f));
  }

  private seasonNow(): number {
    const m = this.client.state.meta;
    return m ? dateFromTick(m.tick, m.calendar).seasonIndex : 1;
  }

  itemIcon(id: string): Texture {
    return this.texture(`icon:${id}`, () => {
      const reg = this.reg!;
      const it = reg.items[reg.itemIdx(id)!]!;
      let art: HTMLCanvasElement | null = null;
      if (it.places) {
        const b = reg.blocks[reg.blockIdx(it.places)!]!;
        art = CLIFF_STYLES.has(b.style) ? paintCliffTop(b, 0, 0) : b.style === 'tree' ? paintTree(b, 1, 0).canvas : paintObject(b, 0).canvas;
      } else if (it.placesFloor) art = paintFloor(reg.floors[reg.floorIdx(it.placesFloor)!]!, 0);
      return paintItemIcon(it, art);
    });
  }

  /** Data URL for React UI icons (inventory, hotbar). */
  iconUrl = (() => {
    const cache = new Map<string, string>();
    return (id: string): string => {
      let u = cache.get(id);
      if (!u && this.reg) {
        const src = this.itemIcon(id).source.resource as HTMLCanvasElement;
        u = src.toDataURL();
        cache.set(id, u);
      }
      return u ?? '';
    };
  })();

  // --------------------------------------------------------------- chunks
  private onChunks(ids: number[]): void {
    const w = this.tw;
    if (!w) return;
    for (const id of ids) {
      const { cx, cy, z } = w.chunkCoords(id);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (cx + dx < 0 || cy + dy < 0 || cx + dx >= w.chunksX || cy + dy >= w.chunksY) continue;
        const g = this.chunks.get(z * w.chunksPerLevel + (cy + dy) * w.chunksX + cx + dx);
        if (g) g.stale = true;
      }
    }
  }

  private destroyChunk(g: ChunkGfx): void {
    g.ground.destroy({ children: true });
    for (const s of g.objects) s.destroy();
  }

  private buildChunk(id: number): ChunkGfx {
    const w = this.tw!;
    const reg = this.reg!;
    const { cx, cy, z } = w.chunkCoords(id);
    const ground = new Container();
    const objects: Sprite[] = [];
    const season = this.season;
    const W = w.width;
    const isLiquid = (x: number, y: number) => !w.inBounds(x, y, z) || w.liquid[w.idx(x, y, z)]! > 128;
    const isCliff = (x: number, y: number) => {
      if (!w.inBounds(x, y, z)) return true;
      const b = reg.blocks[w.block[w.idx(x, y, z)]!];
      return !!b && CLIFF_STYLES.has(b.style) && b.solid;
    };
    for (let ty = 0; ty < CHUNK; ty++) {
      for (let tx = 0; tx < CHUNK; tx++) {
        const x = cx * CHUNK + tx;
        const y = cy * CHUNK + ty;
        const i = w.idx(x, y, z);
        const f = w.floor[i]!;
        const h = hash3(x, y, z * 7 + 1);
        const fs = new Sprite(this.floorTex(f, h % VARIANTS));
        fs.position.set(tx * T, ty * T);
        ground.addChild(fs);
        // floor transitions from higher-priority neighbours
        const myP = floorPriority(reg.floors[f]!);
        const nb = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
        nb.forEach(([dx, dy], side) => {
          if (!w.inBounds(x + dx, y + dy, z)) return;
          const nf = w.floor[w.idx(x + dx, y + dy, z)]!;
          if (nf === f || floorPriority(reg.floors[nf]!) <= myP) return;
          const s = new Sprite(this.fringeTex(nf, side));
          s.position.set(tx * T, ty * T);
          ground.addChild(s);
        });
        // liquids with shorelines
        if (w.liquid[i]! > 128) {
          const lt = w.liquidType[i]!;
          const ldef = reg.liquids[lt]!;
          const deep = isLiquid(x - 1, y) && isLiquid(x + 1, y) && isLiquid(x, y - 1) && isLiquid(x, y + 1) && isLiquid(x - 2, y) && isLiquid(x + 2, y);
          const ls = new Sprite(this.texture(`l${lt}:${deep ? 1 : 0}:${h % 3}`, () => paintLiquid(ldef, h % 3, deep)));
          ls.position.set(tx * T, ty * T);
          ground.addChild(ls);
          nb.forEach(([dx, dy], side) => {
            if (isLiquid(x + dx, y + dy)) return;
            const ss = new Sprite(this.texture(`sh${side}:${ldef.light > 0.3 ? 1 : 0}`, () => paintShore(side, ldef.light > 0.3, 0)));
            ss.position.set(tx * T, ty * T);
            ground.addChild(ss);
          });
        }
        // things standing on the tile
        const b = w.block[i]!;
        if (!b) continue;
        const def = reg.blocks[b]!;
        if (CLIFF_STYLES.has(def.style) && def.solid) {
          const mask = (isCliff(x, y - 1) ? 1 : 0) | (isCliff(x + 1, y) ? 2 : 0) | (isCliff(x, y + 1) ? 4 : 0) | (isCliff(x - 1, y) ? 8 : 0);
          const top = new Sprite(this.texture(`ct${b}:${mask}:${h % 2}`, () => paintCliffTop(def, mask, h % 2)));
          top.position.set(x * T, y * T - FRONT);
          top.zIndex = (y + 1) * T - 0.5;
          objects.push(top);
          if (!(mask & 4)) {
            const edges = (isCliff(x - 1, y) && !isCliff(x - 1, y + 1) ? 1 : 0) | (isCliff(x + 1, y) && !isCliff(x + 1, y + 1) ? 2 : 0);
            const fr = new Sprite(this.texture(`cf${b}:${edges}:${h % 2}`, () => paintCliffFront(def, edges, h % 2)));
            fr.position.set(x * T, y * T + T - FRONT);
            fr.zIndex = (y + 1) * T - 0.4;
            objects.push(fr);
          }
          continue;
        }
        const art = def.style === 'tree'
          ? this.texture(`tree${b}:${season}:${h % 3}`, () => paintTree(def, season, h % 3).canvas)
          : this.texture(`obj${b}:${h % 3}:${def.style === 'bush' ? season : 0}`, () => paintObject(def, h % 3, 0, season).canvas);
        const anchor = def.style === 'tree' ? { ox: 96 / 2 - T / 2, oy: 116 - T + 4 } : { ox: (48 - T) / 2, oy: 64 - T - 2 };
        const s = new Sprite(art);
        s.position.set(x * T - anchor.ox, y * T - anchor.oy);
        s.zIndex = def.style === 'stairs_down' ? y * T - 30 : (y + 1) * T - 1;
        if (def.style === 'stairs_down') {
          // flat on the floor: belongs to the ground layer visually
          s.position.set(tx * T - anchor.ox, ty * T - anchor.oy);
          ground.addChild(s);
        } else objects.push(s);
      }
    }
    ground.position.set(cx * CHUNK * T, cy * CHUNK * T);
    ground.cacheAsTexture({ scaleMode: 'nearest', resolution: 1 });
    this.groundLayer.addChild(ground);
    for (const s of objects) this.objectLayer.addChild(s);
    return { ground, objects, stale: false, lastUsed: performance.now() };
  }

  // ---------------------------------------------------------------- players
  private onPlayers(list: PlayerView[]): void {
    this.prev = this.cur;
    this.cur = new Map(list.map((p) => [p.id, p]));
    const now = performance.now();
    if (this.snapAt) this.snapPeriod = Math.max(20, Math.min(200, (now - this.snapAt) * 0.5 + this.snapPeriod * 0.5));
    this.snapAt = now;
    // reconcile own prediction
    const myId = this.client.state.myId;
    const sv = myId ? this.cur.get(myId) : undefined;
    if (!sv) return;
    if (!this.me || sv.z !== this.meZ || sv.dead || sv.mode === 'observer') {
      this.me = { x: sv.x, y: sv.y, z: sv.z, vx: 0, vy: 0, facing: sv.facing, swimming: sv.swimming, moving: false };
      this.meZ = sv.z;
      this.history = [];
      return;
    }
    const h = this.history.find((e) => e.seq === sv.seq);
    const ex = sv.x - (h ? h.x : this.me.x);
    const ey = sv.y - (h ? h.y : this.me.y);
    const err = Math.hypot(ex, ey);
    if (err > 2.5) {
      this.me.x = sv.x;
      this.me.y = sv.y;
      this.history = [];
    } else if (err > 0.02) {
      this.me.x += ex * 0.25;
      this.me.y += ey * 0.25;
      for (const e of this.history) {
        e.x += ex * 0.25;
        e.y += ey * 0.25;
      }
    }
    this.history = this.history.filter((e) => e.seq > sv.seq);
  }

  private charTex(p: PlayerView, frame: number): Texture {
    const a = p.appearance;
    const dir = p.facing;
    return this.texture(`ch:${a.skin}${a.hair}${a.hairStyle}${a.shirt}${a.pants}${a.shoes}${a.body}:${dir}:${frame}`, () => paintCharacter(a, dir, frame));
  }

  private drawPlayers(now: number): void {
    const myId = this.client.state.myId;
    const alpha = Math.min(1, (now - this.snapAt) / this.snapPeriod);
    const seen = new Set<string>();
    const z = this.viewZ();
    for (const [id, p] of this.cur) {
      if (p.z !== z || (p.mode === 'observer' && id !== myId)) continue;
      seen.add(id);
      let x = p.x;
      let y = p.y;
      let facing = p.facing;
      let moving = p.moving;
      if (id === myId && this.me && !p.dead && p.mode !== 'observer') {
        x = this.me.x;
        y = this.me.y;
        facing = this.me.facing;
        moving = this.me.moving;
      } else {
        const q = this.prev.get(id);
        if (q && q.z === p.z) {
          x = q.x + (p.x - q.x) * alpha;
          y = q.y + (p.y - q.y) * alpha;
        }
      }
      let g = this.playerSprites.get(id);
      if (!g) {
        const body = new Sprite();
        body.anchor.set(0.5, (CHAR_H - 4) / CHAR_H);
        const held = new Sprite();
        held.anchor.set(0.2, 0.8);
        this.objectLayer.addChild(body, held);
        g = { body, held, tag: null, name: '' };
        this.playerSprites.set(id, g);
      }
      const frame = p.swinging ? (now % 300 < 150 ? 5 : 6) : moving ? 1 + (Math.floor(now / 120) % 4) : 0;
      g.body.texture = this.charTex({ ...p, facing }, frame);
      g.body.position.set(x * T, y * T);
      g.body.zIndex = y * T;
      g.body.alpha = p.dead ? 0.3 : p.mode === 'observer' ? 0.5 : 1;
      g.body.visible = true;
      if (p.held && !p.dead) {
        g.held.texture = this.itemIcon(p.held);
        const side = facing === 1 ? -1 : 1;
        const sw = p.swinging ? (now % 300 < 150 ? -1.2 : 0.6) : 0;
        g.held.scale.set(0.62 * side, 0.62);
        g.held.rotation = (facing === 1 ? -0.4 : 0.4) + sw * side;
        g.held.position.set(x * T + (facing === 0 ? 7 : facing === 3 ? -7 : side * 6), y * T - 14);
        g.held.zIndex = facing === 3 ? y * T - 1 : y * T + 1;
        g.held.visible = true;
      } else g.held.visible = false;
      if (id !== myId) {
        if (!g.tag || g.name !== p.name) {
          g.tag?.destroy();
          g.tag = new Sprite(this.texture(`tag:${p.name}`, () => nameTag(p.name)));
          g.tag.anchor.set(0.5, 1);
          g.name = p.name;
          this.objectLayer.addChild(g.tag);
        }
        g.tag.position.set(x * T, y * T - CHAR_H + 6);
        g.tag.zIndex = 1e9;
        g.tag.visible = true;
      }
    }
    for (const [id, g] of this.playerSprites) {
      if (seen.has(id)) continue;
      if (!this.cur.has(id)) {
        g.body.destroy();
        g.held.destroy();
        g.tag?.destroy();
        this.playerSprites.delete(id);
      } else {
        g.body.visible = false;
        g.held.visible = false;
        if (g.tag) g.tag.visible = false;
      }
    }
  }

  // ---------------------------------------------------------------- update
  viewZ(): number {
    const myId = this.client.state.myId;
    const p = myId ? this.cur.get(myId) : undefined;
    return p ? p.z : Math.max(0, this.observerZ);
  }
  observerZ = 0;

  private update(): void {
    const reg = this.reg;
    const w = this.tw;
    if (!reg || !w) return;
    const now = performance.now();
    const s = this.client.state;
    const meta = s.meta!;
    // smooth world time
    let tick = meta.tick;
    if (s.sim && !s.sim.paused) tick += ((now - s.simAt) / 1000) * BASE_TICKS_PER_SECOND * s.sim.speed;
    const date = dateFromTick(tick, meta.calendar);
    if (date.seasonIndex !== this.season) {
      this.season = date.seasonIndex;
      for (const c of this.chunks.values()) c.stale = true;
    }
    this.stepPrediction(now);
    // camera
    const myId = s.myId;
    const mv = myId ? this.cur.get(myId) : undefined;
    if (mv && this.me && !this.freeCam && mv.mode !== 'observer') {
      this.cam.x += (this.me.x * T - this.cam.x) * 0.2;
      this.cam.y += (this.me.y * T - 12 - this.cam.y) * 0.2;
    } else if (this.freeCam || !mv || mv.mode === 'observer') {
      const k = 12 / this.cam.zoom;
      const c = this.controls;
      this.cam.x += ((c.right ? 1 : 0) - (c.left ? 1 : 0) + c.stickX) * k * (c.run ? 2.5 : 1);
      this.cam.y += ((c.down ? 1 : 0) - (c.up ? 1 : 0) + c.stickY) * k * (c.run ? 2.5 : 1);
    }
    this.cam.x = Math.max(0, Math.min(w.width * T, this.cam.x));
    this.cam.y = Math.max(0, Math.min(w.height * T, this.cam.y));
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    this.world.scale.set(this.cam.zoom);
    this.world.position.set(Math.round(sw / 2 - this.cam.x * this.cam.zoom), Math.round(sh / 2 - this.cam.y * this.cam.zoom));

    const z = this.viewZ();
    const tilePx = T * this.cam.zoom;
    const far = tilePx < 10;
    this.groundLayer.visible = !far;
    this.objectLayer.visible = !far;
    this.updateMap(far, z, now);
    if (!far) this.updateChunks(z, now);
    this.drawPlayers(now);
    if (!far) this.creatureLayer?.draw(now, z);
    this.drawCursor(z);
    this.updateLight(now, z, date.timeOfDay, far);
    this.stats.fps = Math.round(this.app.ticker.FPS);
    this.stats.sprites = this.objectLayer.children.length;
  }

  private stepPrediction(now: number): void {
    const myId = this.client.state.myId;
    const sv = myId ? this.cur.get(myId) : undefined;
    const dt = Math.min(0.25, this.app.ticker.deltaMS / 1000);
    this.physAcc += dt;
    const c = this.controls;
    let mx = c.stickX || (c.right ? 1 : 0) - (c.left ? 1 : 0);
    let my = c.stickY || (c.down ? 1 : 0) - (c.up ? 1 : 0);
    if (this.freeCam || !sv || sv.dead || sv.mode === 'observer') {
      mx = 0;
      my = 0;
    }
    while (this.physAcc >= PHYS_DT) {
      this.physAcc -= PHYS_DT;
      if (!myId || !sv) continue;
      const input: MoveInput = { mx, my, run: c.run, seq: ++this.seq };
      this.client.input(input);
      if (this.me && !sv.dead && sv.mode !== 'observer') {
        const me = this.client.state.me;
        moveBody(this.tw!, this.reg!, this.me, input, PHYS_DT, (me?.stamina ?? 100) > 5);
        this.history.push({ seq: input.seq, x: this.me.x, y: this.me.y });
        if (this.history.length > 90) this.history.shift();
      }
    }
    // held "use" (mouse or touch button)
    if (c.using && myId && sv && !sv.dead && now >= this.nextUse) {
      const t = this.targetTile();
      if (t) {
        this.client.act({ type: 'use', x: t.x, y: t.y });
        this.nextUse = now + this.useInterval();
      }
    }
  }

  private useInterval(): number {
    const me = this.client.state.me;
    const sel = me?.inventory[me.selected];
    const it = sel && this.reg ? this.reg.items[this.reg.itemIdx(sel.item)!] : undefined;
    if (it?.places || it?.placesFloor) return 230;
    return 1000 / (it?.tool?.speed ?? 2.2);
  }

  /** Tile the player is aiming at: hovered tile, else the tile in front of them. */
  targetTile(): { x: number; y: number } | null {
    if (this.hover) return this.hover;
    if (!this.me) return null;
    const d = [[0, 1], [-1, 0], [1, 0], [0, -1]][this.me.facing]!;
    return { x: Math.floor(this.me.x + d[0]! * 0.9), y: Math.floor(this.me.y - 0.1 + d[1]! * 0.9) };
  }

  private updateChunks(z: number, now: number): void {
    const w = this.tw!;
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    const a = this.screenToWorld(0, 0);
    const b = this.screenToWorld(sw, sh);
    const cx0 = Math.max(0, Math.floor(a.x / T / CHUNK) - 1);
    const cy0 = Math.max(0, Math.floor((a.y - 4 * T) / T / CHUNK) - 1);
    const cx1 = Math.min(w.chunksX - 1, Math.floor(b.x / T / CHUNK) + 1);
    const cy1 = Math.min(w.chunksY - 1, Math.floor((b.y + 4 * T) / T / CHUNK) + 1);
    const want: number[] = [];
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) want.push(z * w.chunksPerLevel + cy * w.chunksX + cx);
    const key = `${z}:${cx0}:${cy0}:${cx1}:${cy1}`;
    if (key !== this.lastViewKey || now - this.lastView > 3000) {
      this.lastViewKey = key;
      this.lastView = now;
      this.client.setView(z, want);
    }
    const wantSet = new Set(want);
    let built = 0;
    const centre = this.screenToWorld(sw / 2, sh / 2);
    want.sort((p, q) => {
      const pc = w.chunkCoords(p);
      const qc = w.chunkCoords(q);
      const d = (c: { cx: number; cy: number }) => (c.cx * CHUNK * T - centre.x) ** 2 + (c.cy * CHUNK * T - centre.y) ** 2;
      return d(pc) - d(qc);
    });
    for (const id of want) {
      if (!this.client.have.has(id)) continue;
      const g = this.chunks.get(id);
      if (g && !g.stale) {
        g.lastUsed = now;
        g.ground.visible = true;
        for (const s of g.objects) s.visible = true;
        continue;
      }
      if (built >= 2) continue; // spread work across frames
      if (g) this.destroyChunk(g);
      this.chunks.set(id, this.buildChunk(id));
      built++;
    }
    for (const [id, g] of this.chunks) {
      if (wantSet.has(id)) continue;
      g.ground.visible = false;
      for (const s of g.objects) s.visible = false;
      if (now - g.lastUsed > 20000 || this.chunks.size > 80) {
        this.destroyChunk(g);
        this.chunks.delete(id);
      }
    }
    this.stats.chunks = this.chunks.size;
  }

  private updateMap(far: boolean, z: number, now: number): void {
    if (!far) {
      if (this.mapSprite) this.mapSprite.visible = false;
      return;
    }
    if (this.client.offline) return this.updateMapLocal(z, now);
    if (!this.mapSprite || this.mapZ !== z || now - this.mapAt > 10000) {
      this.mapZ = z;
      this.mapAt = now;
      const url = `/api/map?z=${z}&t=${Math.floor(now / 10000)}`;
      void Promise.resolve().then(async () => {
        const img = new Image();
        img.src = url;
        await img.decode().catch(() => {});
        const tex = Texture.from(img);
        tex.source.scaleMode = 'nearest';
        if (!this.mapSprite) {
          this.mapSprite = new Sprite(tex);
          this.world.addChildAt(this.mapSprite, 0);
        } else this.mapSprite.texture = tex;
        this.mapSprite.scale.set(T);
      });
    }
    if (this.mapSprite) this.mapSprite.visible = true;
  }

  /** Offline demo: render the overview from the in-page world. */
  mapRenderer?: (z: number) => HTMLCanvasElement;
  private updateMapLocal(z: number, now: number): void {
    if (!this.mapRenderer) return;
    if (!this.mapSprite || this.mapZ !== z || now - this.mapAt > 5000) {
      this.mapZ = z;
      this.mapAt = now;
      const tex = Texture.from(this.mapRenderer(z));
      tex.source.scaleMode = 'nearest';
      if (!this.mapSprite) {
        this.mapSprite = new Sprite(tex);
        this.world.addChildAt(this.mapSprite, 0);
      } else this.mapSprite.texture = tex;
      this.mapSprite.scale.set(T);
    }
    this.mapSprite.visible = true;
  }

  private drawCursor(z: number): void {
    this.cursorG.clear();
    this.crackG.clear();
    const w = this.tw!;
    // mining cracks
    for (const [i, p] of this.client.damage) {
      const lz = Math.floor(i / w.levelSize);
      if (lz !== z) continue;
      const r = i % w.levelSize;
      const x = (r % w.width) * T;
      const y = Math.floor(r / w.width) * T;
      const def = this.reg!.blocks[w.block[i]!];
      const off = def && CLIFF_STYLES.has(def.style) ? FRONT : 8;
      const n = Math.ceil(p * 5);
      for (let k = 0; k < n; k++) {
        const hh = hash3(i, k, 3);
        const sx = x + 6 + (hh % 20);
        const sy = y - off + 6 + ((hh >> 5) % 20);
        this.crackG.moveTo(sx, sy).lineTo(sx + ((hh >> 9) % 9) - 4, sy + ((hh >> 13) % 9) - 4);
      }
      this.crackG.stroke({ color: 0x120c08, width: 1.6, alpha: 0.85 });
    }
    const me = this.me;
    const t = this.targetTile();
    if (!t || !me || this.freeCam) return;
    const reach = this.reachOfHeld();
    const inReach = Math.hypot(t.x + 0.5 - me.x, t.y + 0.5 - (me.y - 0.2)) <= reach + 0.75;
    const blk = w.inBounds(t.x, t.y, z) ? w.block[w.idx(t.x, t.y, z)]! : 0;
    const def = blk ? this.reg!.blocks[blk] : null;
    const lift = def && CLIFF_STYLES.has(def.style) ? FRONT : 0;
    this.cursorG.rect(t.x * T + 1, t.y * T + 1 - lift, T - 2, T - 2).stroke({ color: inReach ? 0xffffff : 0xff6a5a, width: 1.5, alpha: 0.9 });
  }

  private reachOfHeld(): number {
    const me = this.client.state.me;
    const sel = me?.inventory[me.selected];
    const it = sel && this.reg ? this.reg.items[this.reg.itemIdx(sel.item)!] : undefined;
    return it?.tool?.reach ?? 2.2;
  }

  // ---------------------------------------------------------------- light
  private updateLight(now: number, z: number, timeOfDay: number, far: boolean): void {
    if (now - this.lastLight < 120) return;
    this.lastLight = now;
    const w = this.tw!;
    const reg = this.reg!;
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    const a = this.screenToWorld(0, 0);
    const b = this.screenToWorld(sw, sh);
    const M = 8;
    const x0 = Math.max(0, Math.floor(a.x / T) - M);
    const y0 = Math.max(0, Math.floor(a.y / T) - M);
    const x1 = Math.min(w.width, Math.ceil(b.x / T) + M);
    const y1 = Math.min(w.height, Math.ceil(b.y / T) + M);
    const gw = x1 - x0;
    const gh = y1 - y0;
    if (gw <= 0 || gh <= 0) return;
    // ambient
    let amb: [number, number, number];
    if (z === 0) {
      const d = daylight(timeOfDay);
      const dusk = Math.max(0, 1 - Math.abs(d - 0.35) / 0.35) * 0.5;
      amb = [0.22 + 0.78 * d + dusk * 0.15, 0.26 + 0.74 * d - dusk * 0.05, 0.42 + 0.58 * d - dusk * 0.25];
    } else {
      const cave = reg.worldgen.caves[z - 1];
      const k = cave?.ambient ?? 0.05;
      amb = [0.16 + k, 0.16 + k, 0.2 + k];
    }
    const L = new Float32Array(gw * gh * 3);
    for (let i = 0; i < gw * gh; i++) {
      L[i * 3] = amb[0];
      L[i * 3 + 1] = amb[1];
      L[i * 3 + 2] = amb[2];
    }
    const glows: [number, number, number, [number, number, number]][] = [];
    const addLight = (lx: number, ly: number, power: number, col: [number, number, number]) => {
      const R = 2 + power * 7;
      const rx0 = Math.max(x0, Math.floor(lx - R));
      const rx1 = Math.min(x1 - 1, Math.ceil(lx + R));
      const ry0 = Math.max(y0, Math.floor(ly - R));
      const ry1 = Math.min(y1 - 1, Math.ceil(ly + R));
      for (let y = ry0; y <= ry1; y++) for (let x = rx0; x <= rx1; x++) {
        const d = Math.hypot(x + 0.5 - lx, y + 0.5 - ly) / R;
        if (d >= 1) continue;
        const k = (1 - d) * (1 - d) * 1.3;
        const o = ((y - y0) * gw + (x - x0)) * 3;
        L[o] += col[0] * k;
        L[o + 1] += col[1] * k;
        L[o + 2] += col[2] * k;
      }
    };
    const dark = (amb[0] + amb[1] + amb[2]) / 3 < 0.75;
    if (dark) {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = w.idx(x, y, z);
        const bl = w.block[i]!;
        const e = bl ? reg.emission[bl]! : 0;
        if (e > 0) {
          const c = hex(reg.blocks[bl]!.lightColor).map((v) => v / 255) as [number, number, number];
          addLight(x + 0.5, y + 0.5, e, c);
          glows.push([x, y, e, c]);
        }
        if (w.liquid[i]! > 128) {
          const ld = reg.liquids[w.liquidType[i]!];
          if (ld && ld.light > 0 && (x + y) % 2 === 0) addLight(x + 0.5, y + 0.5, ld.light * 0.6, [1, 0.45, 0.15]);
        }
      }
      // players carry a small lantern glow; a held torch is brighter
      for (const p of this.cur.values()) {
        if (p.z !== z || p.dead) continue;
        const torch = p.held === 'torch';
        const pos = p.id === this.client.state.myId && this.me ? this.me : p;
        addLight(pos.x, pos.y - 0.3, torch ? 1 : z > 0 ? 0.62 : 0.38, torch ? [1, 0.82, 0.55] : [0.78, 0.72, 0.62]);
        if (torch) glows.push([pos.x - 0.5, pos.y - 1, 0.8, [1, 0.8, 0.5]]);
      }
    }
    // write to canvas
    const cv = this.lightCanvas;
    if (cv.width !== gw || cv.height !== gh) {
      cv.width = gw;
      cv.height = gh;
    }
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(gw, gh);
    for (let i = 0; i < gw * gh; i++) {
      img.data[i * 4] = Math.min(255, L[i * 3]! * 255);
      img.data[i * 4 + 1] = Math.min(255, L[i * 3 + 1]! * 255);
      img.data[i * 4 + 2] = Math.min(255, L[i * 3 + 2]! * 255);
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    if (!this.lightSprite) {
      this.lightSprite = new Sprite(Texture.from(cv));
      this.lightSprite.texture.source.scaleMode = 'linear';
      this.lightSprite.blendMode = 'multiply';
      this.world.addChild(this.lightSprite);
    } else {
      if (this.lightSprite.texture.source.width !== gw || this.lightSprite.texture.source.height !== gh) {
        this.lightSprite.texture.destroy(true);
        this.lightSprite.texture = Texture.from(cv);
        this.lightSprite.texture.source.scaleMode = 'linear';
      } else this.lightSprite.texture.source.update();
    }
    this.lightSprite.position.set(x0 * T, y0 * T - T * 0.25);
    this.lightSprite.scale.set(T);
    this.lightSprite.visible = !far || true;
    // additive glow halos
    this.glowLayer.removeChildren().forEach((c) => c.destroy());
    const halo = this.texture('halo', () => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,0.55)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
      return c;
    });
    const darkness = Math.max(0, 1 - (amb[0] + amb[1] + amb[2]) / 3);
    for (const [gx, gy, e, c] of glows.slice(0, 120)) {
      const s = new Sprite(halo);
      s.anchor.set(0.5);
      s.position.set((gx + 0.5) * T, (gy + 0.5) * T - 10);
      s.scale.set((1 + e * 2.2) * (0.95 + Math.sin(now / 180 + gx) * 0.05));
      s.tint = (Math.round(c[0] * 255) << 16) | (Math.round(c[1] * 255) << 8) | Math.round(c[2] * 255);
      s.alpha = 0.55 * darkness;
      this.glowLayer.addChild(s);
    }
  }

  // ---------------------------------------------------------------- input
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - this.app.screen.width / 2) / this.cam.zoom + this.cam.x, y: (sy - this.app.screen.height / 2) / this.cam.zoom + this.cam.y };
  }

  /** Tile under a screen point; cliff blocks are hit on their raised top face too. */
  screenToTile(sx: number, sy: number): { x: number; y: number } {
    const p = this.screenToWorld(sx, sy);
    const x = Math.floor(p.x / T);
    const yRaised = Math.floor((p.y + FRONT) / T);
    const w = this.tw;
    if (w && this.reg) {
      const z = this.viewZ();
      if (w.inBounds(x, yRaised, z)) {
        const d = this.reg.blocks[w.block[w.idx(x, yRaised, z)]!];
        if (d && CLIFF_STYLES.has(d.style) && d.solid) return { x, y: yRaised };
      }
    }
    return { x, y: Math.floor(p.y / T) };
  }

  zoomBy(f: number): void {
    this.cam.zoom = Math.max(0.08, Math.min(4, this.cam.zoom * f));
  }

  private bindInput(): void {
    const cv = this.app.canvas;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    let panFrom: { x: number; y: number; cx: number; cy: number } | null = null;
    const local = (e: PointerEvent | WheelEvent) => {
      const r = cv.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('pointermove', (e) => {
      const p = local(e);
      if (e.pointerType === 'mouse') this.hover = this.screenToTile(p.x, p.y);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (pinch) this.zoomBy(d / pinch);
        pinch = d;
      } else if (panFrom && pointers.size === 1) {
        this.cam.x = panFrom.cx - (p.x - panFrom.x) / this.cam.zoom;
        this.cam.y = panFrom.cy - (p.y - panFrom.y) / this.cam.zoom;
      }
    });
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId);
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pointers.size === 2) {
        this.controls.using = false;
        panFrom = null;
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        return;
      }
      const t = this.screenToTile(p.x, p.y);
      const observer = !this.me || this.freeCam || this.cur.get(this.client.state.myId ?? '')?.mode === 'observer';
      if (observer || e.button === 1) {
        panFrom = { x: p.x, y: p.y, cx: this.cam.x, cy: this.cam.y };
        return;
      }
      if (e.button === 2) {
        this.interactAt(t);
        return;
      }
      if (e.pointerType !== 'mouse') this.hover = t;
      this.controls.using = true;
      this.nextUse = 0;
    });
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (!pointers.size) {
        panFrom = null;
        this.controls.using = false;
        if (e.pointerType !== 'mouse') this.hover = null;
      }
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => {
      if (!pointers.size) this.hover = null;
    });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey || this.freeCam || !this.me) this.zoomBy(Math.exp(-e.deltaY * 0.0015));
      else this.onWheelSlot?.(Math.sign(e.deltaY));
    }, { passive: false });
  }
  onWheelSlot?: (dir: number) => void;

  /** Interact (stairs, stations) or eat with the right button / action key. */
  interactAt(t: { x: number; y: number } | null): void {
    const target = t ?? this.targetTile();
    const w = this.tw;
    const reg = this.reg;
    if (!target || !w || !reg) return;
    const z = this.viewZ();
    const def = w.inBounds(target.x, target.y, z) ? reg.blocks[w.block[w.idx(target.x, target.y, z)]!] : undefined;
    if (def?.station) this.onInteractStation?.(def.station);
    else if (def?.stairs) this.client.act({ type: 'interact', x: target.x, y: target.y });
    else {
      // look for stairs right next to the player
      if (this.me) {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const x = Math.floor(this.me.x) + dx;
          const y = Math.floor(this.me.y) + dy;
          if (w.inBounds(x, y, z) && reg.blocks[w.block[w.idx(x, y, z)]!]?.stairs) {
            this.client.act({ type: 'interact', x, y });
            return;
          }
        }
      }
      const me = this.client.state.me;
      const sel = me?.inventory[me.selected];
      if (sel && reg.items[reg.itemIdx(sel.item)!]?.food) this.client.act({ type: 'eat' });
    }
  }

  reg_levels(): number {
    return this.tw?.levels ?? 1;
  }

  /** Name of the level the camera shows. */
  levelName(): string {
    const z = this.viewZ();
    return z === 0 ? 'Surface' : (this.reg?.worldgen.caves[z - 1]?.name ?? `Level ${z}`);
  }

  blockAt(x: number, y: number): BlockDef | null {
    const w = this.tw;
    if (!w || !this.reg || !w.inBounds(x, y, this.viewZ())) return null;
    return this.reg.blocks[w.block[w.idx(x, y, this.viewZ())]!] ?? null;
  }
}

function nameTag(name: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = 'bold 11px system-ui, sans-serif';
  const w = Math.ceil(ctx.measureText(name).width) + 10;
  c.width = w;
  c.height = 16;
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(10,14,20,0.6)';
  ctx.beginPath();
  ctx.roundRect(0, 0, w, 16, 6);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillText(name, 5, 12);
  return c;
}

export { CHAR_W };
