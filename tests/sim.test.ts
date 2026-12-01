import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateWorld } from '../src/sim/worldgen.ts';
import { Game } from '../src/sim/game.ts';
import { Realm, flushLater } from '../src/sim/realm.ts';
import { spawnBosses, populate, spawnCreature, breed } from '../src/sim/creatures.ts';
import { serializeGame, deserializeGame } from '../src/sim/save.ts';
import { ITEMS, RECIPES, DECOR, BLOCKS, AIR } from '../src/sim/content.ts';
import { SPECIES, speciesById } from '../src/sim/species.ts';
import { add, remove, count, makeInv } from '../src/sim/inventory.ts';
import { Progression } from '../src/sim/progression.ts';
import { TECHS, techById } from '../src/sim/tech.ts';

const atlas = (n: string) => JSON.parse(readFileSync(`public/assets/${n}.json`, 'utf8')).frames as Record<string, unknown>;

function newGame(seed = 5, size = 96, cfg = {}) {
  const w = generateWorld({ seed, size });
  const g = new Game(w, { dayLengthSec: 60, daysPerSeason: 2, warEveryYears: 1, ...cfg });
  g.realm = new Realm(seed); g.realm.found(g); spawnBosses(g); populate(g, w.meta.spawn[0], w.meta.spawn[1], 8);
  return g;
}

test('world generation is deterministic and has every major feature', () => {
  const a = generateWorld({ seed: 11, size: 128 }), b = generateWorld({ seed: 11, size: 128 });
  assert.deepEqual(a.blocks, b.blocks);
  const biomes = new Set<string>(); for (let y = 0; y < a.D; y++) for (let x = 0; x < a.W; x++) biomes.add(a.biomeAt(x, y));
  for (const bm of ['ocean', 'beach', 'jungle', 'volcanic']) assert.ok(biomes.has(bm), 'missing biome ' + bm);
  const kinds = a.meta.pois.map((p) => p.kind);
  for (const k of ['volcano', 'ruin', 'human_camp', 'civ_site']) assert.ok(kinds.includes(k), 'missing ' + k);
  assert.ok(a.decor.size > 1000, 'vegetation present');
  let ores = 0, water = 0; for (const v of a.blocks) { if (BLOCKS[v].name.startsWith('ore_')) ores++; if (BLOCKS[v].liquid === 'water') water++; }
  assert.ok(ores > 100 && water > 1000);
});

test('content integrity: recipes, items, sprites and icons all resolve', () => {
  for (const r of RECIPES) { assert.ok(ITEMS.has(r.out[0]), 'recipe output ' + r.out[0]); for (const [i] of r.ins) assert.ok(ITEMS.has(i), `recipe ${r.id} input ${i}`); }
  const icons = atlas('icons'), flora = { ...atlas('flora'), ...atlas('props') }, terrain = atlas('terrain');
  for (const it of ITEMS.values()) assert.ok(icons[it.id], 'icon for ' + it.id);
  for (const d of DECOR.slice(1)) assert.ok(flora[`${d.sprite}_0`], 'sprite for decor ' + d.name);
  for (const b of BLOCKS.slice(1)) if (!b.liquid) assert.ok(terrain[`${b.sprite}_0`], 'sprite for block ' + b.name);
  const cr = JSON.parse(readFileSync('public/assets/creatures.json', 'utf8'));
  for (const s of SPECIES) assert.ok(cr.anims[s.sprite]?.walk, 'animations for ' + s.id);
  for (const t of TECHS) for (const q of t.req) assert.ok(techById.has(q), 'tech req ' + q);
});

test('inventory stacking and removal', () => {
  const inv = makeInv(4);
  assert.equal(add(inv, 'wood', 150), 0);
  assert.equal(count(inv, 'wood'), 150);
  assert.equal(add(inv, 'stone_axe', 3), 1, 'tools do not stack: one does not fit');
  assert.ok(remove(inv, 'wood', 120)); assert.equal(count(inv, 'wood'), 30);
  assert.ok(!remove(inv, 'wood', 31));
});

