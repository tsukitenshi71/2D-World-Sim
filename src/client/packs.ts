// Content packs made in the Content Studio (or imported as JSON). Applied at boot, before a world loads.
import { registerPack, type ItemDef, type RecipeDef, type DecorDef } from '../sim/content.ts';
import { registerSpecies, type Species } from '../sim/species.ts';
import { TECHS, techById, type Tech } from '../sim/tech.ts';
import { CIV_DEFS } from '../sim/realm.ts';
import type { Atlas } from './render/assets.ts';

export interface SpriteSheet { dataUrl: string; fw: number; fh: number; ax: number; ay: number; names: string[] }
export interface Pack {
  name: string; enabled: boolean; author?: string; version?: number;
  items?: ItemDef[]; recipes?: RecipeDef[]; decor?: Omit<DecorDef, 'id'>[]; species?: Species[]; techs?: Tech[];
  civs?: { index: number; name?: string; color?: string; personality?: Partial<(typeof CIV_DEFS)[number]['personality']> }[];
  sprites?: Record<string, SpriteSheet>;
}
export function loadPacks(): Pack[] { try { return JSON.parse(localStorage.getItem('ss-packs') ?? '[]'); } catch { return []; } }
export function savePacks(p: Pack[]) { localStorage.setItem('ss-packs', JSON.stringify(p)); }

export async function applyPacks(atlas?: Atlas) {
  for (const pk of loadPacks()) {
    if (!pk.enabled) continue;
    registerPack({ items: pk.items, recipes: pk.recipes, decor: pk.decor });
    for (const s of pk.species ?? []) registerSpecies(s);
    for (const t of pk.techs ?? []) { const i = TECHS.findIndex((x) => x.id === t.id); if (i >= 0) TECHS[i] = t; else TECHS.push(t); techById.set(t.id, t); }
    for (const c of pk.civs ?? []) { const d = CIV_DEFS[c.index]; if (d) { if (c.name) d.name = c.name; if (c.color) d.color = c.color; Object.assign(d.personality, c.personality ?? {}); } }
    if (atlas) for (const sh of Object.values(pk.sprites ?? {})) await addSheet(atlas, sh);
  }
}

/** Imported PNG sprite sheet: frames laid out left-to-right, top-to-bottom, named in order. */
export async function addSheet(atlas: Atlas, sh: SpriteSheet) {
  const img = new Image(); img.src = sh.dataUrl; await img.decode();
  const cols = Math.max(1, Math.floor(img.width / sh.fw));
  sh.names.forEach((n, i) => atlas.frames.set(n, { img, x: (i % cols) * sh.fw, y: Math.floor(i / cols) * sh.fh, w: sh.fw, h: sh.fh, ax: sh.ax, ay: sh.ay }));
}
