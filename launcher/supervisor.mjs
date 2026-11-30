// Keeps the host alive: restarts it after a crash (the world resumes from its
// last autosave). A clean shutdown (exit code 0) or a fatal configuration error
// (exit code 3, e.g. port in use) stops the supervisor too.
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = resolve(process.env.AIWORLD_DATA_DIR ?? join(ROOT, 'data'));
mkdirSync(join(DATA, 'logs'), { recursive: true });
const log = (m) => {
  const line = `${new Date().toISOString()} [supervisor] ${m}\n`;
  process.stdout.write(line);
  try {
    appendFileSync(join(DATA, 'logs', 'supervisor.log'), line);
  } catch { /* ignore */ }
};

const crashes = [];
let child = null;
let stopping = false;

function start() {
  child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(ROOT, 'server', 'main.ts')], {
    cwd: ROOT, stdio: 'inherit', windowsHide: true, env: process.env,
  });
  log(`host started (pid ${child.pid})`);
  child.on('exit', (code, signal) => {
    if (stopping || code === 0) {
      log('host stopped cleanly');
      process.exit(0);
    }
    if (code === 3) {
      log('host reported a fatal configuration problem; not restarting');
      process.exit(3);
    }
    const now = Date.now();
    crashes.push(now);
    while (crashes.length && now - crashes[0] > 120000) crashes.shift();
    if (crashes.length > 5) {
      log('host crashed more than 5 times in 2 minutes; giving up. See logs/host.log');
      process.exit(1);
    }
    const delay = 1000 * crashes.length;
    log(`host exited unexpectedly (code ${code}, signal ${signal}); restarting in ${delay} ms`);
    setTimeout(start, delay);
  });
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
  process.on(sig, () => {
    stopping = true;
    child?.kill('SIGTERM');
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
start();
