// Host configuration: <dataDir>/config.json, created with defaults on first run.
// Existing files are backed up before the host rewrites them.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const APP_VERSION = '0.1.0';
export const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const ConfigSchema = z.object({
  port: z.number().int().min(1).max(65535).default(4170),
  /** 127.0.0.1 = this computer only. LAN/remote access arrives with multiplayer (Phase 6). */
  host: z.string().default('127.0.0.1'),
  autosaveSeconds: z.number().min(10).max(3600).default(60),
  /** Automatic timeline checkpoint every N world years (0 = off). */
  checkpointEveryYears: z.number().min(0).max(1000).default(1),
  keepAutoCheckpoints: z.number().int().min(1).max(200).default(12),
  pauseWhenNoClients: z.boolean().default(false),
  /** Real hours the world stays closed when an era ends (7-year war won or lost). */
  eraMaintenanceHours: z.number().min(0).max(24 * 14).default(72),
  /** Event types that automatically pause the simulation when they occur. */
  pauseOnEvents: z.array(z.string()).default([]),
  defaultWorld: z
    .object({ size: z.enum(['tiny', 'small', 'medium', 'large']).catch('small').default('small') })
    .passthrough()
    .default({ size: 'small' }),
});
export type HostConfig = z.infer<typeof ConfigSchema>;

export interface Paths {
  dataDir: string;
  dbFile: string;
  configFile: string;
  logDir: string;
  backupDir: string;
  userPacksDir: string;
  builtinPacksDir: string;
  clientDist: string;
  pidFile: string;
}

export function resolvePaths(): Paths {
  const dataDir = resolve(process.env.AIWORLD_DATA_DIR ?? join(ROOT_DIR, 'data'));
  return {
    dataDir,
    dbFile: join(dataDir, 'worlds.sqlite'),
    configFile: join(dataDir, 'config.json'),
    logDir: join(dataDir, 'logs'),
    backupDir: join(dataDir, 'backups'),
    userPacksDir: join(dataDir, 'content-packs'),
    builtinPacksDir: join(ROOT_DIR, 'content', 'packs'),
    clientDist: join(ROOT_DIR, 'client', 'dist'),
    pidFile: join(dataDir, 'host.json'),
  };
}

export function ensureDirs(p: Paths): void {
  for (const d of [p.dataDir, p.logDir, p.backupDir, p.userPacksDir]) mkdirSync(d, { recursive: true });
}

export function backupFile(file: string, backupDir: string): string | null {
  if (!existsSync(file)) return null;
  mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = join(backupDir, `${stamp}-${file.split(/[\\/]/).pop()}`);
  copyFileSync(file, dest);
  return dest;
}

export function loadConfig(p: Paths): HostConfig {
  let raw: unknown = {};
  if (existsSync(p.configFile)) {
    try {
      raw = JSON.parse(readFileSync(p.configFile, 'utf8'));
    } catch (e) {
      const saved = backupFile(p.configFile, p.backupDir);
      console.warn(`config.json is not valid JSON (${e}); backed up to ${saved} and using defaults`);
      raw = {};
    }
  }
  const parsed = ConfigSchema.safeParse(raw);
  const cfg = parsed.success ? parsed.data : ConfigSchema.parse({});
  if (!parsed.success) console.warn('config.json has invalid values; using defaults for this run:', parsed.error.message);
  if (!existsSync(p.configFile)) writeFileSync(p.configFile, JSON.stringify(cfg, null, 2));
  if (process.env.AIWORLD_PORT) cfg.port = Number(process.env.AIWORLD_PORT);
  if (process.env.AIWORLD_HOST) cfg.host = process.env.AIWORLD_HOST;
  return cfg;
}