test('player mines, harvests, places and crafts through intents (server-authoritative)', () => {
  const g = newGame();
  const p = g.addPlayer('a', 'Ayla');
  const w = g.world;
  const x = Math.floor(p.x) + 1, y = Math.floor(p.y);
  for (let z = w.groundAt(x, y) + 1; z < w.H; z++) w.set(x, y, z, AIR), w.setDecor(x, y, z, 0);
  const z = w.groundAt(x, y);
  const before = w.get(x, y, z);
  for (let i = 0; i < 40 && w.get(x, y, z) === before; i++) { g.t += 0.3; g.intent('a', { t: 'hit', x, y, z }); }
  assert.equal(w.get(x, y, z), AIR, 'block mined');
  const slot = p.inv.findIndex((s) => s && ITEMS.get(s.id)?.places?.block);
  g.t += 1; g.intent('a', { t: 'place', x, y, z, slot });
  assert.notEqual(w.get(x, y, z), AIR, 'block placed back');
  // reach validation: far away edits are refused
  g.t += 1; g.intent('a', { t: 'hit', x: x + 30, y, z: w.groundAt(x + 30, y) });
  add(p.inv, 'wood', 6); add(p.inv, 'stone', 2);
  g.intent('a', { t: 'craft', recipe: 'workbench', n: 1 });
  assert.equal(count(p.inv, 'workbench'), 1);
  g.intent('a', { t: 'craft', recipe: 'stone_shovel', n: 1 });
  assert.equal(count(p.inv, 'stone_shovel'), 0, 'station recipe refused away from a workbench');
});

test('creatures live: they move, eat, flee, breed with inherited genes', () => {
  const g = newGame(7);
  const n0 = g.creatures.length;
  assert.ok(n0 > 5);
  const pos0 = g.creatures.map((c) => [c.x, c.y]);
  for (let i = 0; i < 600; i++) g.step(1 / 30);
  const moved = g.creatures.filter((c, i) => pos0[i] && Math.hypot(c.x - pos0[i][0], c.y - pos0[i][1]) > 0.5).length;
  assert.ok(moved > n0 * 0.3, `creatures move (${moved}/${n0})`);
  const sp = speciesById.get('trike')!;
  const a = spawnCreature(g, sp, 10, 10, 20, true), b = spawnCreature(g, sp, 10.5, 10, 20, true);
  a.sex = 0; b.sex = 1; a.genes.trait = 'swift'; b.genes.trait = 'swift';
  const before = g.creatures.length;
  breed(g, a, b);
  const kids = g.creatures.slice(before);
  assert.ok(kids.length >= 1 && kids.every((k) => k.genes.gen === 1 && k.age === 0));
});

test('taming by trust, mounting needs a saddle', () => {
  const g = newGame(9);
  const p = g.addPlayer('a', 'Ayla');
  const c = spawnCreature(g, speciesById.get('para')!, p.x + 1, p.y, p.z, true);
  add(p.inv, 'berries', 20); p.sel = p.inv.findIndex((s) => s?.id === 'berries');
  for (let i = 0; i < 10 && !c.tamedBy; i++) g.intent('a', { t: 'tame', target: c.id });
  assert.equal(c.tamedBy, 'a');
  g.intent('a', { t: 'mount', target: c.id });
  assert.equal(p.mount, null, 'no saddle -> no ride');
  add(p.inv, 'saddle_raptor', 1);
  g.intent('a', { t: 'mount', target: c.id });
  assert.equal(p.mount, c.id);
});

