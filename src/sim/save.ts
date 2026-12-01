// Save / load of a whole game (world voxels + simulation state). Used by the browser (IndexedDB)
// and the host (files). The format is versioned; content ids are stored by name for safe remapping.
import { World } from './world.ts';
import { Game, type GameConfig, type Player } from './game.ts';
import { Realm } from './realm.ts';
import { Progression } from './progression.ts';
import { speciesById } from './species.ts';
import type { Creature } from './creatures.ts';
import { BLOCKS, DECOR } from './content.ts';

export const SAVE_VERSION = 1;

export function serializeGame(g: Game): { world: Uint8Array; state: string } {
  const r = g.realm;
  const state = {
    v: SAVE_VERSION, t: g.t, nextId: g.nextId, cfg: g.cfg, weather: g.weather, blocks: BLOCKS.map((b) => b.name), decor: DECOR.map((d) => d.name),
    players: [...g.players.values()].map((p) => ({ ...p, prog: { ...p.prog }, online: false })),
    creatures: g.creatures.filter((c) => c.hp > 0).map((c) => ({ ...c, sp: c.sp.id })),
    drops: g.drops, growth: [...g.growth.entries()], containers: [...g.containers.entries()], events: g.events.slice(-100),
    realm: r ? { ...r, rng: undefined, history: { entries: r.history.entries, next: r.history.next } } : null,
  };
  return { world: g.world.serialize(), state: JSON.stringify(state) };
}

export function deserializeGame(worldBuf: Uint8Array, stateJson: string): Game {
  const s = JSON.parse(stateJson);
  const world = World.deserialize(worldBuf);
  // remap ids if the content registry changed since the save
  const bmap = (s.blocks as string[]).map((n) => BLOCKS.findIndex((b) => b.name === n));
  if (bmap.some((v, i) => v !== i)) for (let i = 0; i < world.blocks.length; i++) world.blocks[i] = Math.max(0, bmap[world.blocks[i]] ?? 0);
  const dmap = (s.decor as string[]).map((n) => DECOR.findIndex((d) => d.name === n));
  if (dmap.some((v, i) => v !== i)) for (const [k, v] of world.decor) { const id = dmap[v & 0xffff]; if (id > 0) world.decor.set(k, id | (v & 0xffff0000)); else world.decor.delete(k); }
  world.recalcAllTops();
  const g = new Game(world, s.cfg as GameConfig);
  g.t = s.t; g.nextId = s.nextId; g.weather = s.weather; g.drops = s.drops; g.growth = new Map(s.growth); g.containers = new Map(s.containers ?? []); g.events = s.events ?? [];
  for (const p of s.players as Player[]) { p.prog = Progression.from(p.prog); p.online = false; p.input = { dx: 0, dy: 0, run: false, jump: false }; g.players.set(p.id, p); }
  g.creatures = (s.creatures as (Omit<Creature, 'sp'> & { sp: string })[]).filter((c) => speciesById.has(c.sp)).map((c) => ({ ...c, sp: speciesById.get(c.sp)! }));
  if (s.realm) {
    const r = new Realm(world.meta.seed);
    const { history, ...rest } = s.realm;
    Object.assign(r, rest);
    r.history.entries = history.entries; r.history.next = history.next;
    g.realm = r;
  }
  return g;
}
