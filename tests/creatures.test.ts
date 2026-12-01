import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHYS_HZ, countItem } from '../shared/game/player.ts';
import { creatureMaxHp } from '../shared/game/creatures.ts';
import { makeGame, registry } from './helpers.ts';

type G = ReturnType<typeof makeGame>['game'];
const run = (g: G, seconds: number) => {
  for (let k = 0; k < seconds * PHYS_HZ; k++) g.step();
};
const sp = (id: string) => registry.speciesIdx(id)!;

function clearArea(g: G, cx: number, cy: number, r: number) {
  const w = g.world;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (!w.inBounds(cx + dx, cy + dy, 0)) continue;
    const i = w.idx(cx + dx, cy + dy, 0);
    w.block[i] = 0;
    w.liquid[i] = 0;
    w.floor[i] = registry.floorIdx('grass')!;
  }
}

function setup() {
  const t = makeGame('creatures');
  const p = t.game.join('k1', 'Ada');
  const cx = Math.floor(p.x);
  const cy = Math.floor(p.y);
  clearArea(t.game, cx, cy, 12);
  p.x = cx + 0.5;
  p.y = cy + 0.5;
  t.game.setClock(10, 0.5, 1); // noon, era 1
  return { ...t, p, cx, cy };
}

test('wildlife spawns around players by era and habitat, and only era-1 species appear', () => {
  const { game } = setup();
  run(game, 12);
  assert.ok(game.creatures.list.size > 5, `only ${game.creatures.list.size} creatures`);
  for (const c of game.creatures.list.values()) {
    const s = registry.species[c.sp]!;
    assert.ok(!s.eras || s.eras.includes(1), `${s.id} is not an era-1 species`);
  }
  assert.ok([...game.creatures.list.values()].some((c) => registry.species[c.sp]!.boss), 'era bosses are placed in the world');
});

test('an aggressive predator hunts the player and bites; armour reduces the damage', () => {
  const { game, p } = setup();
  game.creatures.list.clear();
  const raptor = game.creatures.spawn(sp('deinonychus'), p.x + 4, p.y, 0, { stage: 0 });
  run(game, 4);
  assert.equal(raptor.state, 'hunt');
  assert.ok(p.hp < 100, `player hp ${p.hp}`);
  // armour: same bite, less damage
  const before = p.hp;
  p.hp = 100;
  p.armor = registry.itemIdx('scute_armor') ?? null;
  game.hurt(p, 20, 'test', true);
  assert.ok(100 - p.hp < 20, 'armour absorbs part of a physical hit');
  void before;
});

test('passive grazers flee from players; players kill creatures for loot and hunting XP', () => {
  const { game, p } = setup();
  game.creatures.list.clear();
  const g = game.creatures.spawn(sp('aquilops'), p.x + 2.5, p.y, 0, { stage: 0 });
  const startD = Math.hypot(g.x - p.x, g.y - p.y);
  run(game, 2);
  assert.ok(Math.hypot(g.x - p.x, g.y - p.y) > startD, 'grazer moved away');
  // bring it back next to the player and attack until dead
  g.x = p.x + 1;
  g.y = p.y;
  g.state = 'idle';
  const meat = registry.itemIdx('raw_meat')!;
  for (let k = 0; k < 20 && game.creatures.list.has(g.id); k++) {
    game.now += 2000;
    g.x = p.x + 1;
    g.y = p.y;
    game.act(p.id, { type: 'use', x: Math.floor(g.x), y: Math.floor(g.y) });
  }
  assert.ok(!game.creatures.list.has(g.id), 'creature died');
  assert.ok(countItem(p.inventory, meat) >= 1, 'got meat');
  assert.ok(p.xp.hunting > 0, 'hunting XP');
});

test('creature hp scales with size, stage and boss status', () => {
  const rex = registry.species[sp('tyrannosaurus')]!;
  const comp = registry.species[sp('compsognathus')]!;
  assert.ok(creatureMaxHp(rex, 0) > 20 * creatureMaxHp(comp, 0));
  assert.ok(creatureMaxHp(comp, 2) > creatureMaxHp(comp, 0) && creatureMaxHp(comp, 1) < creatureMaxHp(comp, 0));
});

test('bosses and war beasts persist through save/load; wildlife does not', () => {
  const { game } = setup();
  run(game, 3);
  const bosses = [...game.creatures.list.values()].filter((c) => registry.species[c.sp]!.boss).length;
  assert.ok(bosses >= 1);
  const data = JSON.parse(JSON.stringify(game.saveEntities()));
  const fresh = makeGame('creatures').game;
  fresh.loadEntities(data);
  assert.equal(fresh.creatures.list.size, bosses);
  assert.ok(fresh.creatures.bossesPlaced);
});

test('skills: XP gives points, perks apply and are validated', () => {
  const { game, p } = setup();
  const first = registry.skills.find((s) => !s.requires.length && s.level === 0);
  assert.ok(first, 'the pack defines entry-level skills');
  assert.equal(game.act(p.id, { type: 'unlock', skill: first.id }).ok, false, 'no points yet');
  game.gainXp(p, first.branch, 200);
  assert.ok(game.skillPoints(p) >= 1);
  assert.equal(game.act(p.id, { type: 'unlock', skill: first.id }).ok, true);
  assert.equal(game.act(p.id, { type: 'unlock', skill: first.id }).ok, false, 'cannot learn twice');
  const locked = registry.skills.find((s) => s.requires.length && !s.requires.includes(first.id));
  if (locked) assert.match(game.act(p.id, { type: 'unlock', skill: locked.id }).error ?? '', /first|level|points/);
});
