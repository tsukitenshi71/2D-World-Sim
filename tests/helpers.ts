import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRegistry } from '../server/content/loader.ts';
import { generateWorld } from '../shared/game/gen.ts';
import { Game } from '../shared/game/game.ts';
import { defaultGenParams, type WorldGenParams } from '../shared/game/world.ts';

export const registry = loadRegistry('content/packs').registry;

export function gen(p: Partial<WorldGenParams> = {}) {
  return generateWorld(defaultGenParams({ seed: 'test', width: 128, height: 128, ...p }), registry);
}

export function makeGame(seed = 'test') {
  const { world, report } = gen({ seed });
  const events: string[] = [];
  const touched = new Set<string>();
  const game = new Game(world, registry, report.spawn, seed, {
    touch: (x, y, z) => touched.add(`${x},${y},${z}`),
    event: (type) => events.push(type),
  });
  return { game, world, report, events, touched };
}

export function tempDir(prefix = 'aiworld-test-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}
