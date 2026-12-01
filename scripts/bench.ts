// Benchmark: world generation, physics step cost with N players, save size/time. Writes reports/benchmark.md.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { loadRegistry } from '../server/content/loader.ts';
import { WorldStore } from '../server/store.ts';
import { Game } from '../shared/game/game.ts';
import { generateWorld } from '../shared/game/gen.ts';
import { WORLD_PRESETS, defaultGenParams } from '../shared/game/world.ts';

const { registry } = loadRegistry('content/packs');
const rows: string[] = [];
const dir = mkdtempSync(join(tmpdir(), 'aiworld-bench-'));
const store = new WorldStore(join(dir, 'b.sqlite'));
const palette = { floors: registry.floors.map((f) => f.id), blocks: registry.blocks.map((b) => b.id), liquids: registry.liquids.map((l) => l.id) };
for (const [name, size] of Object.entries(WORLD_PRESETS)) {
  const t0 = performance.now();
  const { world, report } = generateWorld(defaultGenParams({ seed: 'bench', width: size, height: size }), registry);
  const genMs = performance.now() - t0;
  const game = new Game(world, registry, report.spawn, 'bench', { touch: () => {}, event: () => {} });
  for (let k = 0; k < 16; k++) game.setInput(game.join(`k${k}`, `P${k}`).id, { mx: k % 2 ? 1 : -1, my: k % 3 ? 1 : 0, run: k % 2 === 0, seq: 1 });
  const t1 = performance.now();
  for (let k = 0; k < 600; k++) game.step();
  const stepMs = (performance.now() - t1) / 600;
  const ts = new Date().toISOString();
  const meta = { id: `b_${name}`, name, kind: 'layered' as const, width: size, height: size, levels: world.levels, params: defaultGenParams({ seed: 'bench' }), calendar: { daysPerSeason: 10 }, tick: 0, spawn: report.spawn, createdAt: ts, updatedAt: ts, parentWorldId: null, parentSnapshotId: null, origin: 'generated' as const };
  const t2 = performance.now();
  store.createWorld(meta, world, palette, { speed: 1, paused: false });
  const saveMs = performance.now() - t2;
  const t3 = performance.now();
  store.loadWorld(meta.id);
  const loadMs = performance.now() - t3;
  const mb = (world.floor.byteLength + world.block.byteLength + world.liquid.byteLength * 2) / 1048576;
  rows.push(`| ${name} ${size}×${size}×${world.levels} | ${genMs.toFixed(0)} | ${stepMs.toFixed(3)} | ${saveMs.toFixed(0)} | ${loadMs.toFixed(0)} | ${mb.toFixed(1)} |`);
  console.log(rows.at(-1));
}
store.close();
rmSync(dir, { recursive: true, force: true });
mkdirSync('reports', { recursive: true });
writeFileSync('reports/benchmark.md', `# Benchmark (layered block world)

${new Date().toISOString()} · ${cpus()[0]?.model ?? 'CPU'} (${cpus().length} threads, ${(totalmem() / 2 ** 30).toFixed(0)} GB) · Node ${process.version}

| World | Generate (ms) | Physics step, 16 players (ms) | First save (ms) | Load (ms) | Tile memory (MB) |
|---|---|---|---|---|---|
${rows.join('\n')}

Physics runs at 30 Hz, so the budget is 33 ms per step. Rendering cost is measured by the browser playtest.
`);
