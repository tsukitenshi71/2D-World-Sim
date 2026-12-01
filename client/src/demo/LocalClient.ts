// Offline "host in the page" for the phone/browser demo build. Runs the same
// shared Game rules and world generator as the real host, in memory.
import { ContentRegistry } from '../../../shared/content/registry.ts';
import { Game, type Action } from '../../../shared/game/game.ts';
import { generateWorld } from '../../../shared/game/gen.ts';
import { PHYS_DT, type Appearance, type MoveInput } from '../../../shared/game/player.ts';
import { defaultGenParams, type WorldGenParams } from '../../../shared/game/world.ts';
import type { ClientMessage, SimStatus, WorldEvent, WorldMeta } from '../../../shared/protocol.ts';
import { BASE_TICKS_PER_SECOND, DEFAULT_DAYS_PER_SEASON, TICKS_PER_DAY, dateFromTick } from '../../../shared/sim/clock.ts';
import corePack from '../../../content/packs/core/pack.json';
import { WorldClient, characterKey } from '../net/client.ts';

import { Director } from '../../../shared/sim/director.ts';
import { eraName } from '../../../shared/sim/realm.ts';
export class LocalClient extends WorldClient {
  game: Game | null = null;
  private sim = { speed: 1, paused: false };
  private tickDebt = 0;
  private last = performance.now();
  private dirty = new Set<number>();
  private eventId = 0;
  private lastRev = -1;
  director: Director | null = null;
  private realmRev = -1;
  private lastPush = 0;

  constructor() {
    super('game', { offline: true });
    this.registry = ContentRegistry.fromPacks([corePack]);
    this.set({ conn: 'online', clientId: 'you', role: 'admin', appVersion: 'demo', clients: [{ id: 'you', name: 'You', view: 'game', role: 'admin', playerId: null }] });
    setInterval(() => this.loop(), 1000 / 30);
  }

  newWorld(name: string, params: Partial<WorldGenParams>): void {
    this.set({ loading: `Shaping "${name}"…` });
    setTimeout(() => {
      const p = defaultGenParams(params);
      const reg = this.registry!;
      const { world, report } = generateWorld(p, reg);
      const ts = new Date().toISOString();
      const meta: WorldMeta = {
        id: `demo_${p.seed}`, name, kind: 'layered', width: p.width, height: p.height, levels: world.levels, params: p,
        calendar: { daysPerSeason: DEFAULT_DAYS_PER_SEASON }, tick: Math.round(TICKS_PER_DAY * 0.1), spawn: report.spawn, createdAt: ts, updatedAt: ts,
        parentWorldId: null, parentSnapshotId: null, origin: 'generated',
      };
      this.world = world;
      this.have = new Set(Array.from({ length: world.totalChunks }, (_, k) => k));
      this.game = new Game(world, reg, report.spawn, p.seed, {
        touch: (x, y, z) => this.dirty.add(world.chunkId(x, y, z)),
        event: (type, sev, msg) => this.emit(type, sev, msg),
      });
      this.director = new Director(this.game, null, p.era, {
        seed: p.seed, daysPerYear: DEFAULT_DAYS_PER_SEASON * 4, maintenanceMs: 60_000,
        event: (type, sev, msg) => this.emit(type, sev, msg),
      });
      this.set({ meta, content: reg.toDTO(), events: [], worldVersion: this.state.worldVersion + 1, loading: null, myId: null, me: null, realm: null });
      this.emit('world.created', 'important', `The world "${name}" was shaped from seed "${p.seed}" with ${world.levels - 1} cave levels below.`);
    }, 30);
  }

  private emit(type: string, severity: WorldEvent['severity'], message: string): void {
    const meta = this.state.meta;
    if (!meta) return;
    const event: WorldEvent = { id: ++this.eventId, worldId: meta.id, tick: meta.tick, type, severity, message, createdAt: new Date().toISOString() };
    this.set({ events: [event, ...this.state.events].slice(0, 200) });
    for (const l of this.eventListeners) l(event);
  }

