// Loads content packs from disk: built-in packs in content/packs and user packs
// in <dataDir>/content-packs. Invalid user packs are reported, not fatal.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ZodError } from 'zod';
import { ContentRegistry, formatIssues } from '../../shared/content/registry.ts';
import { ContentPackSchema } from '../../shared/content/schemas.ts';

export interface PackLoadIssue {
  path: string;
  error: string;
}

export function loadPacksFrom(dir: string, issues: PackLoadIssue[]): unknown[] {
  if (!existsSync(dir)) return [];
  const packs: unknown[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    const file = join(dir, entry.name, 'pack.json');
    if (!existsSync(file)) continue;
    try {
      const json = JSON.parse(readFileSync(file, 'utf8'));
      ContentPackSchema.parse(json);
      packs.push(json);
    } catch (e) {
      issues.push({ path: file, error: e instanceof ZodError ? formatIssues(e) : String(e) });
    }
  }
  return packs;
}

export function loadRegistry(builtinDir: string, userDir?: string): { registry: ContentRegistry; issues: PackLoadIssue[] } {
  const issues: PackLoadIssue[] = [];
  const builtin = loadPacksFrom(builtinDir, issues);
  // The core pack must always load first.
  builtin.sort((a, b) => ((a as { id: string }).id === 'core' ? -1 : (b as { id: string }).id === 'core' ? 1 : 0));
  const user = userDir ? loadPacksFrom(userDir, issues) : [];
  return { registry: ContentRegistry.fromPacks([...builtin, ...user]), issues };
}
