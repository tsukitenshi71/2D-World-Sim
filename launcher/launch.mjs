// One-click launcher (plain Node, no dependencies). Used by the .bat files.
//  - checks Node.js, installs packages and builds the interface when needed
//  - starts the host in the background (via the crash-restarting supervisor)
//  - opens the game, widget or dashboard in the browser
// Flags: --widget --dashboard --no-open --stop --status
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = resolve(process.env.AIWORLD_DATA_DIR ?? join(ROOT, 'data'));
const args = new Set(process.argv.slice(2));
const isWin = process.platform === 'win32';
const say = (m) => console.log(`[AI World] ${m}`);

function fail(msg) {
  console.error(`\n[AI World] ${msg}\n`);
  process.exit(1);
}

const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 18)) fail(`Node.js 22.18 or newer is required (found ${process.version}). Install the LTS version from https://nodejs.org and run this again.`);

function config() {
  try {
    return JSON.parse(readFileSync(join(DATA, 'config.json'), 'utf8'));
  } catch {
    return {};
  }
}
const port = Number(process.env.AIWORLD_PORT ?? config().port ?? 4170);
const base = `http://127.0.0.1:${port}`;

async function status() {
  try {
    const r = await fetch(`${base}/api/status`, { signal: AbortSignal.timeout(1500) });
    const j = await r.json();
    return j.app === 'ai-world-simulator' ? j : null;
  } catch {
    return null;
  }
}

function newestMtime(dir) {
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newestMtime(p) : statSync(p).mtimeMs);
  }
  return t;
}

function run(cmd, label) {
  say(`${label}… (first run can take a minute)`);
  const r = spawnSync(cmd, { cwd: ROOT, stdio: 'inherit', shell: true });
  if (r.status !== 0) fail(`${label} failed. Check your internet connection for the first install, then try again.`);
}

function ensureInstalled() {
  const lock = join(ROOT, 'node_modules', '.package-lock.json');
  if (!existsSync(lock) || statSync(join(ROOT, 'package.json')).mtimeMs > statSync(lock).mtimeMs) {
    run('npm install --no-audit --no-fund', 'Installing components');
  }
  const index = join(ROOT, 'client', 'dist', 'index.html');
  const src = Math.max(newestMtime(join(ROOT, 'client', 'src')), newestMtime(join(ROOT, 'shared')));
  if (!existsSync(index) || src > statSync(index).mtimeMs) run('npm run build', 'Building the interface');
}

function findAppBrowser() {
  if (!isWin) return null;
  const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = pf.flatMap((p) => [join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), join(p, 'Google', 'Chrome', 'Application', 'chrome.exe')]);
  return candidates.find((c) => existsSync(c)) ?? null;
}

function open(url, { app = false, width = 380, height = 620 } = {}) {
  const browser = app ? findAppBrowser() : null;
  if (browser) {
    // A dedicated small window without browser chrome.
    spawn(browser, [`--app=${url}`, `--window-size=${width},${height}`], { detached: true, stdio: 'ignore' }).unref();
  } else if (isWin) {
    // explorer.exe hands URLs to the default browser without cmd.exe quoting pitfalls.
    spawn('explorer.exe', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  }
}

async function main() {
  if (args.has('--status')) {
    const s = await status();
    say(s ? `Host running (pid ${s.pid}) — world "${s.world?.name}", ${s.clients.length} viewers, ${base}` : 'Host is not running.');
    return;
  }
  if (args.has('--stop')) {
    if (!(await status())) return say('Host is not running.');
    await fetch(`${base}/api/admin/shutdown`, { method: 'POST' }).catch(() => {});
    for (let i = 0; i < 40 && (await status()); i++) await new Promise((r) => setTimeout(r, 250));
    return say('Host stopped. Your world is saved.');
  }

  let s = await status();
  if (!s) {
    ensureInstalled();
    mkdirSync(join(DATA, 'logs'), { recursive: true });
    const out = openSync(join(DATA, 'logs', 'supervisor.out.log'), 'a');
    say('Starting the world host in the background…');
    spawn(process.execPath, [join(ROOT, 'launcher', 'supervisor.mjs')], {
      cwd: ROOT, detached: true, windowsHide: true, stdio: ['ignore', out, out], env: process.env,
    }).unref();
    for (let i = 0; i < 240 && !(s = await status()); i++) await new Promise((r) => setTimeout(r, 250));
    if (!s) fail(`The host did not start. See ${join(DATA, 'logs', 'host.log')} for details.`);
    say(`Host running at ${base}. It keeps simulating after you close the browser; use "Stop AI World" to stop it.`);
  } else {
    say(`Host already running at ${base}.`);
  }
  if (args.has('--no-open')) return;
  if (args.has('--widget')) open(`${base}/widget`, { app: true, width: 380, height: 620 });
  else if (args.has('--dashboard')) open(`${base}/dashboard`);
  else open(base);
}

main().catch((e) => fail(String(e?.stack ?? e)));