  override join(name: string, appearance?: Partial<Appearance>): void {
    const g = this.game;
    const meta = this.state.meta;
    if (!g || !meta) return;
    if (this.state.myId) g.leave(this.state.myId);
    const p = g.join(characterKey(meta.id), name, appearance);
    this.lastRev = -1;
    this.set({ myId: p.id });
  }

  override input(i: MoveInput): void {
    if (this.game && this.state.myId) this.game.setInput(this.state.myId, i);
  }

  override act(action: Action): void {
    if (!this.game || !this.state.myId) return;
    const r = this.game.act(this.state.myId, action);
    if (!r.ok && r.error && r.error !== 'cooldown') this.notice('warn', r.error);
  }

  override setView(): void {}

  override send(msg: ClientMessage): void {
    if (msg.type === 'setSpeed') this.sim.speed = msg.speed;
    else if (msg.type === 'setPaused') this.sim.paused = msg.paused;
    else if (msg.type === 'leave' && this.game && this.state.myId) {
      this.game.leave(this.state.myId);
      this.set({ myId: null, me: null });
    }
  }

  private status(): SimStatus {
    return { tick: this.state.meta?.tick ?? 0, speed: this.sim.speed, paused: this.sim.paused, tps: 0, tickMs: 0, lagging: false, population: 0, civilizations: 0, fauna: this.game?.creatures.list.size ?? 0, players: this.game?.players.size ?? 0 };
  }

  private loop(): void {
    const now = performance.now();
    const dt = Math.min(250, now - this.last);
    this.last = now;
    const g = this.game;
    const meta = this.state.meta;
    if (!g || !meta || this.state.loading) return;
    if (this.sim.paused || this.director?.inMaintenance) {
      if (this.director?.inMaintenance && Date.now() >= (this.director.realm.state.maintenanceUntil ?? 0)) this.tickDebt = 1; // fall through to the transition
      else return;
    }
    for (let k = 0; k < Math.max(1, Math.round(dt / (PHYS_DT * 1000))); k++) g.step();
    this.tickDebt += (dt / 1000) * BASE_TICKS_PER_SECOND * this.sim.speed;
    while (this.tickDebt >= 1) {
      const prev = dateFromTick(meta.tick, meta.calendar);
      meta.tick++;
      this.tickDebt--;
      const cur = dateFromTick(meta.tick, meta.calendar);
      if (cur.seasonIndex !== prev.seasonIndex) this.emit('calendar.season', 'info', `${cur.season} arrives.`);
    }
    const day = Math.floor(meta.tick / TICKS_PER_DAY);
    g.setClock(day, dateFromTick(meta.tick, meta.calendar).timeOfDay, this.director?.era ?? 1);
    const d = this.director;
    if (d) {
      d.onClock(day, Date.now());
      if (d.rev !== this.realmRev) {
        this.realmRev = d.rev;
        this.set({ realm: d.view(day) });
      }
      if (d.inMaintenance && Date.now() >= (d.realm.state.maintenanceUntil ?? 0)) {
        const next = d.realm.nextEra();
        this.director = null;
        this.newWorld(meta.name.replace(/ — .*$/, '') + ` — ${eraName(next)}`, { ...meta.params, seed: Math.random().toString(36).slice(2, 10), era: next });
        return;
      }
    }
    if (this.dirty.size) {
      const c = [...this.dirty];
      this.dirty.clear();
      this.emitChunks(c);
    }
    if (now - this.lastPush > 50) {
      this.lastPush = now;
      this.emitPlayers({ t: now, list: [...g.players.values()].map((p) => g.view(p)) });
      const mz = this.state.myId ? g.players.get(this.state.myId)?.z ?? 0 : 0;
      if (Math.floor(now / 100) !== Math.floor((now - 50) / 100)) this.emitCreatures({ t: now, z: mz, list: g.creatures.encode((c) => c.z === mz, g.now) });
      this.damage = new Map(g.damageList());
      const me = this.state.myId ? g.players.get(this.state.myId) : undefined;
      if (me && me.rev !== this.lastRev) {
        this.lastRev = me.rev;
        this.set({ me: g.private(me), sim: this.status(), simAt: now });
      } else if (Math.floor(now / 250) !== Math.floor((now - 50) / 250)) this.set({ sim: this.status(), simAt: now });
    }
  }
}
