// Host entry point. Runs headless: the simulation keeps going whether or not
// any browser is open. Start via the launcher (Start AI World.bat).
import { createServer } from 'node:http';
import { appendFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'node:util';
import { WORLD_SIZES, type WorldShape } from '../shared/world.ts';
import { APP_VERSION, ensureDirs, loadConfig, resolvePaths } from './config.ts';
import { loadRegistry } from './content/loader.ts';
import { WorldHost } from './host.ts';
import { NetHub } from './net.ts';
import { createHandler } from './http.ts';
import { WorldStore } from './store.ts';

const paths = resolvePaths();
ensureDirs(paths);
const logFile = join(paths.logDir, 'host.log');
for (const level of ['log', 'warn', 'error'] as const) {
  const orig = console[level].bind(console);
  console[level] = (...args: unknown[]) => {
    orig(...args);
    try {
      appendFileSync(logFile, `${new Date().toISOString()} [${level}] ${format(...args)}\n`);
    } catch { /* logging must never crash the host */ }
  };
}

const config = loadConfig(paths);
const { registry, issues } = loadRegistry(paths.builtinPacksDir, paths.userPacksDir);
for (const i of issues) console.warn(`Content pack skipped: ${i.path}: ${i.error}`);
const store = new WorldStore(paths.dbFile);
const uncleanShutdown = store.getSetting('host_running') === '1';

const server = createServer();
const net = new NetHub(server);
const host = new WorldHost(store, registry, config, {
  broadcast: (m) => net.broadcast(m),
  broadcastBinary: (d) => net.broadcastBinary(d),
  clientCount: () => net.count,
});
net.host = host;

let shuttingDown = false;
function shutdown(reason: string, code = 0): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Shutting down (${reason})…`);
  try {
    host.stop();
    if (host.hasWorld()) {
      host.logEvent('host.stopped', 'info', 'The host was stopped; time is frozen until it starts again.');
      host.save('shutdown');
    }
    store.setSetting('host_running', '0');
    store.close();
  } catch (e) {
    console.error('Error while saving during shutdown', e);
  }
  try {
    rmSync(paths.pidFile, { force: true });
  } catch { /* ignore */ }
  net.closeAll();
  server.close();
  setTimeout(() => process.exit(code), 100).unref();
}

server.on('request', createHandler(host, net, paths, (r) => shutdown(r)));
server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Is the host already running? Change "port" in ${paths.configFile}.`);
    process.exit(3); // the supervisor treats 3 as fatal (no restart loop)
  }
  throw e;
});

process.on('SIGINT', () => shutdown('Ctrl+C'));
process.on('SIGTERM', () => shutdown('terminated'));
process.on('SIGBREAK', () => shutdown('console closed'));
process.on('uncaughtException', (e) => {
  console.error('Uncaught exception', e);
  shutdown('crash', 1);
});
process.on('unhandledRejection', (e) => console.error('Unhandled rejection', e));

async function boot(): Promise<void> {
  server.listen(config.port, config.host);
  await new Promise<void>((r) => server.once('listening', () => r()));
  const url = `http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`;
  writeFileSync(paths.pidFile, JSON.stringify({ pid: process.pid, port: config.port, url, startedAt: new Date().toISOString(), version: APP_VERSION }));
  console.log(`AI World Simulator host ${APP_VERSION} listening on ${url} (data: ${paths.dataDir})`);
  store.setSetting('host_running', '1');
  host.start();

  const active = store.getSetting('active_world');
  if (active && store.hasWorld(active)) {
    try {
      host.load(active);
      host.logEvent('host.started', uncleanShutdown ? 'important' : 'info',
        uncleanShutdown
          ? 'The host recovered from an unexpected shutdown; the world resumed from its last autosave.'
          : 'The host started; the world resumes.');
      return;
    } catch (e) {
      console.error(`Could not load world ${active}; creating a fresh one instead`, e);
    }
  }
  const [width] = WORLD_SIZES[config.defaultWorld.size] ?? [512];
  await host.createWorld({ name: 'First World', params: { width, height: width, shape: config.defaultWorld.shape as WorldShape } });
}

boot().catch((e) => {
  console.error('Host failed to start', e);
  shutdown('startup failure', 1);
});
