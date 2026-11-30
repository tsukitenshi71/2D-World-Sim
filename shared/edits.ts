// God-mode terrain editing. Server-authoritative: clients send EditCommands,
// the host applies them here and records undo information.
import type { ContentRegistry } from './content/registry.ts';
import { FLAG_EDITED, MAX_HEIGHT, SEA_LEVEL, WorldGrid, effectiveTemperature, landHeight01 } from './world.ts';

export const EDIT_TOOLS = ['raise', 'lower', 'smooth', 'flatten', 'paint', 'vegetation', 'clear_vegetation'] as const;
export type EditTool = (typeof EDIT_TOOLS)[number];

export interface EditCommand {
  tool: EditTool;
  x: number;
  y: number;
  radius: number;
  /** 0..1 brush strength */
  strength: number;
  /** Biome id for the paint tool. */
  biome?: string;
}

/** Layers an edit may touch (and therefore what undo must restore). */
const EDIT_LAYERS = ['height', 'biome', 'vegetation', 'flags'] as const;
type EditLayer = (typeof EDIT_LAYERS)[number];

/** Accumulates the original values of every tile touched during one stroke. */
export class UndoRecord {
  readonly before = new Map<number, number[]>();
  after?: Map<number, number[]>;
  readonly label: string;
  constructor(label: string) {
    this.label = label;
  }

  capture(grid: WorldGrid, i: number): void {
    if (this.before.has(i)) return;
    this.before.set(i, EDIT_LAYERS.map((l) => grid.layers[l][i]!));
  }

  get size(): number {
    return this.before.size;
  }
}

export interface ApplyResult {
  changed: number[];
}

/** Re-derive a tile's biome after its height changed. */
export function reclassifyTile(grid: WorldGrid, reg: ContentRegistry, i: number): void {
  const { height, biome, temperature, rainfall, vegetation } = grid.layers;
  const h = height[i]!;
  const cur = biome[i]!;
  const curDef = reg.biomes[cur]!;
  const g = reg.gen;
  if (h < SEA_LEVEL) {
    if (cur === g.lake && h > SEA_LEVEL * 0.6) return;
    biome[i] = h < SEA_LEVEL * 0.6 ? g.deepWater : g.shallowWater;
    vegetation[i] = 0;
    return;
  }
  // River/lake tiles keep their identity when raised slightly; land specials stay.
  if (cur === g.river || cur === g.lake) return;
  if (curDef.kind === 'land' && curDef.placement === 'special' && cur !== g.beach) return;
  const next = reg.classifyLand(landHeight01(h), effectiveTemperature(temperature[i]!, h), rainfall[i]! / 255);
  if (next !== cur) {
    biome[i] = next;
    const nd = reg.biomes[next]!;
    if (curDef.kind === 'water') vegetation[i] = Math.round(nd.maxVegetation * 255 * 0.3);
    else vegetation[i] = Math.min(vegetation[i]!, Math.round(nd.maxVegetation * 255));
  }
}

export function applyEdit(grid: WorldGrid, reg: ContentRegistry, cmd: EditCommand, undo: UndoRecord): ApplyResult {
  const r = Math.max(0, Math.min(40, Math.round(cmd.radius)));
  const s = Math.max(0.05, Math.min(1, cmd.strength));
  const { height, biome, vegetation, flags } = grid.layers;
  const changed: number[] = [];
  const paintIdx = cmd.tool === 'paint' && cmd.biome ? reg.biomeIdx(cmd.biome) : undefined;
  if (cmd.tool === 'paint' && paintIdx === undefined) throw new Error(`Unknown biome "${cmd.biome}"`);
  const centerH = grid.inBounds(cmd.x, cmd.y) ? height[grid.idx(cmd.x, cmd.y)]! : SEA_LEVEL;

  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const x = cmd.x + dx;
      const y = cmd.y + dy;
      if (!grid.inBounds(x, y)) continue;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > r + 0.5) continue;
      const fall = r === 0 ? 1 : Math.max(0, 1 - d / (r + 1));
      const i = y * grid.width + x;
      undo.capture(grid, i);
      const h0 = height[i]!;
      switch (cmd.tool) {
        case 'raise':
        case 'lower': {
          const delta = Math.max(1, Math.round(s * 6 * fall)) * (cmd.tool === 'raise' ? 1 : -1);
          height[i] = clampH(h0 + delta);
          // Crossing sea level needs a little push so coasts form cleanly.
          if (cmd.tool === 'raise' && h0 < SEA_LEVEL && height[i]! >= SEA_LEVEL - 2) height[i] = SEA_LEVEL;
          reclassifyTile(grid, reg, i);
          break;
        }
        case 'smooth': {
          let sum = 0;
          let n = 0;
          for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
            if (!grid.inBounds(x + ox, y + oy)) continue;
            sum += height[(y + oy) * grid.width + x + ox]!;
            n++;
          }
          height[i] = clampH(Math.round(h0 + (sum / n - h0) * s * fall));
          reclassifyTile(grid, reg, i);
          break;
        }
        case 'flatten': {
          height[i] = clampH(Math.round(h0 + (centerH - h0) * Math.min(1, s * 1.5) * fall));
          reclassifyTile(grid, reg, i);
          break;
        }
        case 'paint': {
          const def = reg.biomes[paintIdx!]!;
          biome[i] = paintIdx!;
          if (def.kind === 'water' && h0 >= SEA_LEVEL) {
            // Painting ocean carves terrain below sea level; rivers/lakes keep their height.
            if (paintIdx === reg.gen.shallowWater) height[i] = SEA_LEVEL - 8;
            else if (paintIdx === reg.gen.deepWater) height[i] = Math.round(SEA_LEVEL * 0.4);
          } else if (def.kind === 'land' && h0 < SEA_LEVEL) {
            height[i] = SEA_LEVEL + 2;
          } else if (paintIdx === reg.gen.deepWater) {
            height[i] = Math.min(h0, Math.round(SEA_LEVEL * 0.4));
          }
          vegetation[i] = Math.round(def.maxVegetation * 255 * (0.75 + 0.25 * fall));
          break;
        }
        case 'vegetation': {
          const max = Math.round(reg.biomes[biome[i]!]!.maxVegetation * 255);
          vegetation[i] = Math.min(Math.max(max, 40), vegetation[i]! + Math.round(60 * s * fall + 1));
          if (reg.isWater(biome[i]!)) vegetation[i] = 0;
          break;
        }
        case 'clear_vegetation':
          vegetation[i] = Math.max(0, vegetation[i]! - Math.round(80 * s * fall + 1));
          break;
      }
      flags[i]! |= FLAG_EDITED;
      changed.push(i);
    }
  }
  return { changed };
}

function clampH(h: number): number {
  return h < 0 ? 0 : h > MAX_HEIGHT ? MAX_HEIGHT : h;
}

/** Swap the grid back to the recorded state; returns touched tile indices. Calling again redoes. */
export function applyUndo(grid: WorldGrid, rec: UndoRecord, direction: 'undo' | 'redo'): number[] {
  if (direction === 'undo') {
    rec.after = new Map();
    for (const [i, vals] of rec.before) {
      rec.after.set(i, EDIT_LAYERS.map((l) => grid.layers[l][i]!));
      EDIT_LAYERS.forEach((l: EditLayer, k) => (grid.layers[l][i] = vals[k]!));
    }
  } else {
    if (!rec.after) return [];
    for (const [i, vals] of rec.after) EDIT_LAYERS.forEach((l: EditLayer, k) => (grid.layers[l][i] = vals[k]!));
  }
  return [...rec.before.keys()];
}
