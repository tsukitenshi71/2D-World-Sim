// Network protocol between the authoritative host and browser clients.
// JSON text frames for control/state, binary frames for tile chunks.
import { z } from 'zod';
import type { RealmView } from './sim/realm.ts';
import { SPEEDS, type CalendarSettings } from './sim/clock.ts';
import type { RegistryDTO } from './content/registry.ts';
import type { WorldGenParams } from './game/world.ts';
import type { PlayerPrivate, PlayerView } from './game/game.ts';

export const PROTOCOL_VERSION = 2;

export interface WorldMeta {
  id: string;
  name: string;
  kind: 'layered';
  width: number;
  height: number;
  levels: number;
  params: WorldGenParams;
  calendar: CalendarSettings;
  tick: number;
  spawn: { x: number; y: number; z: number };
  createdAt: string;
  updatedAt: string;
  parentWorldId: string | null;
  parentSnapshotId: number | null;
  origin: 'generated' | 'imported-save' | 'duplicate' | 'branch';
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
  tps: number;
  tickMs: number;
  lagging: boolean;
  population: number;
  civilizations: number;
  fauna: number;
  players: number;
}

export interface ClientInfo {
  id: string;
  name: string;
  view: string;
  role: 'admin' | 'player' | 'spectator';
  playerId: string | null;
}

export type ServerMessage =
  | { type: 'hello'; clientId: string; protocol: number; appVersion: string; role: ClientInfo['role'] }
  | { type: 'world'; meta: WorldMeta; content: RegistryDTO }
  | { type: 'you'; playerId: string }
  | { type: 'me'; me: PlayerPrivate }
  | { type: 'players'; t: number; list: PlayerView[] }
  | { type: 'damage'; list: [number, number][] }
  /** Creatures in the client's view: flat [id, species, x*16, y*16, flags, hp] groups (see CreatureSystem.encode). */
  | { type: 'creatures'; z: number; t: number; list: number[] }
  | { type: 'realm'; realm: RealmView }
  | { type: 'sim'; sim: SimStatus }
  | { type: 'events'; events: WorldEvent[] }
  | { type: 'event'; event: WorldEvent }
  | { type: 'presence'; clients: ClientInfo[] }
  | { type: 'result'; action: string; ok: boolean; error?: string }
  | { type: 'notice'; level: 'info' | 'warn' | 'error'; message: string }
  | { type: 'worldLoading'; message: string }
  | { type: 'pong'; t: number };

// ---------------------------------------------------------- client messages
const coord = z.number().int().min(0).max(8192);
const ActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('use'), x: coord, y: coord, alt: z.boolean().optional() }),
  z.object({ type: z.literal('interact'), x: coord, y: coord }),
  z.object({ type: z.literal('select'), slot: z.number().int().min(0).max(9) }),
  z.object({ type: z.literal('swap'), a: z.number().int().min(0).max(63), b: z.number().int().min(0).max(63) }),
  z.object({ type: z.literal('craft'), recipe: z.string().min(1).max(48), times: z.number().int().min(1).max(50).optional() }),
  z.object({ type: z.literal('eat') }),
  z.object({ type: z.literal('mode'), mode: z.enum(['adventure', 'observer']) }),
  z.object({ type: z.literal('respawn') }),
  z.object({ type: z.literal('unlock'), skill: z.string().min(1).max(48) }),
  z.object({ type: z.literal('equip'), slot: z.number().int().min(0).max(63) }),
  z.object({ type: z.literal('unequip') }),
  z.object({ type: z.literal('deposit'), food: z.boolean().optional() }),
  z.object({ type: z.literal('project'), kind: z.enum(['hut', 'farm', 'workshop', 'barracks', 'walls', 'tower', 'train', 'research']) }),
]);

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const AppearanceSchema = z.object({
  skin: color, hair: color, hairStyle: z.number().int().min(0).max(7), shirt: color, pants: color, shoes: color, body: z.number().int().min(0).max(1),
});

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), name: z.string().max(32).optional(), view: z.enum(['game', 'widget', 'dashboard']).optional() }),
  z.object({ type: z.literal('join'), key: z.string().min(8).max(64), name: z.string().max(24), appearance: AppearanceSchema.partial().optional() }),
  z.object({ type: z.literal('leave') }),
  z.object({
    type: z.literal('input'), mx: z.number().min(-1).max(1), my: z.number().min(-1).max(1), run: z.boolean(), seq: z.number().int().min(0),
  }),
  z.object({ type: z.literal('act'), action: ActionSchema }),
  z.object({ type: z.literal('view'), z: z.number().int().min(0).max(8), chunks: z.array(z.number().int().min(0)).max(600) }),
  z.object({ type: z.literal('requestWorld') }),
  z.object({ type: z.literal('setSpeed'), speed: z.number().refine((s) => (SPEEDS as readonly number[]).includes(s), 'unsupported speed') }),
  z.object({ type: z.literal('setPaused'), paused: z.boolean() }),
  z.object({ type: z.literal('ping'), t: z.number() }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// ------------------------------------------------------------ binary frames
export const BIN_CHUNKS = 2;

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

/** Header of BIN_CHUNKS: listed chunk ids, each CHUNK_BYTES long, deflate-raw compressed. */
export interface ChunksFrameHeader {
  worldId: string;
  chunks: number[];
  compressed: 'deflate-raw';
}
