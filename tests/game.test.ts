import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHYS_HZ, countItem } from '../shared/game/player.ts';
import { makeGame, registry } from './helpers.ts';

const item = (id: string) => registry.itemIdx(id)!;
const run = (g: ReturnType<typeof makeGame>['game'], seconds: number) => {
  for (let k = 0; k < seconds * PHYS_HZ; k++) g.step();
};
/** Clear a 7×7 area around the player and put a block next to them. */
function arena(game: ReturnType<typeof makeGame>['game'], pid: string) {
  const p = game.players.get(pid)!;
  const w = game.world;
  const cx = Math.floor(p.x);
  const cy = Math.floor(p.y);
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const i = w.idx(cx + dx, cy + dy, 0);
    w.block[i] = 0;
    w.liquid[i] = 0;
    w.floor[i] = registry.floorIdx('grass')!;
  }
  p.x = cx + 0.5;
  p.y = cy + 0.5;
  return { p, cx, cy };
}

test('new players get the starter kit and spawn on free ground', () => {
  const { game } = makeGame();
  const p = game.join('k1', 'Ada');
  assert.equal(countItem(p.inventory, item('stone_pickaxe')), 1);
  assert.equal(countItem(p.inventory, item('torch')), 12);
  assert.equal(registry.solid[game.world.block[game.world.idx(Math.floor(p.x), Math.floor(p.y), 0)]!], 0);
});

test('movement collides with solid blocks', () => {
  const { game } = makeGame();
  const { p, cx, cy } = arena(game, game.join('k', 'Mover').id);
  game.world.block[game.world.idx(cx + 2, cy, 0)] = registry.blockIdx('stone_wall')!;
  game.setInput(p.id, { mx: 1, my: 0, run: false, seq: 1 });
  run(game, 2);
  assert.ok(p.x < cx + 2 - 0.29 && p.x > cx + 1, `stopped at the wall (x=${p.x})`);
  game.setInput(p.id, { mx: 0, my: 1, run: true, seq: 2 });
  const y0 = p.y;
  run(game, 0.5);
  assert.ok(p.y > y0 + 1.5, 'running moves fast');
  assert.ok(p.stamina < 100, 'running costs stamina');
});

test('mining takes several swings, respects tool type/tier and yields drops', () => {
  const { game } = makeGame();
  const { p, cx, cy } = arena(game, game.join('k', 'Miner').id);
  const w = game.world;
  const ti = w.idx(cx + 1, cy, 0);
  w.block[ti] = registry.blockIdx('rock')!;
  p.selected = p.inventory.findIndex((s) => s?.item === item('stone_axe'));
  assert.equal(game.act(p.id, { type: 'use', x: cx + 1, y: cy }).error, 'Needs a pickaxe');
  p.selected = p.inventory.findIndex((s) => s?.item === item('stone_pickaxe'));
  let swings = 0;
  while (w.block[ti] && swings < 20) {
    game.now += 400;
    game.act(p.id, { type: 'use', x: cx + 1, y: cy });
    swings++;
  }
  assert.equal(w.block[ti], 0);
  assert.ok(swings >= 2, 'rock needs more than one swing');
  assert.ok(countItem(p.inventory, item('stone')) >= 1);
  // tier gate
  w.block[ti] = registry.blockIdx('gold_ore')!;
  game.now += 400;
  assert.match(game.act(p.id, { type: 'use', x: cx + 1, y: cy }).error ?? '', /stronger pickaxe/);
  // reach
  w.block[w.idx(cx + 3, cy, 0)] = registry.blockIdx('rock')!;
  game.now += 400;
  assert.equal(game.act(p.id, { type: 'use', x: cx + 6, y: cy }).error, 'Too far away');
});

