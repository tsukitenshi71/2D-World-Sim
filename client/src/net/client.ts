// Browser-side connection to the host: auto-reconnecting WebSocket, a local
// mirror of the chunks this client has received, player snapshots and the
// owning player's private state. Observable for React via subscribe/getState.
import { ContentRegistry, type RegistryDTO } from '../../../shared/content/registry.ts';
import type { PlayerPrivate, PlayerView, Action } from '../../../shared/game/game.ts';
import type { Appearance, MoveInput } from '../../../shared/game/player.ts';
import { CHUNK_BYTES, TileWorld } from '../../../shared/game/world.ts';
import {
  BIN_CHUNKS, decodeBinary, type ClientInfo, type ClientMessage, type ServerMessage, type SimStatus, type WorldEvent, type WorldMeta,
} from '../../../shared/protocol.ts';

import type { RealmView } from '../../../shared/sim/realm.ts';
export interface CreatureSnap {
  t: number;
  z: number;
  list: number[];
}

export type ConnStatus = 'connecting' | 'online' | 'offline';

export interface ClientState {
  conn: ConnStatus;
  clientId: string | null;
  role: ClientInfo['role'];
  appVersion: string;
  meta: WorldMeta | null;
  content: RegistryDTO | null;
  sim: SimStatus | null;
  simAt: number;
  events: WorldEvent[];
  clients: ClientInfo[];
  myId: string | null;
  me: PlayerPrivate | null;
  loading: string | null;
  worldVersion: number;
  latencyMs: number | null;
  lastNotice: { level: string; message: string; at: number } | null;
  realm: RealmView | null;
}

export interface PlayerSnap {
  t: number;
  list: PlayerView[];
}

type Listener = () => void;
export type ChunkListener = (chunks: number[]) => void;
export type EventListener = (e: WorldEvent) => void;
export type PlayersListener = (snap: PlayerSnap) => void;

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Stable per-browser character key (so returning players get their character back). */
export function characterKey(worldId: string): string {
  const st = storage();
  const k = `aiworld.key.${worldId}`;
  let v = st?.getItem(k) ?? st?.getItem('aiworld.key') ?? null;
  if (!v) {
    v = `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`.slice(0, 24);
    try {
      st?.setItem('aiworld.key', v);
    } catch { /* ignore */ }
  }
  return v;
}

export class WorldClient {
  state: ClientState = {
    conn: 'connecting', clientId: null, role: 'spectator', appVersion: '', meta: null, content: null, sim: null, simAt: 0,
    events: [], clients: [], myId: null, me: null, loading: null, worldVersion: 0, latencyMs: null, lastNotice: null, realm: null,
  };
  world: TileWorld | null = null;
  registry: ContentRegistry | null = null;
  /** chunk ids present in the local mirror */
  have = new Set<number>();
  players: PlayerSnap = { t: 0, list: [] };
  damage = new Map<number, number>();
  /** latest creature snapshot (flat groups of 6, see CreatureSystem.encode) */
  creatures: CreatureSnap = { t: 0, z: 0, list: [] };
  protected creatureListeners = new Set<(s: CreatureSnap) => void>();
  readonly view: 'game' | 'widget' | 'dashboard';
  readonly offline: boolean;
  protected ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  protected chunkListeners = new Set<ChunkListener>();
  protected eventListeners = new Set<EventListener>();
  protected playerListeners = new Set<PlayersListener>();
  private retry = 0;
  private pingTimer?: number;
  private binQueue: Promise<void> = Promise.resolve();
  private closed = false;
  private joinReq: { name: string; appearance?: Partial<Appearance> } | null = null;

  constructor(view: 'game' | 'widget' | 'dashboard', opts: { offline?: boolean } = {}) {
    this.view = view;
    this.offline = !!opts.offline;
    if (!this.offline) this.connect();
  }

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getState = (): ClientState => this.state;

  onChunks(fn: ChunkListener): () => void {
    this.chunkListeners.add(fn);
    return () => this.chunkListeners.delete(fn);
  }

  onEvent(fn: EventListener): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  onCreatures(fn: (s: CreatureSnap) => void): () => void {
    this.creatureListeners.add(fn);
    return () => this.creatureListeners.delete(fn);
  }

  protected emitCreatures(snap: CreatureSnap): void {
    this.creatures = snap;
    for (const l of this.creatureListeners) l(snap);
  }

  onPlayers(fn: PlayersListener): () => void {
    this.playerListeners.add(fn);
    return () => this.playerListeners.delete(fn);
  }

