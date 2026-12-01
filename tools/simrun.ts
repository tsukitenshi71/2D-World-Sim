// Headless simulation run: node tools/simrun.ts [days] [seed]
import { generateWorld } from '../src/sim/worldgen.ts';
import { Game } from '../src/sim/game.ts';
import { Realm } from '../src/sim/realm.ts';
import { spawnBosses } from '../src/sim/creatures.ts';
const days = Number(process.argv[2] ?? 30), seed = Number(process.argv[3] ?? 1);
const w = generateWorld({ seed, size: 160 });
const g = new Game(w, { dayLengthSec: 120, daysPerSeason: 3, warEveryYears: 2 });
g.realm = new Realm(seed); g.realm.found(g); spawnBosses(g);
const p = g.addPlayer('p1', 'Tester');
const t0 = performance.now();
const dt = 1 / 20;
let lastDay = -1;
while (g.day < days) {
  g.step(dt);
  if (g.realm.needsReset) { console.log('-- reset requested'); g.realm.rebirth(g); }
  const d = Math.floor(g.day);
  if (d !== lastDay && d % 3 === 0) {
    lastDay = d;
    const r = g.realm;
    console.log(`day ${d} y${r.yearOfCycle(g)} era${r.era} cyc${r.cycle} war:${r.war?.active ? 'ON' : Math.floor(r.warCountdownDays(g)) + 'd'} creatures:${g.creatures.filter((c) => c.hp > 0).length} | ` +
      r.civs.map((c) => `${c.adj}:${r.pop(c)}p ${c.soldiers}s ${c.techs.length}t ${Math.floor(c.stock.food ?? 0)}f ${c.buildings.length}b ${Math.round(r.armyPower(g, c))}a${c.alive ? '' : 'X'}`).join(' | '));
  }
  if (p.hp <= 0) { p.hp = 100; }
}
console.log(`simulated ${days} days in ${((performance.now() - t0) / 1000).toFixed(1)}s; history entries ${g.realm.history.entries.length}`);
console.log(g.realm.history.entries.slice(-12).map((e) => `[e${e.era} c${e.cycle} y${e.year}] ${e.text}`).join('\n'));
