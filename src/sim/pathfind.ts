// Bounded A* over terrain columns: steps up at most one block, drops up to three, avoids liquids and solid decor.
import type { World } from './world.ts';
import { DECOR } from './content.ts';

export function findPath(w: World, sx: number, sy: number, tx: number, ty: number, maxNodes = 600): [number, number][] | null {
  sx = Math.floor(sx); sy = Math.floor(sy); tx = Math.floor(tx); ty = Math.floor(ty);
  if (!w.inside(tx, ty)) return null;
  const key = (x: number, y: number) => y * w.W + x;
  const standZ = (x: number, y: number) => w.groundAt(x, y) + 1;
  const passable = (x: number, y: number) => {
    if (!w.inside(x, y)) return false;
    const z = standZ(x, y);
    if (w.liquid(x, y, z) || w.liquid(x, y, z - 1)) return false;
    const d = w.decorAt(x, y, z);
    return !(d && DECOR[d].solid);
  };
  const open: [number, number, number][] = [[sx, sy, 0]]; // x, y, f
  const g = new Map<number, number>([[key(sx, sy), 0]]);
  const from = new Map<number, number>();
  let n = 0;
  while (open.length && n++ < maxNodes) {
    let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][2] < open[bi][2]) bi = i;
    const [x, y] = open.splice(bi, 1)[0];
    if (x === tx && y === ty) {
      const out: [number, number][] = []; let k = key(x, y);
      while (k !== key(sx, sy)) { out.push([k % w.W + 0.5, Math.floor(k / w.W) + 0.5]); k = from.get(k)!; }
      return out.reverse();
    }
    const z0 = standZ(x, y), gc = g.get(key(x, y))!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!passable(nx, ny)) continue;
      const dz = standZ(nx, ny) - z0;
      if (dz > 1 || dz < -3) continue;
      const k = key(nx, ny), cost = gc + 1 + (dz > 0 ? 0.5 : 0);
      if (cost >= (g.get(k) ?? 1e9)) continue;
      g.set(k, cost); from.set(k, key(x, y));
      open.push([nx, ny, cost + Math.abs(nx - tx) + Math.abs(ny - ty)]);
    }
  }
  return null;
}
