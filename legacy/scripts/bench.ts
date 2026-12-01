// Performance benchmark: world generation, simulation tick cost, persistence
// and network payload size across world sizes. Writes reports/benchmark.md.
// Usage: npm run bench [-- --sizes=tiny,small,medium,large,huge]
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, cpus, totalmem } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { loadRegistry } from '../server/content/loader.ts';
import { WorldStore } from '../server/store.ts';
import { DEFAULT_SYSTEMS, seedHashOf, type SimContext } from '../shared/sim/systems.ts';
import { generateWorld } from '../shared/worldgen.ts';
import { CLIENT_LAYERS, WORLD_SIZES, defaultGenParams } from '../shared/world.ts';

const arg = process.argv.find((a) => a.startsWith('--sizes='));
const sizes = arg ? arg.slice(8).split(',') : ['tiny', 'small', 'medium', 'large', 'huge'];
const { registry } = loadRegistry('content/packs');
const rows: string[] = [];
const dir = mkdtempSync(join(tmpdir(), 'aiworld-bench-'));
const store = new WorldStore(join(dir, 'bench.sqlite'));
const palette = { biomes: registry.biomes.map((b) => b.id), resources: registry.resources.map((r) => r.id) };

for (const size of sizes) {
  const [w, h] = WORLD_SIZES[size]!;
  const t0 = performance.now();
  const { grid, report } = generateWorld(defaultGenParams({ seed: 'bench', width: w, height: h }), registry);
  const genMs = performance.now() - t0;

  let touched = 0;
  const ctx: SimContext = {
    grid, reg: registry, tick: 0, seedHash: seedHashOf('bench'), calendar: { daysPerSeason: 10 },
    touch: () => touched++, emit: () => {},
  };
  const N = 2000;
  const t1 = performance.now();
  for (let k = 1; k <= N; k++) {
    ctx.tick = k;
    for (const s of DEFAULT_SYSTEMS) if (k % s.interval === 0) s.run(ctx);
  }
  const tickMs = (performance.now() - t1) / N;
  const maxSpeed = Math.floor(30 / 50 / (tickMs / 1000) / 10); // 30ms budget per 50ms loop

  const ts = new Date().toISOString();
  const meta = { id: `b_${size}`, name: size, width: w, height: h, params: defaultGenParams({ seed: 'bench', width: w, height: h }), calendar: { daysPerSeason: 10 }, tick: 0, createdAt: ts, updatedAt: ts, parentWorldId: null, parentSnapshotId: null, origin: 'generated' as const };
  const t2 = performance.now();
  store.createWorld(meta, grid, palette, { speed: 1, paused: false });
  const saveMs = performance.now() - t2;
  const t3 = performance.now();
  store.saveWorld(meta, grid, palette, { speed: 1, paused: false }, Array.from({ length: Math.min(20, grid.chunksX * grid.chunksY) }, (_, k) => k));
  const dirtyMs = performance.now() - t3;
  const t4 = performance.now();
  store.loadWorld(meta.id);
  const loadMs = performance.now() - t4;
  const raw = new Uint8Array(grid.size * CLIENT_LAYERS.length);
  CLIENT_LAYERS.forEach((l, k) => raw.set(grid.layers[l], k * grid.size));
  const netKb = deflateRawSync(raw, { level: 3 }).length / 1024;

  const line = `| ${size} ${w}×${h} | ${genMs.toFixed(0)} | ${report.rivers} | ${tickMs.toFixed(3)} | ${Math.min(maxSpeed, 9999)}× | ${saveMs.toFixed(0)} | ${dirtyMs.toFixed(1)} | ${loadMs.toFixed(0)} | ${netKb.toFixed(0)} |`;
  rows.push(line);
  console.log(line);
}
store.close();
rmSync(dir, { recursive: true, force: true });

const md = `# Benchmark

Generated ${new Date().toISOString()} on ${cpus()[0]?.model ?? 'unknown CPU'} (${cpus().length} threads, ${(totalmem() / 2 ** 30).toFixed(0)} GB RAM), Node ${process.version}, ${process.platform}.

| World | Generate (ms) | Rivers | Sim tick (ms) | Max speed* | Full save (ms) | 20-chunk save (ms) | Load (ms) | Join payload (KB) |
|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}

\\* Highest speed multiplier the host can sustain with Phase 1 systems (30 ms tick budget per 50 ms loop). The UI caps speed at 100×.
Join payload = compressed tile mirror a browser downloads when it connects.
Rendering cost is measured separately by the browser playtest (\`npm run playtest\`).
`;
mkdirSync('reports', { recursive: true });
writeFileSync('reports/benchmark.md', md);
console.log('wrote reports/benchmark.md');
