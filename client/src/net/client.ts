// Browser-side connection to the host: auto-reconnecting WebSocket, a local
// mirror of the world tiles, and a tiny observable state store for React.
import { ContentRegistry, type RegistryDTO } from '../../../shared/content/registry.ts';
import {
  BIN_CHUNKS, BIN_ENTITIES, BIN_WORLD, decodeBinary, type ClientInfo, type ClientMessage, type ServerMessage, type SimStatus,
  type TileInfo, type WorldEvent, type WorldMeta,
} from '../../../shared/protocol.ts';
import { CLIENT_LAYERS, CHUNK, WorldGrid, type LayerName } from '../../../shared/world.ts';

/** Latest wildlife snapshot from the host (positions in tiles). */
export interface FaunaSnapshot {
  count: number;
  ids: Uint32Array;
  x: Float32Array;
  y: Float32Array;
  species: Uint8Array;
  state: Uint8Array;
  facing: Int8Array;
  age: Uint8Array;
}

export function decodeFauna(raw: Uint8Array): FaunaSnapshot {
  const n = Math.floor(raw.length / 12);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const s: FaunaSnapshot = {
    count: n, ids: new Uint32Array(n), x: new Float32Array(n), y: new Float32Array(n),
    species: new Uint8Array(n), state: new Uint8Array(n), facing: new Int8Array(n), age: new Uint8Array(n),
  };
  for (let k = 0; k < n; k++) {
    const o = k * 12;
    s.ids[k] = dv.getUint32(o, true);
    s.x[k] = dv.getUint16(o + 4, true) / 32;
    s.y[k] = dv.getUint16(o + 6, true) / 32;
    s.species[k] = dv.getUint8(o + 8);
    s.state[k] = dv.getUint8(o + 9);
    s.facing[k] = dv.getInt8(o + 10);
    s.age[k] = dv.getUint8(o + 11);
  }
  return s;
}

export type FaunaListener = (snap: FaunaSnapshot) => void;

export type ConnStatus = 'connecting' | 'online' | 'offline';

export interface ClientState {
  conn: ConnStatus;
  clientId: string | null;
  role: ClientInfo['role'];
  appVersion: string;
  meta: WorldMeta | null;
  content: RegistryDTO | null;
  sim: SimStatus | null;
  events: WorldEvent[];
  clients: ClientInfo[];
  canUndo: boolean;
  canRedo: boolean;
  tileInfo: TileInfo | null;
  loading: string | null;
  /** Bumps whenever the tile mirror is replaced (new world). */
  worldVersion: number;
  latencyMs: number | null;
  lastNotice: { level: string; message: string; at: number } | null;
  /** performance.now() when the last sim update arrived (for smooth clock interpolation). */
  simAt: number;
}

