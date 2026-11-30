// HTTP: REST API for world management + static hosting of the built client.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { z } from 'zod';
import { WORLD_SHAPES, WORLD_SIZES } from '../shared/world.ts';
import { APP_VERSION, type Paths } from './config.ts';
import { makeWorldId, type WorldHost } from './host.ts';
import { isLoopback, type NetHub } from './net.ts';
import type { SaveFile } from './store.ts';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, 'Upload too large');
    parts.push(chunk as Buffer);
  }
  return Buffer.concat(parts);
}

async function readJson<T>(req: IncomingMessage, schema: z.ZodType<T>, limit = 1 << 20): Promise<T> {
  const body = await readBody(req, limit);
  let json: unknown;
  try {
    json = body.length ? JSON.parse(body.toString('utf8')) : {};
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
  const r = schema.safeParse(json);
  if (!r.success) throw new HttpError(400, r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return r.data;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

const CreateWorldSchema = z.object({
  name: z.string().min(1).max(60),
  seed: z.string().max(64).optional(),
  size: z.enum(Object.keys(WORLD_SIZES) as [string, ...string[]]).default('medium'),
  shape: z.enum(WORLD_SHAPES).default('continents'),
  waterRatio: z.number().min(0.2).max(0.85).default(0.55),
  temperatureOffset: z.number().min(-0.3).max(0.3).default(0),
  rainfallOffset: z.number().min(-0.3).max(0.3).default(0),
  riverDensity: z.number().min(0).max(4).default(1),
  daysPerSeason: z.number().int().min(1).max(90).default(10),
});

const HeightmapSchema = CreateWorldSchema.extend({
  width: z.number().int().refine((n) => [128, 256, 512, 1024, 2048].includes(n)),
  height: z.number().int().refine((n) => [128, 256, 512, 1024, 2048].includes(n)),
  /** base64 grayscale bytes, width*height */
  data: z.string(),
});

export function createHandler(host: WorldHost, net: NetHub, paths: Paths, shutdown: (reason: string) => void) {
  const indexFile = join(paths.clientDist, 'index.html');

  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const parts = url.pathname.split('/').filter(Boolean).slice(1); // drop "api"
    const method = req.method ?? 'GET';
    const loopback = isLoopback(req.socket.remoteAddress);
    const adminOnly = () => {
      if (!loopback) throw new HttpError(403, 'Administrative actions are only allowed from the host computer');
    };
    const route = `${method} /${parts.map((p, i) => (i === 1 && /^(w_|\d)/.test(p) ? ':id' : p)).join('/')}`;
    const id = parts[1] ?? '';

    switch (route) {
      case 'GET /status': {
        const mem = process.memoryUsage();
        let dbBytes = 0;
        try {
          dbBytes = statSync(paths.dbFile).size + (existsSync(paths.dbFile + '-wal') ? statSync(paths.dbFile + '-wal').size : 0);
        } catch { /* ignore */ }
        return sendJson(res, 200, {
          ok: true, app: 'ai-world-simulator', version: APP_VERSION, pid: process.pid,
          uptimeSec: Math.round((Date.now() - host.startedAt) / 1000), busy: host.busy,
          world: host.hasWorld() ? { id: host.meta.id, name: host.meta.name, width: host.meta.width, height: host.meta.height, tick: host.meta.tick } : null,
          sim: host.hasWorld() ? host.status() : null, clients: net.list(),
          memory: { rssMb: Math.round(mem.rss / 1048576), heapMb: Math.round(mem.heapUsed / 1048576) },
          dbMb: Math.round((dbBytes / 1048576) * 10) / 10, lastSaveAt: host.lastSaveAt, lastSaveMs: Math.round(host.lastSaveMs),
          dataDir: loopback ? paths.dataDir : undefined, platform: process.platform, node: process.version,
        });
      }
      case 'GET /perf':
        return sendJson(res, 200, { samples: host.perf.slice(-Number(url.searchParams.get('n') ?? 300)) });
      case 'GET /worlds':
        return sendJson(res, 200, { activeId: host.hasWorld() ? host.meta.id : null, worlds: host.store.listWorlds() });
      case 'POST /worlds': {
        adminOnly();
        const b = await readJson(req, CreateWorldSchema);
        const [width, height] = WORLD_SIZES[b.size]!;
        const meta = await host.createWorld({
          name: b.name, daysPerSeason: b.daysPerSeason,
          params: { seed: b.seed || undefined, width, height, shape: b.shape, waterRatio: b.waterRatio, temperatureOffset: b.temperatureOffset, rainfallOffset: b.rainfallOffset, riverDensity: b.riverDensity },
        });
        return sendJson(res, 201, { world: meta });
      }
      case 'POST /worlds/import-heightmap': {
        adminOnly();
        const b = await readJson(req, HeightmapSchema, 16 << 20);
        const bytes = new Uint8Array(Buffer.from(b.data, 'base64'));
        if (bytes.length !== b.width * b.height) throw new HttpError(400, 'Heightmap data does not match its size');
        const meta = await host.createWorld({
          name: b.name, daysPerSeason: b.daysPerSeason, heightmap: bytes,
          params: { seed: b.seed || undefined, width: b.width, height: b.height, shape: b.shape, waterRatio: b.waterRatio, temperatureOffset: b.temperatureOffset, rainfallOffset: b.rainfallOffset, riverDensity: b.riverDensity },
        });
        return sendJson(res, 201, { world: meta });
      }
      case 'POST /worlds/import': {
        adminOnly();
        let body = await readBody(req, 256 << 20);
        if (body[0] === 0x1f && body[1] === 0x8b) body = gunzipSync(body);
        let save: SaveFile;
        try {
          save = JSON.parse(body.toString('utf8'));
        } catch {
          throw new HttpError(400, 'File is not a valid world save');
        }
        const meta = host.store.importWorld(save, makeWorldId());
        return sendJson(res, 201, { world: meta });
      }
      case 'POST /worlds/:id/load':
        adminOnly();
        if (host.busy) throw new HttpError(409, host.busy);
        if (!host.store.hasWorld(id)) throw new HttpError(404, 'World not found');
        await host.activate(id);
        return sendJson(res, 200, { ok: true });
      case 'POST /worlds/:id/duplicate': {
        adminOnly();
        const b = await readJson(req, z.object({ name: z.string().min(1).max(60) }));
        if (host.hasWorld() && host.meta.id === id) host.save('snapshot');
        return sendJson(res, 201, { world: host.store.duplicateWorld(id, makeWorldId(), b.name) });
      }
      case 'POST /worlds/:id/rename': {
        adminOnly();
        const b = await readJson(req, z.object({ name: z.string().min(1).max(60) }));
        host.store.renameWorld(id, b.name);
        if (host.hasWorld() && host.meta.id === id) {
          host.meta.name = b.name;
          net.broadcast({ type: 'world', meta: host.meta, content: host.reg.toDTO() });
        }
        return sendJson(res, 200, { ok: true });
      }
      case 'DELETE /worlds/:id':
        adminOnly();
        if (host.hasWorld() && host.meta.id === id) throw new HttpError(409, 'Load another world before deleting this one');
        host.store.deleteWorld(id);
        return sendJson(res, 200, { ok: true });
      case 'GET /worlds/:id/thumbnail': {
        const png = host.store.getThumbnail(id);
        if (!png) throw new HttpError(404, 'No thumbnail');
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-cache' });
        return void res.end(png);
      }
      case 'GET /worlds/:id/export': {
        if (host.hasWorld() && host.meta.id === id) host.save('snapshot');
        const save = host.store.exportWorld(id);
        const file = `${save.meta.name.replace(/[^\w.-]+/g, '_')}-y${save.meta.tick}.aiworld`;
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${file}"` });
        return void res.end(gzipSync(JSON.stringify(save)));
      }
      case 'GET /worlds/:id/snapshots':
        return sendJson(res, 200, { snapshots: host.store.listSnapshots(id) });
      case 'POST /snapshots': {
        adminOnly();
        const b = await readJson(req, z.object({ label: z.string().min(1).max(80) }));
        return sendJson(res, 201, { snapshot: host.checkpoint(b.label, false) });
      }
      case 'POST /snapshots/:id/restore':
        adminOnly();
        await host.restoreSnapshot(Number(id));
        return sendJson(res, 200, { ok: true });
      case 'POST /snapshots/:id/branch': {
        adminOnly();
        const b = await readJson(req, z.object({ name: z.string().min(1).max(60), activate: z.boolean().default(true) }));
        const meta = host.store.branchFromSnapshot(Number(id), makeWorldId(), b.name);
        host.store.addEvent(meta.id, meta.tick, 'host.branched', 'important', `An alternate timeline "${b.name}" split from this point in history.`);
        if (b.activate) await host.activate(meta.id);
        return sendJson(res, 201, { world: meta });
      }
      case 'DELETE /snapshots/:id':
        adminOnly();
        host.store.deleteSnapshot(Number(id));
        return sendJson(res, 200, { ok: true });
      case 'POST /save':
        adminOnly();
        return sendJson(res, 200, { chunks: host.save('manual') });
      case 'GET /events': {
        if (!host.hasWorld()) return sendJson(res, 200, { events: [] });
        const sev = url.searchParams.get('severity');
        return sendJson(res, 200, {
          events: host.store.listEvents(url.searchParams.get('world') ?? host.meta.id, {
            limit: Number(url.searchParams.get('limit') ?? 100),
            beforeId: Number(url.searchParams.get('before') ?? 0) || undefined,
            q: url.searchParams.get('q') ?? undefined,
            type: url.searchParams.get('type') ?? undefined,
            severity: sev === 'important' || sev === 'critical' ? sev : undefined,
          }),
        });
      }
      case 'GET /stats/biomes': {
        if (!host.hasWorld()) return sendJson(res, 200, { biomes: [] });
        const counts = new Uint32Array(host.reg.biomes.length);
        const resCounts = new Uint32Array(host.reg.resources.length + 1);
        const g = host.grid;
        for (let i = 0; i < g.size; i++) {
          counts[g.layers.biome[i]!]!++;
          resCounts[g.layers.resource[i]!]!++;
        }
        return sendJson(res, 200, {
          total: g.size,
          biomes: host.reg.biomes.map((b, k) => ({ id: b.id, name: b.name, color: b.color, kind: b.kind, tiles: counts[k] })),
          resources: host.reg.resources.map((r, k) => ({ id: r.id, name: r.name, color: r.color, tiles: resCounts[k + 1] })),
        });
      }
      case 'GET /stats/fauna': {
        if (!host.hasWorld()) return sendJson(res, 200, { species: [] });
        const pops = host.animals.populations();
        return sendJson(res, 200, {
          total: host.animals.count,
          species: host.reg.species.map((s) => ({ id: s.id, name: s.name, diet: s.diet, count: pops[s.id] ?? 0 })),
        });
      }
      case 'POST /admin/shutdown':
        adminOnly();
        sendJson(res, 200, { ok: true });
        setTimeout(() => shutdown('requested from the interface'), 50);
        return;
      default:
        throw new HttpError(404, `No such endpoint: ${method} ${url.pathname}`);
    }
  }

  function serveStatic(res: ServerResponse, pathname: string): void {
    if (!existsSync(indexFile)) {
      res.writeHead(503, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<h1>AI World Simulator</h1><p>The interface has not been built yet. Run the launcher (Start AI World.bat) or <code>npm run build</code>.</p>');
      return;
    }
    const rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
    let file = join(paths.clientDist, rel);
    if (!file.startsWith(paths.clientDist + sep) || !existsSync(file) || statSync(file).isDirectory()) file = indexFile;
    const ext = extname(file);
    res.writeHead(200, {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    res.end(readFileSync(file));
  }

  return async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else serveStatic(res, url.pathname);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) sendJson(res, status, { error: e instanceof Error ? e.message : String(e) });
      else res.end();
    }
  };
}