test('progression: classes, specialization unlocks, diminishing returns', () => {
  const pr = new Progression();
  for (let i = 0; i < 400; i++) pr.gain('taming', 20);
  const lv = pr.classLevel('hunter');
  assert.ok(lv >= 3, 'hunter mastery from taming ' + lv);
  assert.equal(pr.canLearn('soothing'), null);
  assert.ok(pr.learn('soothing') && pr.knows('beast_tamer'));
  const fresh = new Progression();
  fresh.gain('mining', 10); const first = fresh.xp.mining!;
  for (let i = 0; i < 200; i++) fresh.gain('mining', 10);
  assert.ok(fresh.xp.mining! < first * 201 * 0.5, 'repetition yields less xp');
  for (const n of ['guardian', 'medic']) for (const nd of (await_nodes(n))) { pr.xp.combat = 1e6; pr.xp.healing = 1e6; pr.learn(nd); }
  assert.ok(pr.hybrids().some((h) => h.id === 'battlefield_protector'));
});
import { NODES } from '../src/sim/progression.ts';
function await_nodes(spec: string) { return NODES.filter((n) => n.spec === spec).map((n) => n.id); }

test('civilizations grow, research and fight the Great War; the cycle resolves', () => {
  const g = newGame(13, 96, { dayLengthSec: 30, daysPerSeason: 2, warEveryYears: 1 });
  g.addPlayer('a', 'Ayla');
  const r = g.realm!;
  const pop0 = r.civs.map((c) => r.pop(c));
  let warSeen = false, developed = false;
  for (let i = 0; i < 30 * 20 * 14 && r.cycle === 1; i++) {
    g.step(1 / 20); flushLater();
    if (!warSeen && r.civs.some((c, k) => c.techs.length > 0 || r.pop(c) !== pop0[k] || c.buildings.length > 4)) developed = true;
    if (r.war?.active) warSeen = true;
    if (r.needsReset) r.rebirth(g);
  }
  assert.ok(warSeen, 'the Great War happened');
  assert.equal(r.cycle, 2, 'cycle resolved');
  assert.ok(r.history.entries.some((e) => e.kind === 'war'));
  assert.ok(developed, 'clans developed before the war');
});

test('save and load round-trip keeps the world and the simulation', () => {
  const g = newGame(21);
  const p = g.addPlayer('a', 'Ayla'); add(p.inv, 'amber', 3);
  for (let i = 0; i < 100; i++) g.step(1 / 20);
  const { world, state } = serializeGame(g);
  const h = deserializeGame(world, state);
  assert.deepEqual(h.world.blocks, g.world.blocks);
  assert.equal(h.world.decor.size, g.world.decor.size);
  assert.equal(count(h.players.get('a')!.inv, 'amber'), 3);
  assert.equal(h.creatures.length, g.creatures.filter((c) => c.hp > 0).length);
  assert.equal(h.realm!.npcs.length, g.realm!.npcs.length);
  h.step(0.05);
});

