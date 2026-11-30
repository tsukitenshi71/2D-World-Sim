// REST helpers for world management.
import type { WorldMeta, WorldEvent, SimStatus, ClientInfo } from '../../../shared/protocol.ts';

export interface WorldListItem extends WorldMeta {
  sim: { speed: number; paused: boolean };
  snapshotCount: number;
}
export interface SnapshotInfo {
  id: number;
  worldId: string;
  label: string;
  tick: number;
  auto: boolean;
  createdAt: string;
}
export interface HostStatus {
  ok: boolean;
  version: string;
  pid: number;
  uptimeSec: number;
  busy: string | null;
  world: { id: string; name: string; width: number; height: number; tick: number } | null;
  sim: SimStatus | null;
  clients: ClientInfo[];
  memory: { rssMb: number; heapMb: number };
  dbMb: number;
  lastSaveAt: string | null;
  lastSaveMs: number;
  dataDir?: string;
  platform: string;
  node: string;
}

async function call<T>(method: string, path: string, body?: unknown, raw?: BodyInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `${res.status} ${res.statusText}`);
  return json as T;
}

export const api = {
  status: () => call<HostStatus>('GET', '/status'),
  perf: (n = 300) => call<{ samples: { t: number; tickMs: number; tps: number; rssMb: number; heapMb: number; clients: number }[] }>('GET', `/perf?n=${n}`),
  worlds: () => call<{ activeId: string | null; worlds: WorldListItem[] }>('GET', '/worlds'),
  createWorld: (b: Record<string, unknown>) => call<{ world: WorldMeta }>('POST', '/worlds', b),
  importHeightmap: (b: Record<string, unknown>) => call<{ world: WorldMeta }>('POST', '/worlds/import-heightmap', b),
  importSave: (file: Blob) => call<{ world: WorldMeta }>('POST', '/worlds/import', undefined, file),
  loadWorld: (id: string) => call('POST', `/worlds/${id}/load`),
  duplicate: (id: string, name: string) => call<{ world: WorldMeta }>('POST', `/worlds/${id}/duplicate`, { name }),
  rename: (id: string, name: string) => call('POST', `/worlds/${id}/rename`, { name }),
  deleteWorld: (id: string) => call('DELETE', `/worlds/${id}`),
  snapshots: (id: string) => call<{ snapshots: SnapshotInfo[] }>('GET', `/worlds/${id}/snapshots`),
  checkpoint: (label: string) => call<{ snapshot: SnapshotInfo }>('POST', '/snapshots', { label }),
  restore: (id: number) => call('POST', `/snapshots/${id}/restore`),
  branch: (id: number, name: string) => call<{ world: WorldMeta }>('POST', `/snapshots/${id}/branch`, { name, activate: true }),
  deleteSnapshot: (id: number) => call('DELETE', `/snapshots/${id}`),
  save: () => call<{ chunks: number }>('POST', '/save'),
  events: (q: Record<string, string | number | undefined>) =>
    call<{ events: WorldEvent[] }>('GET', `/events?${new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]))}`),
  biomeStats: () => call<{ total: number; biomes: { id: string; name: string; color: string; kind: string; tiles: number }[]; resources: { id: string; name: string; color: string; tiles: number }[] }>('GET', '/stats/biomes'),
  shutdown: () => call('POST', '/admin/shutdown'),
  fauna: () => call<{ total: number; species: { id: string; name: string; diet: string; count: number }[] }>('GET', '/stats/fauna'),
};
