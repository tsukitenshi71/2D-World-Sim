// WebSocket hub: validates every client message, rate-limits, maps
// connections to player characters and streams chunks each client asked for.
import type { IncomingMessage, Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { ClientMessageSchema, PROTOCOL_VERSION, type ClientInfo, type ClientMessage, type ServerMessage } from '../shared/protocol.ts';
import { APP_VERSION } from './config.ts';
import type { StreamClient, WorldHost } from './host.ts';

interface Client extends StreamClient {
  ws: WebSocket;
  info: ClientInfo;
  budget: { t: number; acts: number; inputs: number };
}

export function isLoopback(addr: string | undefined): boolean {
  return !!addr && (addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1');
}

export class NetHub {
  private clientsById = new Map<string, Client>();
  private wss: WebSocketServer;
  host!: WorldHost;

  constructor(server: Server) {
    this.wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
    this.wss.on('connection', (ws, req) => this.onConnect(ws, req));
  }

  get count(): number {
    return this.clientsById.size;
  }

  clients(): Iterable<StreamClient> {
    return this.clientsById.values();
  }

  list(): ClientInfo[] {
    return [...this.clientsById.values()].map((c) => c.info);
  }

  broadcast(msg: ServerMessage): void {
    const text = JSON.stringify(msg);
    for (const c of this.clientsById.values()) if (c.ws.readyState === c.ws.OPEN) c.ws.send(text);
  }

  private onConnect(ws: WebSocket, req: IncomingMessage): void {
    const id = randomUUID().slice(0, 8);
    // Local connections administer the world; remote roles/permissions arrive with multiplayer hosting (Milestone 7).
    const role: ClientInfo['role'] = isLoopback(req.socket.remoteAddress) ? 'admin' : 'player';
    const c: Client = {
      id, ws, playerId: null, z: 0, wanted: new Set(), sent: new Set(), lastMeRev: -1,
      info: { id, name: `Visitor ${id.slice(0, 4)}`, view: 'game', role, playerId: null },
      budget: { t: Date.now(), acts: 0, inputs: 0 },
      sendJson: (m) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(m)),
      sendBinary: (d) => ws.readyState === ws.OPEN && ws.send(d, { binary: true }),
    };
    this.clientsById.set(id, c);
    c.sendJson({ type: 'hello', clientId: id, protocol: PROTOCOL_VERSION, appVersion: APP_VERSION, role });
    if (this.host.hasWorld()) this.host.sendWorldTo(c);
    else c.sendJson({ type: 'worldLoading', message: this.host.busy ?? 'Preparing world…' });
    this.broadcast({ type: 'presence', clients: this.list() });

    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      let parsed;
      try {
        parsed = ClientMessageSchema.safeParse(JSON.parse(data.toString()));
      } catch {
        return c.sendJson({ type: 'notice', level: 'error', message: 'Malformed message' });
      }
      if (!parsed.success) return c.sendJson({ type: 'notice', level: 'error', message: `Rejected message: ${parsed.error.issues[0]?.message}` });
      try {
        this.handle(c, parsed.data);
      } catch (e) {
        c.sendJson({ type: 'notice', level: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    });
    ws.on('close', () => {
      if (c.playerId && this.host.hasWorld()) this.host.leavePlayer(c.playerId);
      this.clientsById.delete(id);
      this.broadcast({ type: 'presence', clients: this.list() });
    });
    ws.on('error', () => ws.close());
  }

  private handle(c: Client, msg: ClientMessage): void {
    const host = this.host;
    const now = Date.now();
    if (now - c.budget.t > 1000) c.budget = { t: now, acts: 0, inputs: 0 };
    if (host.busy && msg.type !== 'ping' && msg.type !== 'hello') throw new Error(`Host is busy: ${host.busy}`);
    const admin = () => {
      if (c.info.role !== 'admin') throw new Error('Only the host can do that');
    };
    switch (msg.type) {
      case 'hello':
        if (msg.name) c.info.name = msg.name.replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 32) || c.info.name;
        if (msg.view) c.info.view = msg.view;
        this.broadcast({ type: 'presence', clients: this.list() });
        break;
      case 'join': {
        if (c.playerId) return c.sendJson({ type: 'you', playerId: c.playerId });
        // one connection per character
        for (const o of this.clientsById.values()) {
          if (o !== c && o.playerId && host.game.players.get(o.playerId)?.key === msg.key) throw new Error('This character is already playing in another window');
        }
        const name = msg.name.replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 24);
        const p = host.joinPlayer(msg.key, name, msg.appearance);
        c.playerId = p.id;
        c.info.playerId = p.id;
        c.info.name = p.name;
        c.lastMeRev = -1;
        c.sendJson({ type: 'you', playerId: p.id });
        this.broadcast({ type: 'presence', clients: this.list() });
        break;
      }
      case 'leave':
        if (c.playerId) host.leavePlayer(c.playerId);
        c.playerId = null;
        c.info.playerId = null;
        break;
      case 'input':
        if (!c.playerId || ++c.budget.inputs > 90) return;
        host.input(c.playerId, msg);
        break;
      case 'act': {
        if (!c.playerId) throw new Error('Join the world first');
        if (++c.budget.acts > 40) return;
        const r = host.act(c.playerId, msg.action);
        if (!r.ok && r.error !== 'cooldown') c.sendJson({ type: 'result', action: msg.action.type, ok: false, error: r.error });
        break;
      }
      case 'view':
        c.z = msg.z;
        c.wanted = new Set(msg.chunks);
        for (const s of [...c.sent]) if (!c.wanted.has(s)) c.sent.delete(s);
        break;
      case 'requestWorld':
        host.sendWorldTo(c);
        break;
      case 'setSpeed':
        admin();
        host.setSpeed(msg.speed);
        break;
      case 'setPaused':
        admin();
        host.setPaused(msg.paused, c.info.name);
        break;
      case 'ping':
        c.sendJson({ type: 'pong', t: msg.t });
        break;
    }
  }

  closeAll(): void {
    for (const c of this.clientsById.values()) c.ws.close(1001, 'Host shutting down');
    this.wss.close();
  }
}