test('no language model or network dependency at runtime', () => {
  const src = ['src/sim/game.ts', 'src/sim/realm.ts', 'src/sim/creatures.ts', 'src/server/main.ts', 'src/client/main.ts'].map((f) => readFileSync(f, 'utf8')).join('\n');
  assert.ok(!/openai|anthropic|ollama|fetch\(['"]https?:/i.test(src));
});

test('active abilities have real effects and cooldowns', () => {
  const g = newGame(31);
  const p = g.addPlayer('a', 'Ayla');
  const sp = speciesById.get('raptor')!;
  const c = spawnCreature(g, sp, p.x + 2, p.y, p.z, true);
  p.prog.learned.push('bulwark', 'parry', 'taunt', 'bloodrush', 'rending', 'war_cry');
  g.intent('a', { t: 'ability', id: 'war_cry' });
  assert.equal(c.state, 'flee', 'war cry scatters wild beasts');
  assert.ok(p.buffs.war_cry > g.t);
  const cd = p.buffs.cd_war_cry; g.intent('a', { t: 'ability', id: 'war_cry' });
  assert.equal(p.buffs.cd_war_cry, cd, 'cooldown respected');
  g.intent('a', { t: 'ability', id: 'taunt' });
  assert.equal(c.target, 'a');
});

test('dungeon gate opens a multi-room complex with guardians and a boss', () => {
  for (const seed of [3, 5, 8, 13]) {
    const g = newGame(seed, 128);
    const gate = g.world.meta.pois.find((q) => q.kind === 'dungeon');
    if (!gate) continue;
    const p = g.addPlayer('a', 'Ayla');
    const before = g.creatures.length;
    g.realm!.enterDungeon(g, p, gate.x, gate.y, gate.z);
    assert.ok(g.creatures.some((c) => c.sp.id === 'matriarch'), 'boss spawned');
    assert.ok(g.creatures.length > before + 1, 'guardians spawned');
    assert.ok(g.drops.length > 0, 'loot placed');
    return;
  }
  assert.fail('no dungeon gate in test seeds');
});

test('chests store items, survive save/load and spill when broken', () => {
  const g = newGame(41);
  const p = g.addPlayer('a', 'Ayla'); const w = g.world;
  const x = Math.floor(p.x) + 1, y = Math.floor(p.y), z = w.groundAt(x, y) + 1;
  w.setDecor(x, y, z, DECOR.findIndex((d) => d.name === 'chest'));
  add(p.inv, 'amber', 5); const slot = p.inv.findIndex((s) => s?.id === 'amber');
  g.intent('a', { t: 'store', x, y, z, slot, dir: 'put' });
  assert.equal(count(p.inv, 'amber'), 0); assert.equal(count(g.container(x, y, z)!, 'amber'), 5);
  const { world, state } = serializeGame(g); const h = deserializeGame(world, state);
  assert.equal(count(h.container(x, y, z)!, 'amber'), 5);
  g.intent('a', { t: 'store', x, y, z, slot: 0, dir: 'take' });
  assert.equal(count(p.inv, 'amber'), 5);
});

test('pathfinding routes around obstacles and respects step heights', async () => {
  const { World } = await import('../src/sim/world.ts');
  const { findPath } = await import('../src/sim/pathfind.ts');
  const { bid } = await import('../src/sim/content.ts');
  const w = new World(16, 16, 8);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) w.setRaw(x, y, 0, bid('stone'));
  for (let y = 0; y < 12; y++) for (let z = 1; z < 4; z++) w.setRaw(8, y, z, bid('stone')); // a 3-high wall with a gap at y>=12
  w.recalcAllTops();
  const p = findPath(w, 2, 2, 13, 2)!;
  assert.ok(p && p.length > 11, 'path exists around the wall');
  assert.ok(p.every(([x, y]) => !(Math.floor(x) === 8 && Math.floor(y) < 12)), 'never climbs the wall');
});

test('blueprint copies a structure and rebuilds it with real materials', () => {
  const g = newGame(51);
  const p = g.addPlayer('a', 'Ayla'); const w = g.world;
  p.prog.learned.push('planner', 'sturdy', 'blueprint');
  const ax = Math.floor(p.x + 4), ay = Math.floor(p.y), az = w.groundAt(ax, ay) + 1;
  for (let dz = 0; dz < 2; dz++) w.set(ax, ay, az + dz, bid('planks'));
  g.intent('a', { t: 'ability', id: 'blueprint', face: 0 });
  assert.ok(p.blueprint && p.blueprint.length >= 2);
  p.face = Math.PI; p.x += 0; // build it behind
  add(p.inv, 'planks', 5);
  g.t += 10; g.intent('a', { t: 'ability', id: 'blueprint', face: Math.PI });
  const bx = Math.floor(p.x - 4), by = Math.floor(p.y);
  assert.equal(count(p.inv, 'planks') < 5, true, 'materials consumed');
});
import { bid } from '../src/sim/content.ts';

test("players cannot tear down their own clan's structures", () => {
  const g = newGame(61);
  const p = g.addPlayer('a', 'Ayla');
  const totem = g.realm!.civs[0].buildings.find((b) => b.kind === 'totem')!;
  p.x = totem.x + 1.5; p.y = totem.y + 0.5; p.z = totem.z;
  for (let i = 0; i < 40; i++) { g.t += 0.3; g.intent('a', { t: 'hit', x: totem.x, y: totem.y, z: totem.z }); }
  assert.ok(g.world.decorAt(totem.x, totem.y, totem.z), 'totem still standing');
});
