import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CYCLE_YEARS, Realm, strength } from '../shared/sim/realm.ts';
import { Director } from '../shared/sim/director.ts';
import { countItem } from '../shared/game/player.ts';
import { makeGame, registry } from './helpers.ts';

const DPY = 364;
const ctx = (power = 0) => ({ daysPerYear: DPY, playerPower: power, now: 1_000_000, maintenanceMs: 72 * 3600_000 });
const make = () => Realm.create('seed', 1, 1, 0, { x: 10, y: 10 }, [{ x: 100, y: 10 }, { x: 10, y: 100 }, { x: 100, y: 100 }, { x: 60, y: 60 }]);

test('rivals develop on their own during the 7 growth years, each by its personality', () => {
  const r = make();
  r.tick(3 * DPY, ctx());
  assert.equal(r.state.phase, 'growth');
  for (const f of r.rivals) {
    assert.ok(f.pop > 10, `${f.name} grew (${f.pop})`);
    assert.ok(Object.values(f.buildings).reduce((a, b) => a + b, 0) > 3, `${f.name} built things`);
  }
  const mil = r.rivals.find((f) => f.personality === 'militaristic')!;
  const ind = r.rivals.find((f) => f.personality === 'industrious')!;
  assert.ok(ind.tech >= mil.tech, 'industrious rivals research more');
  // deterministic
  const again = make();
  again.tick(3 * DPY, ctx());
  assert.deepEqual(again.rivals.map((f) => f.pop), r.rivals.map((f) => f.pop));
});

test('the war starts after 7 years; a weak alliance falls and the world resets to era 1', () => {
  const r = make();
  const events = r.tick(CYCLE_YEARS * DPY, ctx());
  assert.ok(events.some((e) => e.type === 'realm.war_started'));
  assert.equal(r.state.phase, 'war');
  r.tick(CYCLE_YEARS * DPY + 200, ctx(0));
  assert.equal(r.state.phase, 'maintenance');
  assert.equal(r.state.outcome, 'reset');
  assert.equal(r.nextEra(), 1);
  assert.equal(r.state.maintenanceUntil, 1_000_000 + 72 * 3600_000, 'closed for 3 days');
});

test('a strong alliance (good players) wipes out every rival and the world advances an era', () => {
  const r = make();
  r.tick(CYCLE_YEARS * DPY - 1, ctx());
  const a = r.alliance;
  a.soldiers = 400;
  a.pop = 600;
  a.tech = 12;
  a.buildings.walls = 6;
  a.buildings.tower = 4;
  r.tick(CYCLE_YEARS * DPY + 300, ctx(300));
  assert.equal(r.state.outcome, 'advance');
  assert.ok(r.rivals.every((f) => !f.alive));
  assert.equal(r.nextEra(), 2);
  assert.ok(strength(a) > 0);
});

test('players deposit at the Alliance Hearth and order projects; rivals send war beasts in the war', () => {
  const { game } = makeGame('realm');
  const events: string[] = [];
  const d = new Director(game, null, 1, { seed: 'realm', daysPerYear: DPY, maintenanceMs: 1000, event: (t) => events.push(t) });
  const p = game.join('k', 'Ada');
  // stand next to the hearth
  p.x = d.hearth.x + 0.5;
  p.y = d.hearth.y + 1.5;
  const wood = registry.itemIdx('wood')!;
  const before = d.realm.alliance.res.wood;
  p.selected = p.inventory.findIndex((s) => s?.item === registry.itemIdx('stone_pickaxe'));
  assert.ok(game.act(p.id, { type: 'deposit' }).ok);
  assert.equal(countItem(p.inventory, wood), 0);
  assert.ok(d.realm.alliance.res.wood >= before + 20);
  assert.ok(countItem(p.inventory, registry.itemIdx('berries')!) > 0, 'food is kept unless chosen');
  d.realm.alliance.res.stone = 100;
  assert.ok(game.act(p.id, { type: 'project', kind: 'hut' }).ok);
  assert.equal(d.realm.alliance.buildings.hut, 1);
  assert.match(game.act(p.id, { type: 'project', kind: 'train' }).error ?? '', /War camp/);
  // war: beasts arrive, and killing one weakens its tribe
  d.realm.startWarNow(10, DPY);
  d.realm.state.lastDay = 9;
  d.onClock(10, 0);
  const beasts = [...game.creatures.list.values()].filter((c) => c.faction >= 0);
  assert.ok(beasts.length > 0, 'war beasts were sent');
  const b = beasts[0]!;
  const tribe = d.realm.state.factions[b.faction]!;
  const soldiers = tribe.soldiers;
  b.hp = 1;
  b.x = p.x + 1;
  b.y = p.y;
  game.now += 5000;
  game.act(p.id, { type: 'use', x: Math.floor(b.x), y: Math.floor(b.y) });
  assert.ok(!game.creatures.list.has(b.id));
  assert.ok(tribe.soldiers < soldiers || soldiers === 0);
});
