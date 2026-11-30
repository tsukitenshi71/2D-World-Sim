// PixiJS world renderer. Two levels of detail:
//  - overview: one texture, 1 pixel per tile (zoomed-out view, minimap, widget)
//  - detail:   8×8 pixel-art per tile, painted per chunk on demand with an LRU cache
// Plus cosmetic layers: water sparkles, day/night tint, weather particles, brush cursor.
import { Application, BufferImageSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { ContentRegistry } from '../../../shared/content/registry.ts';
import { hashString, valueNoise } from '../../../shared/rng.ts';
import { overviewPixel, hexToRgb } from '../../../shared/render/palette.ts';
import { dateFromTick, daylight, seasonalSwing, BASE_TICKS_PER_SECOND } from '../../../shared/sim/clock.ts';
import { CHUNK, effectiveTemperature, type WorldGrid } from '../../../shared/world.ts';
import type { EditTool } from '../../../shared/edits.ts';
import type { WorldClient } from '../net/client.ts';
import { CHUNK_PX, TILE_PX, paintChunk, type ArtEnv } from './tileArt.ts';
import { RealisticTerrain } from './realistic.ts';
import { CreatureLayer } from './creatureLayer.ts';

export type ArtStyle = 'realistic' | 'pixel';

/** Sprite tint matching the terrain shader's sun/ambient light (warm at dawn/dusk, blue at night). */
function lightTint(day: number): number {
  const ang = (day - 0.25) * Math.PI * 2;
  const elev = Math.sin(ang);
  const t = Math.min(1, Math.max(0, (elev + 0.12) / 0.34));
  const dl = t * t * (3 - 2 * t);
  const golden = (1 - Math.min(1, Math.max(0, (elev - 0.05) / 0.4))) * dl;
  const r = 0.36 + dl * 0.64 + golden * 0.08;
  const g = 0.4 + dl * 0.6 - golden * 0.12;
  const b = 0.62 + dl * 0.38 - golden * 0.25;
  const c = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return (c(r) << 16) | (c(g) << 8) | c(b);
}

function savedStyle(): ArtStyle {
  try {
    return localStorage.getItem('aiworld.artStyle') === 'pixel' ? 'pixel' : 'realistic';
  } catch {
    return 'realistic';
  }
}

export type ToolId = 'inspect' | 'spawn' | EditTool;

export interface ToolState {
  tool: ToolId;
  radius: number;
  strength: number;
  biome: string;
  species: string;
  count: number;
}

interface DetailEntry {
  sprite: Sprite;
  source: BufferImageSource;
  data: Uint8ClampedArray;
  stale: boolean;
  lastUsed: number;
}

interface Particle {
  g: Graphics;
  life: number;
  max: number;
  vx: number;
  vy: number;
}

const DETAIL_TILE_PX = 4.5;
const MID_TILE_PX = 0.9;

interface LodCache {
  map: Map<number, DetailEntry>;
  ppt: number;
  max: number;
  budget: number;
  layer: Container;
}

export class WorldView {
  app = new Application();
  private world = new Container();
  private detailLayer = new Container();
  private fxLayer = new Container();
  private screenLayer = new Container();
  private overviewSprite: Sprite | null = null;
  private overviewSource: BufferImageSource | null = null;
  overviewData: Uint8ClampedArray | null = null;
  private overviewDirty = false;
  private overviewLastUpload = 0;
  private midLayer = new Container();
  private lodDetail: LodCache = { map: new Map(), ppt: TILE_PX, max: 200, budget: 3, layer: this.detailLayer };
  private lodMid: LodCache = { map: new Map(), ppt: 2, max: 1500, budget: 24, layer: this.midLayer };
  private nightOverlay = new Graphics();
  private brush = new Graphics();
  private sparkles: Particle[] = [];
  private weather: Particle[] = [];
  private grid: WorldGrid | null = null;
  private reg: ContentRegistry | null = null;
  private rgb: [number, number, number][] = [];
  private env: ArtEnv = { swing: 0, seasonIndex: 0, seedHash: 0 };
  private envKey = '';
  private frame = 0;
  private disposed = false;
  private unsub: (() => void)[] = [];
  /** Camera centre in world units (tile * TILE_PX) and zoom in screen px per world unit. */
  cam = { x: 0, y: 0, zoom: 0.25 };
  tool: ToolState = { tool: 'inspect', radius: 3, strength: 0.5, biome: 'forest', species: 'deer', count: 3 };
  readonly creatures = new CreatureLayer();
  followId: number | null = null;
  hover: { x: number; y: number } | null = null;
  onHover?: (t: { x: number; y: number } | null) => void;
  onInspect?: (t: { x: number; y: number }, f: { x: number; y: number }) => void;
  onCamera?: () => void;
  showWeather = true;
  artStyle: ArtStyle = savedStyle();
  private terrain: RealisticTerrain | null = null;
  private mobile = false;
  stats = { fps: 0, detailChunks: 0, painted: 0, resolution: 1, renderer: '' };

  private el: HTMLElement;
  private client: WorldClient;

  constructor(el: HTMLElement, client: WorldClient) {
    this.el = el;
    this.client = client;
  }

  async init(): Promise<void> {
    await this.app.init({
      resizeTo: this.el, background: '#0b1626', antialias: false, autoDensity: true,
      resolution: matchMedia('(pointer: coarse)').matches ? Math.min(window.devicePixelRatio || 1, 1.25) : Math.min(window.devicePixelRatio || 1, 2), preference: 'webgl', powerPreference: 'high-performance',
    });
    if (this.disposed) return;
    this.el.appendChild(this.app.canvas);
    try {
      const gl = (this.app.renderer as unknown as { gl?: WebGL2RenderingContext }).gl;
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      this.stats.renderer = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    } catch { /* ignore */ }
    this.app.canvas.style.touchAction = 'none';
    this.mobile = matchMedia('(pointer: coarse)').matches;
    this.lodDetail.max = this.mobile ? 80 : 200;
    this.world.addChild(this.midLayer, this.detailLayer, this.fxLayer, this.creatures.container, this.brush);
    this.nightOverlay.blendMode = 'multiply';
    this.screenLayer.addChild(this.nightOverlay);
    this.app.stage.addChild(this.world, this.screenLayer);
    this.app.ticker.add(() => this.update());
    this.bindInput();
    this.unsub.push(this.client.subscribe(() => this.syncWorld()));
    this.unsub.push(this.client.onChunks((c) => this.onChunks(c)));
    this.unsub.push(this.client.onFauna((snap) => this.creatures.ingest(snap, performance.now())));
    this.syncWorld();
  }

  dispose(): void {
    this.disposed = true;
    this.unsub.forEach((u) => u());
    try {
      this.app.destroy(true, { children: true, texture: true });
    } catch { /* not initialised */ }
  }

  // ------------------------------------------------------------ world data
  private worldVersion = -1;
  private syncWorld(): void {
    const s = this.client.state;
    if (s.worldVersion === this.worldVersion || !this.client.grid || !this.client.registry) return;
    this.worldVersion = s.worldVersion;
    const first = !this.grid;
    const sameSize = this.grid && this.grid.width === this.client.grid.width && this.grid.height === this.client.grid.height;
    this.grid = this.client.grid;
    this.reg = this.client.registry;
    this.creatures.setRegistry(this.reg);
    this.rgb = this.reg.biomes.map((b) => hexToRgb(b.color));
    this.env.seedHash = hashString(s.meta?.params.seed ?? '');
    for (const lod of [this.lodDetail, this.lodMid]) {
      for (const e of lod.map.values()) this.destroyDetail(e);
      lod.map.clear();
    }
    this.buildOverview();
    this.buildTerrain();
    if (first || !sameSize) this.fitWorld();
  }

  private buildTerrain(): void {
    this.terrain?.destroy();
    this.terrain = null;
    if (this.artStyle !== 'realistic' || !this.grid || !this.reg) return;
    this.terrain = new RealisticTerrain(this.grid, this.reg, this.env.seedHash, this.mobile);
    this.world.addChildAt(this.terrain.mesh, 0);
  }

  /** Switch between the realistic shader renderer and the pixel-art painter. */
  setArtStyle(style: ArtStyle): void {
    if (style === this.artStyle) return;
    this.artStyle = style;
    try {
      localStorage.setItem('aiworld.artStyle', style);
    } catch { /* ignore */ }
    this.buildTerrain();
    for (const lod of [this.lodDetail, this.lodMid]) for (const e of lod.map.values()) e.stale = true;
  }

  private buildOverview(): void {
    const g = this.grid!;
    this.overviewSprite?.destroy({ texture: true, textureSource: true });
    this.overviewData = new Uint8ClampedArray(g.size * 4);
    this.paintOverview(0, 0, g.width, g.height);
    this.overviewSource = new BufferImageSource({
      resource: new Uint8Array(this.overviewData.buffer), width: g.width, height: g.height, scaleMode: 'nearest',
    });
    this.overviewSource.scaleMode = 'linear';
    this.overviewSprite = new Sprite(new Texture({ source: this.overviewSource }));
    this.overviewSprite.scale.set(TILE_PX);
    this.world.addChildAt(this.overviewSprite, 0);
  }

  private paintOverview(x0: number, y0: number, w: number, h: number): void {
    const g = this.grid!;
    const out = this.overviewData!;
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const i = y * g.width + x;
      overviewPixel(g, this.reg!, this.rgb, i, out, i * 4, { seasonSwing: this.env.swing });
    }
  }

  private onChunks(chunks: number[]): void {
    const g = this.grid;
    if (!g) return;
    this.terrain?.updateChunks(chunks);
    for (const c of chunks) {
      const cx = c % g.chunksX;
      const cy = Math.floor(c / g.chunksX);
      this.paintOverview(cx * CHUNK, cy * CHUNK, CHUNK, CHUNK);
      // Neighbours too: shorelines and hillshade read across chunk edges.
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (cx + dx < 0 || cx + dx >= g.chunksX) continue;
        for (const lod of [this.lodDetail, this.lodMid]) {
          const e = lod.map.get((cy + dy) * g.chunksX + cx + dx);
          if (e) e.stale = true;
        }
      }
    }
    this.overviewDirty = true;
  }

  // ---------------------------------------------------------------- camera
  fitWorld(): void {
    const g = this.grid;
    if (!g) return;
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    this.cam.x = (g.width * TILE_PX) / 2;
    this.cam.y = (g.height * TILE_PX) / 2;
    this.cam.zoom = Math.min(sw / (g.width * TILE_PX), sh / (g.height * TILE_PX)) * 0.95;
    this.onCamera?.();
  }

  centerOnTile(tx: number, ty: number, tilePx?: number): void {
    this.cam.x = (tx + 0.5) * TILE_PX;
    this.cam.y = (ty + 0.5) * TILE_PX;
    if (tilePx) this.cam.zoom = tilePx / TILE_PX;
    this.clampCam();
    this.onCamera?.();
  }

  zoomAt(factor: number, sx = this.app.screen.width / 2, sy = this.app.screen.height / 2): void {
    const before = this.screenToWorld(sx, sy);
    this.cam.zoom *= factor;
    this.clampCam();
    const after = this.screenToWorld(sx, sy);
    this.cam.x += before.x - after.x;
    this.cam.y += before.y - after.y;
    this.clampCam();
    this.onCamera?.();
  }

  private clampCam(): void {
    const g = this.grid;
    if (!g) return;
    const ww = g.width * TILE_PX;
    const wh = g.height * TILE_PX;
    const minZoom = Math.min(this.app.screen.width / ww, this.app.screen.height / wh) * 0.5;
    this.cam.zoom = Math.max(minZoom, Math.min(6, this.cam.zoom));
    this.cam.x = Math.max(0, Math.min(ww, this.cam.x));
    this.cam.y = Math.max(0, Math.min(wh, this.cam.y));
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: (sx - this.app.screen.width / 2) / this.cam.zoom + this.cam.x,
      y: (sy - this.app.screen.height / 2) / this.cam.zoom + this.cam.y,
    };
  }

  screenToTile(sx: number, sy: number): { x: number; y: number } {
    const w = this.screenToWorld(sx, sy);
    return { x: Math.floor(w.x / TILE_PX), y: Math.floor(w.y / TILE_PX) };
  }

  /** Visible area in tile coordinates (for the minimap). */
  viewportTiles(): { x: number; y: number; w: number; h: number } {
    const a = this.screenToWorld(0, 0);
    const b = this.screenToWorld(this.app.screen.width, this.app.screen.height);
    return { x: a.x / TILE_PX, y: a.y / TILE_PX, w: (b.x - a.x) / TILE_PX, h: (b.y - a.y) / TILE_PX };
  }

  // ----------------------------------------------------------------- frame
  private update(): void {
    const g = this.grid;
    if (!g || !this.reg) return;
    this.frame++;
    const now = performance.now();
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    this.world.scale.set(this.cam.zoom);
    this.world.position.set(Math.round(sw / 2 - this.cam.x * this.cam.zoom), Math.round(sh / 2 - this.cam.y * this.cam.zoom));

    // Interpolated world time for smooth day/night between 4 Hz sim updates.
    const s = this.client.state;
    const meta = s.meta;
    let tick = meta?.tick ?? 0;
    if (s.sim && !s.sim.paused) tick += ((now - s.simAt) / 1000) * BASE_TICKS_PER_SECOND * s.sim.speed * (s.sim.lagging ? 0 : 1);
    const date = dateFromTick(tick, meta?.calendar ?? { daysPerSeason: 10 });
    const swing = seasonalSwing(date.yearProgress);
    const key = `${date.seasonIndex}:${Math.round(swing * 6)}`;
    if (key !== this.envKey) {
      this.envKey = key;
      this.env.swing = Math.round(swing * 6) / 6;
      this.env.seasonIndex = date.seasonIndex;
      for (const lod of [this.lodDetail, this.lodMid]) for (const e of lod.map.values()) e.stale = true;
      this.paintOverview(0, 0, g.width, g.height);
      this.overviewDirty = true;
    }
    if (this.overviewDirty && now - this.overviewLastUpload > 300) {
      this.overviewSource!.update();
      this.overviewDirty = false;
      this.overviewLastUpload = now;
    }

    const realistic = !!this.terrain;
    if (this.overviewSprite) this.overviewSprite.visible = !realistic;
    this.detailLayer.visible = !realistic;
    this.midLayer.visible = !realistic;
    this.fxLayer.visible = !realistic;
    if (realistic) {
      this.terrain!.flush(now);
      this.terrain!.setFrame({
        time: now / 1000, day: date.timeOfDay, swing, season: date.seasonIndex, zoomTilePx: this.cam.zoom * TILE_PX,
        cloud: 0.35 + 0.4 * valueNoise(now / 60000, 0, 1, this.env.seedHash),
      });
      this.nightOverlay.visible = false;
      this.stats.detailChunks = 1;
    } else {
      this.updateDetail(now);
      this.updateNight(date.timeOfDay, sw, sh);
      this.updateSparkles();
    }
    this.updateWeather(now, date.seasonIndex, sw, sh);
    this.updateBrush();
    if (this.followId !== null) {
      const p = this.creatures.positionOf(this.followId, now);
      if (p) {
        this.cam.x += (p.x * TILE_PX - this.cam.x) * 0.15;
        this.cam.y += (p.y * TILE_PX - this.cam.y) * 0.15;
      } else this.followId = null;
    }
    {
      const a0 = this.screenToWorld(0, 0);
      const b0 = this.screenToWorld(sw, sh);
      this.creatures.update(now, { x0: a0.x / TILE_PX, y0: a0.y / TILE_PX, x1: b0.x / TILE_PX, y1: b0.y / TILE_PX }, this.cam.zoom * TILE_PX, lightTint(date.timeOfDay));
    }
    this.stats.fps = Math.round(this.app.ticker.FPS);
    this.adaptQuality(now);
  }

  private lastAdapt = 0;
  /** Dynamic resolution: drop render resolution on slow GPUs, raise it again when there is headroom. */
  private adaptQuality(now: number): void {
    if (now - this.lastAdapt < 2500 || !this.terrain) return;
    this.lastAdapt = now;
    const r = this.app.renderer;
    const fps = this.app.ticker.FPS;
    const max = matchMedia('(pointer: coarse)').matches ? Math.min(window.devicePixelRatio || 1, 1.25) : Math.min(window.devicePixelRatio || 1, 2);
    let next = r.resolution;
    if (fps < 28) next = Math.max(0.5, r.resolution - 0.25);
    else if (fps > 55 && r.resolution < max) next = Math.min(max, r.resolution + 0.25);
    if (next !== r.resolution) {
      r.resolution = next;
      r.resize(this.app.screen.width, this.app.screen.height, next);
    }
    this.stats.resolution = next;
  }

  private updateDetail(now: number): void {
    const tilePx = this.cam.zoom * TILE_PX;
    const lods = [this.lodDetail, this.lodMid];
    const active = tilePx >= DETAIL_TILE_PX ? this.lodDetail : tilePx >= MID_TILE_PX ? this.lodMid : null;
    for (const lod of lods) for (const e of lod.map.values()) e.sprite.visible = false;
    this.stats.detailChunks = 0;
    if (!active) return;
    // Mid level stays visible underneath detail while detail chunks are still being painted.
    if (active === this.lodDetail) this.showLod(this.lodMid, now, tilePx, true);
    this.stats.detailChunks = this.showLod(active, now, tilePx, false);
  }

  private showLod(lod: LodCache, now: number, tilePx: number, onlyCached: boolean): number {
    const g = this.grid!;
    const a = this.screenToWorld(0, 0);
    const b = this.screenToWorld(this.app.screen.width, this.app.screen.height);
    const cx0 = Math.max(0, Math.floor(a.x / CHUNK_PX));
    const cy0 = Math.max(0, Math.floor(a.y / CHUNK_PX));
    const cx1 = Math.min(g.chunksX - 1, Math.floor(b.x / CHUNK_PX));
    const cy1 = Math.min(g.chunksY - 1, Math.floor(b.y / CHUNK_PX));
    const want: { c: number; d: number }[] = [];
    const ccx = (cx0 + cx1) / 2;
    const ccy = (cy0 + cy1) / 2;
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) want.push({ c: cy * g.chunksX + cx, d: (cx - ccx) ** 2 + (cy - ccy) ** 2 });
    want.sort((p, q) => p.d - q.d);
    let budget = onlyCached ? 0 : lod.budget;
    const texelsPerScreenPx = lod.ppt / tilePx;
    const scaleMode = texelsPerScreenPx <= 1.01 ? 'nearest' : 'linear';
    let shown = 0;
    const started = performance.now();
    for (const { c } of want) {
      let e = lod.map.get(c);
      if (!e || e.stale) {
        if (budget <= 0 || performance.now() - started > 10) {
          if (e) {
            e.sprite.visible = true; // slightly stale art beats a hole
            shown++;
          }
          continue;
        }
        budget--;
        e = e ?? this.createChunkEntry(lod, c);
        paintChunk(g, this.reg!, c % g.chunksX, Math.floor(c / g.chunksX), this.env, e.data, lod.ppt);
        e.source.update();
        e.stale = false;
        this.stats.painted++;
      }
      if (e.source.scaleMode !== scaleMode) e.source.scaleMode = scaleMode;
      e.sprite.visible = true;
      e.lastUsed = now;
      shown++;
    }
    if (lod.map.size > lod.max) {
      const old = [...lod.map.entries()].filter(([, e]) => !e.sprite.visible).sort((p, q) => p[1].lastUsed - q[1].lastUsed);
      for (const [c, e] of old.slice(0, lod.map.size - lod.max)) {
        this.destroyDetail(e);
        lod.map.delete(c);
      }
    }
    return shown;
  }

  private createChunkEntry(lod: LodCache, c: number): DetailEntry {
    const g = this.grid!;
    const px = CHUNK * lod.ppt;
    const data = new Uint8ClampedArray(px * px * 4);
    const source = new BufferImageSource({ resource: new Uint8Array(data.buffer), width: px, height: px, scaleMode: 'nearest' });
    const sprite = new Sprite(new Texture({ source }));
    sprite.position.set((c % g.chunksX) * CHUNK_PX, Math.floor(c / g.chunksX) * CHUNK_PX);
    sprite.scale.set(TILE_PX / lod.ppt);
    lod.layer.addChild(sprite);
    const e: DetailEntry = { sprite, source, data, stale: true, lastUsed: 0 };
    lod.map.set(c, e);
    return e;
  }

  private destroyDetail(e: DetailEntry): void {
    e.sprite.destroy({ texture: true, textureSource: true });
  }

  private updateNight(timeOfDay: number, sw: number, sh: number): void {
    const light = daylight(timeOfDay);
    // Lerp white (day) → deep blue (night), with a warm tint around dawn/dusk.
    const night = [92, 108, 172];
    const dusk = [255, 190, 140];
    const twilight = Math.max(0, 1 - Math.abs(light - 0.3) / 0.3) * 0.45;
    const ch = (k: number) => {
      const base = night[k]! + (255 - night[k]!) * light;
      return Math.round(base + (dusk[k]! - base) * twilight);
    };
    const r = ch(0);
    const g = ch(1);
    const b = ch(2);
    this.nightOverlay.clear().rect(0, 0, sw, sh).fill({ color: (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.min(255, b) });
    this.nightOverlay.visible = light < 0.999 || twilight > 0.01;
  }

  private updateSparkles(): void {
    const g = this.grid!;
    const tilePx = this.cam.zoom * TILE_PX;
    for (const p of this.sparkles) {
      p.life++;
      p.g.alpha = Math.sin((p.life / p.max) * Math.PI) * 0.9;
      if (p.life >= p.max) p.g.visible = false;
    }
    if (tilePx < 4 || this.sparkles.filter((p) => p.g.visible).length > 50) return;
    const a = this.screenToWorld(0, 0);
    const b = this.screenToWorld(this.app.screen.width, this.app.screen.height);
    for (let k = 0; k < 3; k++) {
      const tx = Math.floor((a.x + Math.random() * (b.x - a.x)) / TILE_PX);
      const ty = Math.floor((a.y + Math.random() * (b.y - a.y)) / TILE_PX);
      if (!g.inBounds(tx, ty) || !this.reg!.isWater(g.layers.biome[g.idx(tx, ty)]!)) continue;
      let p = this.sparkles.find((s) => !s.g.visible);
      if (!p) {
        if (this.sparkles.length >= 60) continue;
        p = { g: new Graphics().rect(0, 0, 2, 1).fill(0xffffff).rect(0.5, -0.5, 1, 2).fill(0xffffff), life: 0, max: 40, vx: 0, vy: 0 };
        this.fxLayer.addChild(p.g);
        this.sparkles.push(p);
      }
      p.g.position.set(tx * TILE_PX + Math.random() * 6, ty * TILE_PX + Math.random() * 6);
      p.g.visible = true;
      p.life = 0;
      p.max = 30 + Math.random() * 40;
    }
  }

  /** Cosmetic weather: rain or snow depending on the climate under the camera. */
  private updateWeather(now: number, season: number, sw: number, sh: number): void {
    const g = this.grid!;
    const tx = Math.floor(this.cam.x / TILE_PX);
    const ty = Math.floor(this.cam.y / TILE_PX);
    let intensity = 0;
    let snow = false;
    if (this.showWeather && g.inBounds(tx, ty) && this.cam.zoom * TILE_PX >= 3) {
      const i = g.idx(tx, ty);
      const temp = effectiveTemperature(g.layers.temperature[i]!, g.layers.height[i]!) + this.env.swing * 0.12;
      const wetness = (this.client.state.content ? 1 : 0) * (0.35 + (season === 0 || season === 2 ? 0.15 : 0));
      const storm = valueNoise(now / 9000 + tx / 60, ty / 60, 1, this.env.seedHash);
      intensity = Math.max(0, (storm - (1 - wetness)) * 3);
      snow = temp < 0.2;
    }
    const target = Math.round(Math.min(1, intensity) * 160);
    while (this.weather.length < target) {
      const p: Particle = { g: new Graphics(), life: 0, max: 0, vx: 0, vy: 0 };
      this.screenLayer.addChild(p.g);
      this.weather.push(p);
      this.resetDrop(p, sw, sh, snow, true);
    }
    while (this.weather.length > target) this.weather.pop()!.g.destroy();
    for (const p of this.weather) {
      p.g.x += p.vx;
      p.g.y += p.vy;
      if (p.g.y > sh || p.g.x > sw + 10 || p.g.x < -10 || (p.max === 1) !== snow) this.resetDrop(p, sw, sh, snow, false);
    }
  }

  private resetDrop(p: Particle, sw: number, sh: number, snow: boolean, anywhere: boolean): void {
    p.g.clear();
    if (snow) p.g.rect(0, 0, 2, 2).fill({ color: 0xffffff, alpha: 0.85 });
    else p.g.moveTo(0, 0).lineTo(-2, 9).stroke({ color: 0xbcd6ff, alpha: 0.5, width: 1 });
    p.max = snow ? 1 : 0;
    p.vx = snow ? (Math.random() - 0.5) * 0.8 : -1.2;
    p.vy = snow ? 0.8 + Math.random() * 0.8 : 7 + Math.random() * 4;
    p.g.position.set(Math.random() * (sw + 40), anywhere ? Math.random() * sh : -10);
  }

  private updateBrush(): void {
    this.brush.clear();
    if (!this.hover || this.tool.tool === 'inspect' || this.tool.tool === 'spawn') return;
    const r = (this.tool.radius + 0.5) * TILE_PX;
    const cx = (this.hover.x + 0.5) * TILE_PX;
    const cy = (this.hover.y + 0.5) * TILE_PX;
    this.brush.circle(cx, cy, r).stroke({ color: 0xffffff, width: 1.5 / this.cam.zoom, alpha: 0.9 });
    this.brush.circle(cx, cy, r + 1 / this.cam.zoom).stroke({ color: 0x000000, width: 1 / this.cam.zoom, alpha: 0.4 });
  }

  // ----------------------------------------------------------------- input
  private bindInput(): void {
    const cv = this.app.canvas;
    const pointers = new Map<number, { x: number; y: number }>();
    let mode: 'none' | 'pan' | 'stroke' | 'pinch' = 'none';
    let downAt = { x: 0, y: 0 };
    let moved = 0;
    let pinch = { d: 0, mx: 0, my: 0 };
    let strokeId = '';
    let lastSent: { x: number; y: number } | null = null;
    let holdTimer = 0;
    const rect = () => cv.getBoundingClientRect();
    const local = (e: PointerEvent | WheelEvent) => ({ x: e.clientX - rect().left, y: e.clientY - rect().top });

    const sendEdit = (t: { x: number; y: number }) => {
      const tool = this.tool;
      if (tool.tool === 'inspect' || tool.tool === 'spawn') return;
      this.client.send({
        type: 'edit', strokeId,
        cmd: { tool: tool.tool as EditTool, x: t.x, y: t.y, radius: tool.radius, strength: tool.strength, biome: tool.tool === 'paint' ? tool.biome : undefined },
      });
      lastSent = t;
    };
    const strokeTo = (t: { x: number; y: number }) => {
      if (!lastSent) return sendEdit(t);
      const dx = t.x - lastSent.x;
      const dy = t.y - lastSent.y;
      const dist = Math.hypot(dx, dy);
      const step = Math.max(1, this.tool.radius * 0.7);
      if (dist < step) return;
      const n = Math.ceil(dist / step);
      const from = lastSent;
      for (let k = 1; k <= n; k++) sendEdit({ x: Math.round(from.x + (dx * k) / n), y: Math.round(from.y + (dy * k) / n) });
    };
    const endStroke = () => {
      if (mode === 'stroke') this.client.send({ type: 'endStroke', strokeId });
      clearInterval(holdTimer);
      lastSent = null;
    };

    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId);
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pointers.size === 2) {
        endStroke();
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), mx: (a!.x + b!.x) / 2, my: (a!.y + b!.y) / 2 };
        mode = 'pinch';
        return;
      }
      if (pointers.size > 2) return;
      downAt = p;
      moved = 0;
      const canEdit = this.client.state.role === 'god';
      if (e.button === 0 && canEdit && this.tool.tool === 'spawn') {
        const t = this.screenToTile(p.x, p.y);
        if (this.grid?.inBounds(t.x, t.y)) this.client.send({ type: 'spawn', species: this.tool.species, x: t.x, y: t.y, count: this.tool.count });
        mode = 'pan';
        moved = 99;
        return;
      }
      if (e.button === 1 || e.button === 2 || this.tool.tool === 'inspect' || !canEdit) {
        mode = 'pan';
      } else {
        mode = 'stroke';
        strokeId = Math.random().toString(36).slice(2, 10);
        const t = this.screenToTile(p.x, p.y);
        sendEdit(t);
        // Holding still keeps shaping (e.g. keep raising a mountain).
        holdTimer = window.setInterval(() => this.hover && mode === 'stroke' && (this.tool.tool === 'raise' || this.tool.tool === 'lower' || this.tool.tool === 'smooth') && sendEdit(this.hover), 90);
      }
    });
    cv.addEventListener('pointermove', (e) => {
      const p = local(e);
      const prev = pointers.get(e.pointerId);
      const t = this.screenToTile(p.x, p.y);
      this.hover = this.grid?.inBounds(t.x, t.y) ? t : null;
      this.onHover?.(this.hover);
      if (!prev) return;
      pointers.set(e.pointerId, p);
      if (mode === 'pinch' && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        const mx = (a!.x + b!.x) / 2;
        const my = (a!.y + b!.y) / 2;
        this.cam.x -= (mx - pinch.mx) / this.cam.zoom;
        this.cam.y -= (my - pinch.my) / this.cam.zoom;
        if (pinch.d > 0) this.zoomAt(d / pinch.d, mx, my);
        pinch = { d, mx, my };
        this.clampCam();
        this.onCamera?.();
      } else if (mode === 'pan') {
        moved += Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
        this.cam.x -= (p.x - prev.x) / this.cam.zoom;
        this.cam.y -= (p.y - prev.y) / this.cam.zoom;
        this.clampCam();
        this.onCamera?.();
      } else if (mode === 'stroke' && this.hover) {
        strokeTo(this.hover);
      }
    });
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (mode === 'pan' && moved < 6 && e.button === 0) {
        const t = this.screenToTile(downAt.x, downAt.y);
        const w = this.screenToWorld(downAt.x, downAt.y);
        if (this.grid?.inBounds(t.x, t.y)) this.onInspect?.(t, { x: w.x / TILE_PX, y: w.y / TILE_PX });
      }
      endStroke();
      mode = pointers.size ? mode : 'none';
      if (pointers.size < 2 && mode === 'pinch') mode = 'none';
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => {
      if (!pointers.size) {
        this.hover = null;
        this.onHover?.(null);
      }
    });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = local(e);
      this.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), p.x, p.y);
    }, { passive: false });
  }

  panBy(dx: number, dy: number): void {
    this.cam.x += dx / this.cam.zoom;
    this.cam.y += dy / this.cam.zoom;
    this.clampCam();
    this.onCamera?.();
  }
}
