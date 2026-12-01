// Player (and later NPC) bodies: inventory helpers and top-down movement physics.
// Physics is shared by the authoritative server and client-side prediction.
import type { ContentRegistry } from '../content/registry.ts';
import type { TileWorld } from './world.ts';

export const PHYS_HZ = 30;
export const PHYS_DT = 1 / PHYS_HZ;
export const BODY_HALF_W = 0.3;
export const BODY_HALF_H = 0.22;
export const WALK_SPEED = 4.2; // tiles per second
export const RUN_SPEED = 6.4;
export const SWIM_SPEED = 2.4;
export const INVENTORY_SIZE = 36;
export const HOTBAR_SIZE = 10;

export interface Appearance {
  skin: string;
  hair: string;
  hairStyle: number;
  shirt: string;
  pants: string;
  shoes: string;
  body: number; // 0 slim, 1 broad
}

export const DEFAULT_APPEARANCE: Appearance = {
  skin: '#e0ac69', hair: '#4a2c17', hairStyle: 0, shirt: '#3b7dd8', pants: '#3a3f58', shoes: '#4a3020', body: 0,
};

export interface Slot {
  item: number;
  count: number;
}

export interface MoveInput {
  /** desired direction, each -1..1 */
  mx: number;
  my: number;
  run: boolean;
  seq: number;
}

export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  facing: number; // 0 down, 1 left, 2 right, 3 up
  swimming: boolean;
  moving: boolean;
}

/** Solid at tile? Out-of-bounds counts as solid. */
export function solidAt(world: TileWorld, reg: ContentRegistry, x: number, y: number, z: number): boolean {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return true;
  return reg.solid[world.block[world.idx(x, y, z)]!] === 1;
}

function boxHits(world: TileWorld, reg: ContentRegistry, x: number, y: number, z: number): boolean {
  const x0 = Math.floor(x - BODY_HALF_W);
  const x1 = Math.floor(x + BODY_HALF_W - 1e-6);
  const y0 = Math.floor(y - BODY_HALF_H);
  const y1 = Math.floor(y + BODY_HALF_H - 1e-6);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (solidAt(world, reg, tx, ty, z)) return true;
  return false;
}

/** Advance a body by one fixed step. Returns stamina spent. Axis-separated so bodies slide along walls. */
export function moveBody(world: TileWorld, reg: ContentRegistry, b: Body, input: MoveInput, dt: number, canRun: boolean): number {
  let mx = Math.max(-1, Math.min(1, input.mx));
  let my = Math.max(-1, Math.min(1, input.my));
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  const tx = Math.floor(b.x);
  const ty = Math.floor(b.y);
  const i = world.inBounds(tx, ty, b.z) ? world.idx(tx, ty, b.z) : -1;
  b.swimming = i >= 0 && world.liquid[i]! > 128;
  const floorSpeed = i >= 0 ? (reg.floorSpeed[world.floor[i]!] ?? 1) : 1;
  const running = input.run && canRun && !b.swimming && len > 0.1;
  const speed = (b.swimming ? SWIM_SPEED : running ? RUN_SPEED : WALK_SPEED) * (b.swimming ? 1 : floorSpeed);
  // a little acceleration for a natural feel
  const k = Math.min(1, dt * 14);
  b.vx += (mx * speed - b.vx) * k;
  b.vy += (my * speed - b.vy) * k;
  const nx = b.x + b.vx * dt;
  if (!boxHits(world, reg, nx, b.y, b.z)) b.x = nx;
  else b.vx = 0;
  const ny = b.y + b.vy * dt;
  if (!boxHits(world, reg, b.x, ny, b.z)) b.y = ny;
  else b.vy = 0;
  b.moving = Math.hypot(b.vx, b.vy) > 0.3;
  if (len > 0.1) {
    if (Math.abs(mx) > Math.abs(my) + 0.1) b.facing = mx < 0 ? 1 : 2;
    else b.facing = my < 0 ? 3 : 0;
  }
  return running ? 9 * dt : b.swimming && len > 0.1 ? 3 * dt : 0;
}

/** Nearest free spot to (x,y) on level z (for spawning / arriving from stairs). */
export function findFreeSpot(world: TileWorld, reg: ContentRegistry, x: number, y: number, z: number): { x: number; y: number } {
  for (let r = 0; r < 12; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const px = Math.floor(x) + dx + 0.5;
      const py = Math.floor(y) + dy + 0.5;
      if (!world.inBounds(Math.floor(px), Math.floor(py), z)) continue;
      const blk = world.block[world.idx(Math.floor(px), Math.floor(py), z)]!;
      if (!boxHits(world, reg, px, py, z) && !reg.blocks[blk]?.stairs && world.liquid[world.idx(Math.floor(px), Math.floor(py), z)]! < 128) return { x: px, y: py };
    }
  }
  return { x, y };
}

// ------------------------------------------------------------- inventory
export function addItem(inv: (Slot | null)[], item: number, count: number, maxStack: number): number {
  let left = count;
  for (let k = 0; k < inv.length && left > 0; k++) {
    const s = inv[k];
    if (s && s.item === item && s.count < maxStack) {
      const n = Math.min(left, maxStack - s.count);
      s.count += n;
      left -= n;
    }
  }
  for (let k = 0; k < inv.length && left > 0; k++) {
    if (!inv[k]) {
      const n = Math.min(left, maxStack);
      inv[k] = { item, count: n };
      left -= n;
    }
  }
  return left; // items that did not fit
}

export function countItem(inv: (Slot | null)[], item: number): number {
  let n = 0;
  for (const s of inv) if (s && s.item === item) n += s.count;
  return n;
}

export function removeItem(inv: (Slot | null)[], item: number, count: number): boolean {
  if (countItem(inv, item) < count) return false;
  let left = count;
  for (let k = inv.length - 1; k >= 0 && left > 0; k--) {
    const s = inv[k];
    if (s && s.item === item) {
      const n = Math.min(left, s.count);
      s.count -= n;
      left -= n;
      if (s.count === 0) inv[k] = null;
    }
  }
  return true;
}

export function canFit(inv: (Slot | null)[], item: number, count: number, maxStack: number): boolean {
  let room = 0;
  for (const s of inv) {
    if (!s) room += maxStack;
    else if (s.item === item) room += maxStack - s.count;
    if (room >= count) return true;
  }
  return room >= count;
}