  protected set(patch: Partial<ClientState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  protected emitChunks(chunks: number[]): void {
    for (const l of this.chunkListeners) l(chunks);
  }

  protected emitPlayers(snap: PlayerSnap): void {
    this.players = snap;
    for (const l of this.playerListeners) l(snap);
  }

  // ------------------------------------------------------------- actions
  join(name: string, appearance?: Partial<Appearance>): void {
    this.joinReq = { name, appearance };
    if (this.state.meta) this.send({ type: 'join', key: characterKey(this.state.meta.id), name, appearance });
  }

  input(i: MoveInput): void {
    this.send({ type: 'input', ...i });
  }

  act(action: Action): void {
    this.send({ type: 'act', action } as ClientMessage);
  }

  /** Tell the host which chunks we want (it sends missing ones and keeps them updated). */
  setView(z: number, chunks: number[]): void {
    this.send({ type: 'view', z, chunks: chunks.slice(0, 600) });
  }

  notice(level: string, message: string): void {
    this.set({ lastNotice: { level, message, at: Date.now() } });
  }

  // ---------------------------------------------------------- connection
  private connect(): void {
    if (this.closed) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.set({ conn: 'connecting' });
    ws.onopen = () => {
      this.retry = 0;
      this.set({ conn: 'online' });
      this.send({ type: 'hello', name: storage()?.getItem('aiworld.name') || undefined, view: this.view });
      clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.send({ type: 'ping', t: performance.now() }), 5000);
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') this.onMessage(JSON.parse(ev.data) as ServerMessage);
      else {
        const buf = ev.data as ArrayBuffer;
        this.binQueue = this.binQueue.then(() => this.onBinary(buf)).catch((e) => console.error(e));
      }
    };
    ws.onclose = () => {
      clearInterval(this.pingTimer);
      if (this.closed) return;
      this.set({ conn: this.retry > 1 ? 'offline' : 'connecting', myId: null });
      setTimeout(() => this.connect(), Math.min(8000, 500 * 2 ** this.retry++));
    };
    ws.onerror = () => ws.close();
  }

  close(): void {
    this.closed = true;
    this.ws?.close();
  }

  send(msg: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  protected installWorld(meta: WorldMeta, content: RegistryDTO): void {
    const sameContent = JSON.stringify(content) === JSON.stringify(this.state.content);
    if (!this.registry || !sameContent) this.registry = ContentRegistry.fromDTO(content);
    if (!this.world || this.state.meta?.id !== meta.id || this.world.width !== meta.width) {
      this.world = new TileWorld(meta.width, meta.height, meta.levels);
      this.have.clear();
    } else {
      this.have.clear(); // the host resends everything after a world message
    }
    this.set({ meta, content, worldVersion: this.state.worldVersion + 1, loading: null, myId: null, me: null });
  }

  private onMessage(m: ServerMessage): void {
    switch (m.type) {
      case 'hello':
        this.set({ clientId: m.clientId, role: m.role, appVersion: m.appVersion });
        break;
      case 'world':
        this.installWorld(m.meta, m.content);
        if (this.joinReq && this.view === 'game') this.join(this.joinReq.name, this.joinReq.appearance);
        break;
      case 'you':
        this.set({ myId: m.playerId });
        break;
      case 'me':
        this.set({ me: m.me });
        break;
      case 'players':
        this.emitPlayers({ t: performance.now(), list: m.list });
        break;
      case 'damage':
        this.damage = new Map(m.list);
        break;
      case 'realm':
        this.set({ realm: m.realm });
        break;
      case 'creatures':
        this.emitCreatures({ t: performance.now(), z: m.z, list: m.list });
        break;
      case 'sim':
        if (this.state.meta) this.state.meta.tick = m.sim.tick;
        this.set({ sim: m.sim, simAt: performance.now() });
        break;
      case 'events':
        this.set({ events: m.events });
        break;
      case 'event':
        this.set({ events: [m.event, ...this.state.events].slice(0, 200) });
        for (const l of this.eventListeners) l(m.event);
        break;
      case 'presence':
        this.set({ clients: m.clients });
        break;
      case 'result':
        if (!m.ok && m.error) this.notice('warn', m.error);
        break;
      case 'notice':
        this.notice(m.level, m.message);
        break;
      case 'worldLoading':
        this.set({ loading: m.message });
        break;
      case 'pong':
        this.set({ latencyMs: Math.round(performance.now() - m.t) });
        break;
    }
  }

  private async onBinary(buf: ArrayBuffer): Promise<void> {
    const { kind, header, payload } = decodeBinary(buf);
    if (kind !== BIN_CHUNKS || !this.world || header.worldId !== this.state.meta?.id) return;
    const raw = await inflate(payload);
    const chunks = header.chunks as number[];
    chunks.forEach((c, k) => {
      this.world!.unpackChunk(c, raw.subarray(k * CHUNK_BYTES, (k + 1) * CHUNK_BYTES));
      this.have.add(c);
    });
    this.emitChunks(chunks);
  }
}

let shared: WorldClient | null = null;
export function getClient(view: 'game' | 'widget' | 'dashboard'): WorldClient {
  if (!shared) shared = new WorldClient(view);
  return shared;
}
