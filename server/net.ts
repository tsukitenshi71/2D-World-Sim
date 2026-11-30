// WebSocket hub: validates every client message, applies rate limits and
// relays authoritative state. Clients never mutate the world directly.
import type { IncomingMessage, Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { ClientMessageSchema, PROTOCOL_VERSION, type ClientInfo, type ServerMessage } from '../shared/protocol.ts';
import { APP_VERSION } from './config.ts';
import type { WorldHost } from './host.ts';

interface Client {
  id: string;
  ws: WebSocket;
  info: ClientInfo;
  editsThisSecond: number;
  windowStart: number;
}

export function isLoopback(addr: string | undefined): boolean {
  return !!addr && (addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1');
}

export class NetHub {
  private clients = new Map<string, Client>();
  private wss: WebSocketServer;
  host!: WorldHost;

  constructor(server: Server) {
    this.wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
    this.wss.on('connection', (ws, req) => this.onConnect(ws, req));
  }

  get count(): number {
    return this.clients.size;
  }

  list(): ClientInfo[] {
    return [...this.clients.values()].map((c) => c.info);
  }

  broadcast(msg: ServerMessage): void {
    const text = JSON.stringify(msg);
    for (const c of this.clients.values()) if (c.ws.readyState === c.ws.OPEN) c.ws.send(text);
  }

  broadcastBinary(data: Uint8Array): void {
    for (const c of this.clients.values()) if (c.ws.readyState === c.ws.OPEN) c.ws.send(data, { binary: true });
  }

  private send(c: Client, msg: ServerMessage): void {
    if (c.ws.readyState === c.ws.OPEN) c.ws.send(JSON.stringify(msg));
  }

  private async sendWorld(c: Client): Promise<void> {
    const host = this.host;
    if (!host.hasWorld()) {
      this.send(c, { type: 'worldLoading', message: host.busy ?? 'Preparing world…' });
      return;
    }
    this.send(c, { type: 'world', meta: host.meta, content: host.reg.toDTO() });
    const frame = await host.worldFrame();
    if (c.ws.readyState === c.ws.OPEN) c.ws.send(frame, { binary: true });
    this.send(c, { type: 'events', events: host.store.listEvents(host.meta.id, { limit: 60 }) });
    this.send(c, { type: 'undoState', ...host.undoState() });
    this.send(c, { type: 'sim', sim: host.status() });
  }

  private onConnect(ws: WebSocket, req: IncomingMessage): void {
    const id = randomUUID().slice(0, 8);
    // Phase 1: the host only listens on loopback by default, so local clients are gods.
    // Remote roles/permissions arrive with multiplayer (Phase 6).
    const role: ClientInfo['role'] = isLoopback(req.socket.remoteAddress) ? 'god' : 'spectator';
    const client: Client = { id, ws, info: { id, name: `Player ${id.slice(0, 4)}`, view: 'game', role }, editsThisSecond: 0, windowStart: Date.now() };
    this.clients.set(id, client);
    this.send(client, { type: 'hello', clientId: id, protocol: PROTOCOL_VERSION, appVersion: APP_VERSION, role });
    void this.sendWorld(client);
    this.broadcast({ type: 'presence', clients: this.list() });

    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      let parsed;
      try {
        parsed = ClientMessageSchema.safeParse(JSON.parse(data.toString()));
      } catch {
        return this.send(client, { type: 'notice', level: 'error', message: 'Malformed message' });
      }
      if (!parsed.success) return this.send(client, { type: 'notice', level: 'error', message: `Rejected message: ${parsed.error.issues[0]?.message}` });
      try {
        this.handle(client, parsed.data);
      } catch (e) {
        this.send(client, { type: 'notice', level: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    });
    ws.on('close', () => {
      this.clients.delete(id);
      this.broadcast({ type: 'presence', clients: this.list() });
    });
    ws.on('error', () => ws.close());
  }

  private handle(c: Client, msg: import('../shared/protocol.ts').ClientMessage): void {
    const host = this.host;
    const god = c.info.role === 'god';
    const needGod = () => {
      if (!god) throw new Error('Spectators cannot change the world');
    };
    if (host.busy && msg.type !== 'ping' && msg.type !== 'hello') throw new Error(`Host is busy: ${host.busy}`);
    switch (msg.type) {
      case 'hello':
        if (msg.name) c.info.name = msg.name.replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 32) || c.info.name;
        if (msg.view) c.info.view = msg.view;
        this.broadcast({ type: 'presence', clients: this.list() });
        break;
      case 'requestWorld':
        void this.sendWorld(c);
        break;
      case 'setSpeed':
        needGod();
        host.setSpeed(msg.speed);
        break;
      case 'setPaused':
        needGod();
        host.setPaused(msg.paused, c.info.name);
        break;
      case 'edit': {
        needGod();
        const now = Date.now();
        if (now - c.windowStart > 1000) {
          c.windowStart = now;
          c.editsThisSecond = 0;
        }
        if (++c.editsThisSecond > 90) return; // drop excess brush samples
        host.edit(`${c.id}:${msg.strokeId}`, msg.cmd);
        break;
      }
      case 'endStroke':
        needGod();
        this.broadcast({ type: 'undoState', ...host.endStroke(`${c.id}:${msg.strokeId}`, c.info.name) });
        break;
      case 'undo':
      case 'redo':
        needGod();
        if (msg.type === 'undo' ? host.undo() : host.redo()) this.broadcast({ type: 'undoState', ...host.undoState() });
        break;
      case 'spawn':
        needGod();
        host.spawnAnimals(msg.species, msg.x, msg.y, msg.count, c.info.name);
        break;
      case 'inspect': {
        const info = host.inspect(msg.x, msg.y, msg.fx, msg.fy);
        if (info) this.send(c, { type: 'tileInfo', info });
        break;
      }
      case 'ping':
        this.send(c, { type: 'pong', t: msg.t });
        break;
    }
  }

  closeAll(): void {
    for (const c of this.clients.values()) c.ws.close(1001, 'Host shutting down');
    this.wss.close();
  }
}
