import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRegistry } from '../server/content/loader.ts';
import { generateWorld } from '../shared/worldgen.ts';
import { defaultGenParams, type WorldGenParams } from '../shared/world.ts';

export const registry = loadRegistry('content/packs').registry;

export function gen(p: Partial<WorldGenParams> = {}) {
  return generateWorld(defaultGenParams({ seed: 'test', width: 128, height: 128, ...p }), registry);
}

export function tempDir(prefix = 'aiworld-test-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}
