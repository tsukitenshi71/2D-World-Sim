// Network protocol between the authoritative host and browser clients.
// JSON text frames for control/state, binary frames for tile data.
import { z } from 'zod';
import { EDIT_TOOLS } from './edits.ts';
import { SPEEDS, type CalendarSettings } from './sim/clock.ts';
import type { RegistryDTO } from './content/registry.ts';
import type { WorldGenParams } from './world.ts';

export const PROTOCOL_VERSION = 1;

// ---------------------------------------------------------------- shared DTOs
export interface WorldMeta {
  id: string;
  name: string;
  width: number;
  height: number;
  params: WorldGenParams;
  calendar: CalendarSettings;
  tick: number;
  createdAt: string;
  updatedAt: string;
  parentWorldId: string | null;
  parentSnapshotId: number | null;
  origin: 'generated' | 'imported-heightmap' | 'imported-save' | 'duplicate' | 'branch';
}

export type EventSeverity = 'info' | 'important' | 'critical';

export interface WorldEvent {
  id: number;
  worldId: string;
  tick: number;
  type: string;
  severity: EventSeverity;
  message: string;
  data?: Record<string, unknown>;
  createdAt: string;
}

export interface SimStatus {
  tick: number;
  speed: number;
  paused: boolean;
  /** Achieved ticks per real second over the last window. */
  tps: number;
  /** Average milliseconds spent per tick. */
  tickMs: number;
  /** True when the host could not keep up with the requested speed. */
  lagging: boolean;
  population: number;
  civilizations: number;
  /** wild animals alive */
  fauna: number;
}

export interface ClientInfo {
  id: string;
  name: string;
  view: string;
  role: 'god' | 'spectator';
}

export interface TileInfo {
  x: number;
  y: number;
  biome: string;
  height: number;
  elevationMeters: number;
  temperatureC: number;
  rainfall: number;
  fertility: number;
  vegetation: number;
  resource: string | null;
  coast: boolean;
  edited: boolean;
  animal?: import('./sim/animals.ts').AnimalInfo | null;
}

export type ServerMessage =
  | { type: 'hello'; clientId: string; protocol: number; appVersion: string; role: ClientInfo['role'] }
  | { type: 'world'; meta: WorldMeta; content: RegistryDTO }
  | { type: 'sim'; sim: SimStatus }
  | { type: 'events'; events: WorldEvent[] }
  | { type: 'event'; event: WorldEvent }
  | { type: 'presence'; clients: ClientInfo[] }
  | { type: 'tileInfo'; info: TileInfo }
  | { type: 'undoState'; canUndo: boolean; canRedo: boolean }
  | { type: 'notice'; level: 'info' | 'warn' | 'error'; message: string }
  | { type: 'worldLoading'; message: string }
  | { type: 'pong'; t: number };

// ---------------------------------------------------------- client messages
const coord = z.number().int().min(0).max(8192);
export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), name: z.string().max(32).optional(), view: z.enum(['game', 'widget', 'dashboard']).optional() }),
  z.object({ type: z.literal('requestWorld') }),
  z.object({ type: z.literal('setSpeed'), speed: z.number().refine((s) => (SPEEDS as readonly number[]).includes(s), 'unsupported speed') }),
  z.object({ type: z.literal('setPaused'), paused: z.boolean() }),
  z.object({
    type: z.literal('edit'),
    strokeId: z.string().min(1).max(64),
    cmd: z.object({
      tool: z.enum(EDIT_TOOLS),
      x: coord,
      y: coord,
      radius: z.number().int().min(0).max(40),
      strength: z.number().min(0).max(1),
      biome: z.string().max(48).optional(),
    }),
  }),
  z.object({ type: z.literal('endStroke'), strokeId: z.string().min(1).max(64) }),
  z.object({ type: z.literal('undo') }),
  z.object({ type: z.literal('redo') }),
  z.object({ type: z.literal('inspect'), x: coord, y: coord, fx: z.number().min(0).max(8192).optional(), fy: z.number().min(0).max(8192).optional() }),
  z.object({ type: z.literal('spawn'), species: z.string().min(1).max(48), x: coord, y: coord, count: z.number().int().min(1).max(30) }),
  z.object({ type: z.literal('ping'), t: z.number() }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// ------------------------------------------------------------ binary frames
export const BIN_WORLD = 1;
export const BIN_CHUNKS = 2;
export const BIN_ENTITIES = 3;

/** Header of BIN_ENTITIES: deflated 12-byte records (see AnimalSystem.netSnapshot). */
export interface EntitiesFrameHeader {
  worldId: string;
  count: number;
  tick: number;
  compressed: 'deflate-raw';
}

/** [u8 kind][u32 header length][header JSON][payload] */
export function encodeBinary(kind: number, header: unknown, payload: Uint8Array): Uint8Array {
  const h = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(5 + h.length + payload.length);
  const dv = new DataView(out.buffer);
  dv.setUint8(0, kind);
  dv.setUint32(1, h.length, true);
  out.set(h, 5);
  out.set(payload, 5 + h.length);
  return out;
}

export function decodeBinary(buf: ArrayBuffer | Uint8Array): { kind: number; header: any; payload: Uint8Array } {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const kind = dv.getUint8(0);
  const len = dv.getUint32(1, true);
  const header = JSON.parse(new TextDecoder().decode(u8.subarray(5, 5 + len)));
  return { kind, header, payload: u8.subarray(5 + len) };
}

/** Header of BIN_WORLD: full client layers, deflate-raw compressed, layer-major. */
export interface WorldFrameHeader {
  worldId: string;
  width: number;
  height: number;
  layers: string[];
  compressed: 'deflate-raw';
}

/** Header of BIN_CHUNKS: listed chunks, each packed with `layers`, deflate-raw compressed. */
export interface ChunksFrameHeader {
  worldId: string;
  chunks: number[];
  layers: string[];
  compressed: 'deflate-raw';
}