test('placing consumes items and cannot overlap bodies; trees give wood', () => {
  const { game } = makeGame();
  const { p, cx, cy } = arena(game, game.join('k', 'Builder').id);
  const w = game.world;
  p.selected = p.inventory.findIndex((s) => s?.item === item('workbench'));
  assert.ok(game.act(p.id, { type: 'use', x: cx + 1, y: cy }).ok);
  assert.equal(w.block[w.idx(cx + 1, cy, 0)], registry.blockIdx('workbench'));
  assert.equal(countItem(p.inventory, item('workbench')), 0);
  // tree
  w.block[w.idx(cx - 1, cy, 0)] = registry.blockIdx('oak_tree')!;
  p.selected = p.inventory.findIndex((s) => s?.item === item('stone_axe'));
  const wood0 = countItem(p.inventory, item('wood'));
  for (let k = 0; k < 10 && w.block[w.idx(cx - 1, cy, 0)]; k++) {
    game.now += 500;
    game.act(p.id, { type: 'use', x: cx - 1, y: cy });
  }
  assert.ok(countItem(p.inventory, item('wood')) > wood0, 'got wood');
});

test('crafting needs ingredients and stations', () => {
  const { game } = makeGame();
  const { p, cx, cy } = arena(game, game.join('k', 'Crafter').id);
  assert.equal(game.act(p.id, { type: 'craft', recipe: 'wooden_pickaxe' }).error, 'Needs a workbench nearby');
  p.selected = p.inventory.findIndex((s) => s?.item === item('workbench'));
  game.act(p.id, { type: 'use', x: cx + 1, y: cy });
  assert.ok(game.act(p.id, { type: 'craft', recipe: 'wooden_pickaxe' }).ok);
  assert.equal(countItem(p.inventory, item('wooden_pickaxe')), 1);
  assert.equal(game.act(p.id, { type: 'craft', recipe: 'iron_pickaxe' }).error, 'Nobody knows how to make that yet in this era');
  game.era = 4;
  assert.equal(game.act(p.id, { type: 'craft', recipe: 'iron_pickaxe' }).error, 'Missing ingredients');
});

test('ladders dig down to the next level and stairs travel between levels', () => {
  const { game } = makeGame();
  const { p, cx, cy } = arena(game, game.join('k', 'Delver').id);
  const w = game.world;
  p.selected = p.inventory.findIndex((s) => s?.item === item('ladder'));
  assert.ok(game.act(p.id, { type: 'use', x: cx + 1, y: cy }).ok);
  assert.equal(w.block[w.idx(cx + 1, cy, 0)], registry.blockIdx('stairs_down'));
  assert.equal(w.block[w.idx(cx + 1, cy, 1)], registry.blockIdx('stairs_up'));
  assert.ok(game.act(p.id, { type: 'interact', x: cx + 1, y: cy }).ok);
  assert.equal(p.z, 1);
  assert.equal(registry.solid[w.block[w.idx(Math.floor(p.x), Math.floor(p.y), 1)]!], 0, 'arrived on open floor');
  assert.ok(game.act(p.id, { type: 'interact', x: cx + 1, y: cy }).ok);
  assert.equal(p.z, 0);
});

test('eating restores hunger; starving kills and the player respawns', () => {
  const { game, events } = makeGame();
  const { p } = arena(game, game.join('k', 'Eater').id);
  p.hunger = 50;
  p.selected = p.inventory.findIndex((s) => s?.item === item('berries'));
  assert.ok(game.act(p.id, { type: 'eat' }).ok);
  assert.ok(p.hunger > 55);
  p.hunger = 0;
  p.hp = 1;
  run(game, 2);
  assert.ok(p.dead);
  assert.ok(events.includes('player.died'));
  run(game, 5);
  assert.ok(!p.dead && p.hp > 0, 'respawned');
});

test('player saves round-trip', () => {
  const { game } = makeGame();
  const p = game.join('key-1', 'Saver');
  p.x += 3;
  p.hunger = 42;
  const save = game.leave(p.id)!;
  const back = game.join('key-1', '', undefined, save);
  assert.equal(back.name, 'Saver');
  assert.equal(back.hunger, 42);
  assert.equal(countItem(back.inventory, item('torch')), 12);
});