type Listener = () => void;
export type ChunkListener = (chunks: number[]) => void;
export type EventListener = (e: WorldEvent) => void;

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export class WorldClient {
  state: ClientState = {
    conn: 'connecting', clientId: null, role: 'spectator', appVersion: '', meta: null, content: null, sim: null,
    events: [], clients: [], canUndo: false, canRedo: false, tileInfo: null, loading: null, worldVersion: 0,
    latencyMs: null, lastNotice: null, simAt: 0,
  };
  grid: WorldGrid | null = null;
  registry: ContentRegistry | null = null;
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  protected chunkListeners = new Set<ChunkListener>();
  protected eventListeners = new Set<EventListener>();
  protected faunaListeners = new Set<FaunaListener>();
  fauna: FaunaSnapshot | null = null;
  private retry = 0;
  private pingTimer?: number;
  private binQueue: Promise<void> = Promise.resolve();
  private pendingFauna: ArrayBuffer | null = null;
  private closed = false;
  readonly view: 'game' | 'widget' | 'dashboard';
  readonly offline: boolean;

  constructor(view: 'game' | 'widget' | 'dashboard', opts: { offline?: boolean } = {}) {
    this.view = view;
    this.offline = !!opts.offline;
    if (!this.offline) this.connect();
  }

  // ------------------------------------------------------------ observable
  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getState = (): ClientState => this.state;

  onChunks(fn: ChunkListener): () => void {
    this.chunkListeners.add(fn);
    return () => this.chunkListeners.delete(fn);
  }

  onFauna(fn: FaunaListener): () => void {
    this.faunaListeners.add(fn);
    return () => this.faunaListeners.delete(fn);
  }

  protected emitFauna(snap: FaunaSnapshot): void {
    this.fauna = snap;
    for (const l of this.faunaListeners) l(snap);
  }

  onEvent(fn: EventListener): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  protected set(patch: Partial<ClientState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  // ------------------------------------------------------------ connection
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
      const name = localStorage.getItem('aiworld.name') ?? undefined;
      this.send({ type: 'hello', name: name || undefined, view: this.view });
      clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.send({ type: 'ping', t: performance.now() }), 5000);
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') this.onMessage(JSON.parse(ev.data) as ServerMessage);
      else {
        const buf = ev.data as ArrayBuffer;
        if (new Uint8Array(buf, 0, 1)[0] === BIN_ENTITIES) {
          // Wildlife snapshots supersede each other: keep only the newest so slow devices never build a backlog.
          const queued = this.pendingFauna !== null;
          this.pendingFauna = buf;
          if (!queued) {
            this.binQueue = this.binQueue
              .then(() => {
                const b = this.pendingFauna;
                this.pendingFauna = null;
                return b ? this.onBinary(b) : undefined;
              })
              .catch((e) => console.error(e));
          }
          return;
        }
        this.binQueue = this.binQueue.then(() => this.onBinary(buf)).catch((e) => console.error(e));
      }
    };
    ws.onclose = () => {
      clearInterval(this.pingTimer);
      if (this.closed) return;
      this.set({ conn: this.retry > 1 ? 'offline' : 'connecting' });
      const delay = Math.min(8000, 500 * 2 ** this.retry++);
      setTimeout(() => this.connect(), delay);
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

  private onMessage(m: ServerMessage): void {
    switch (m.type) {
      case 'hello':
        this.set({ clientId: m.clientId, role: m.role, appVersion: m.appVersion });
        break;
      case 'world':
        if (!this.registry || JSON.stringify(m.content) !== JSON.stringify(this.state.content)) this.registry = ContentRegistry.fromDTO(m.content);
        this.set({ meta: m.meta, content: m.content, loading: m.meta.id === this.state.meta?.id ? this.state.loading : 'Receiving world…' });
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
      case 'tileInfo':
        this.set({ tileInfo: m.info });
        break;
      case 'undoState':
        this.set({ canUndo: m.canUndo, canRedo: m.canRedo });
        break;
      case 'notice':
        this.set({ lastNotice: { level: m.level, message: m.message, at: Date.now() } });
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
    const raw = await inflate(payload);
    if (kind === BIN_WORLD) {
      const n = header.width * header.height;
      const layers: Partial<Record<LayerName, Uint8Array>> = {};
      (header.layers as LayerName[]).forEach((l, k) => (layers[l] = raw.slice(k * n, (k + 1) * n)));
      this.grid = new WorldGrid(header.width, header.height, layers);
      this.set({ worldVersion: this.state.worldVersion + 1, loading: null });
    } else if (kind === BIN_ENTITIES) {
      if (header.worldId !== this.state.meta?.id) return;
      this.emitFauna(decodeFauna(raw));
    } else if (kind === BIN_CHUNKS) {
      const grid = this.grid;
      if (!grid || header.worldId !== this.state.meta?.id) return;
      const per = CHUNK * CHUNK * CLIENT_LAYERS.length;
      const chunks = header.chunks as number[];
      chunks.forEach((c, k) => grid.unpackChunk(c % grid.chunksX, Math.floor(c / grid.chunksX), raw.subarray(k * per, (k + 1) * per), CLIENT_LAYERS));
      for (const l of this.chunkListeners) l(chunks);
    }
  }
}

let shared: WorldClient | null = null;
export function getClient(view: 'game' | 'widget' | 'dashboard'): WorldClient {
  if (!shared) shared = new WorldClient(view);
  return shared;
}
