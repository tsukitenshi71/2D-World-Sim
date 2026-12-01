import { ITEMS } from './content.ts';

export interface Stack { id: string; n: number; dur?: number; q?: number /* quality 0..3 */ }
export type Slots = (Stack | null)[];

export const INV_SIZE = 36, HOTBAR = 12;

export function makeInv(size = INV_SIZE): Slots { return Array.from({ length: size }, () => null); }

export function count(inv: Slots, id: string): number { let n = 0; for (const s of inv) if (s && s.id === id) n += s.n; return n; }

export function has(inv: Slots, needs: [string, number][]): boolean { return needs.every(([id, n]) => count(inv, id) >= n); }

/** Adds items; returns how many did not fit. */
export function add(inv: Slots, id: string, n: number, extra: Partial<Stack> = {}): number {
  const def = ITEMS.get(id); if (!def) return n;
  const max = def.stack;
  if (max > 1) for (const s of inv) {
    if (n <= 0) break;
    if (s && s.id === id && s.n < max && (s.q ?? 0) === (extra.q ?? 0)) { const k = Math.min(max - s.n, n); s.n += k; n -= k; }
  }
  for (let i = 0; i < inv.length && n > 0; i++) {
    if (!inv[i]) { const k = Math.min(max, n); inv[i] = { id, n: k, ...extra, ...(def.durability && extra.dur === undefined ? { dur: def.durability } : {}) }; n -= k; }
  }
  return n;
}

export function remove(inv: Slots, id: string, n: number): boolean {
  if (count(inv, id) < n) return false;
  for (let i = inv.length - 1; i >= 0 && n > 0; i--) {
    const s = inv[i];
    if (s && s.id === id) { const k = Math.min(s.n, n); s.n -= k; n -= k; if (s.n <= 0) inv[i] = null; }
  }
  return true;
}

export function fits(inv: Slots, id: string, n: number): boolean {
  const copy = inv.map((s) => (s ? { ...s } : null));
  return add(copy, id, n) === 0;
}
