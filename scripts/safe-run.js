#!/usr/bin/env node
// safe-run.js: runs one heavy check (typecheck, tests, lint, build) the safe way on a machine with little free RAM.
// Works on Windows, macOS and Linux.
// - Only one safe-run at a time (lock file). A second call refuses to start (exit 3).
// - Start wait: waits up to --wait-sec (default 300) until free RAM reaches --start-free-mb (default 1500).
//   If RAM stays low, it refuses (exit 4) and does not start, so a check is not stopped in the middle.
// - Node heap cap (NODE_OPTIONS=--max-old-space-size=<--cap-mb>, default 1536) and low CPU priority.
// - Watchdog: stops the check and every process it started if free RAM drops below --min-free-mb (default 600), exit 5.
// - The full output goes to a log file. It prints the time, the exit code, the last lines and the log path.
//
// Usage:
//   node safe-run.js [--cwd <dir>] [--cap-mb N] [--min-free-mb N] [--start-free-mb N] [--wait-sec N] [--name <name>] -- <command>
// Examples:
//   node safe-run.js --cwd api --cap-mb 1024 --name jest-orders -- npx jest -w 1 src/orders/orders.service.spec.ts
//   node safe-run.js --cwd web --name tsc -- "npx tsc --noEmit -p tsconfig.app.json"
const { spawn, execSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const argv = process.argv.slice(2);
const sep = argv.indexOf('--');
if (sep < 0 || sep === argv.length - 1) {
  console.log('usage: node safe-run.js [--cwd <dir>] [--cap-mb N] [--min-free-mb N] [--start-free-mb N] [--wait-sec N] [--name <name>] -- <command>');
  process.exit(2);
}
const opts = { cwd: '.', 'cap-mb': 1536, 'min-free-mb': 600, 'start-free-mb': 1500, 'wait-sec': 300, name: 'check' };
for (let i = 0; i < sep; i += 2) {
  const key = argv[i].replace(/^--/, '');
  if (!(key in opts) || i + 1 >= sep) {
    console.log(`unknown or incomplete option: ${argv[i]}`);
    process.exit(2);
  }
  opts[key] = typeof opts[key] === 'number' ? Number(argv[i + 1]) : argv[i + 1];
}
// One argument after "--" is the whole command, run as written. Several arguments are quoted again, so an argument
// with spaces or quotes stays one argument.
const quote = (a) =>
  /^[\w@%+=:,./\\-]+$/.test(a) ? a : process.platform === 'win32' ? `"${a.replace(/"/g, '\\"')}"` : `'${a.replace(/'/g, `'\\''`)}'`;
const rest = argv.slice(sep + 1);
const command = rest.length === 1 ? rest[0] : rest.map(quote).join(' ');
const workDir = path.resolve(opts.cwd);
const tmp = path.join(os.tmpdir(), 'quelto-safe-run');
fs.mkdirSync(tmp, { recursive: true });
const lock = path.join(tmp, 'running.lock');

// Free RAM in MB. os.freemem() is right on Windows; Linux and macOS keep reusable cache outside "free".
function freeMB() {
  try {
    if (process.platform === 'linux') {
      const m = fs.readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s+(\d+)/);
      if (m) return Number(m[1]) / 1024;
    }
    if (process.platform === 'darwin') {
      const out = execSync('vm_stat', { encoding: 'utf8' });
      const page = Number((out.match(/page size of (\d+)/) || [])[1] || 4096);
      const pages = (name) => Number((out.match(new RegExp(`${name}:\\s+(\\d+)`)) || [])[1] || 0);
      return ((pages('Pages free') + pages('Pages inactive') + pages('Pages speculative') + pages('Pages purgeable')) * page) / 1048576;
    }
  } catch {}
  return os.freemem() / 1048576;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

(async () => {
  // One check at a time.
  if (fs.existsSync(lock)) {
    const holder = Number(fs.readFileSync(lock, 'utf8').trim());
    if (holder && alive(holder)) {
      console.log(`REFUSED: another safe-run check is running (pid ${holder}). Wait for it to finish.`);
      process.exit(3);
    }
  }
  fs.writeFileSync(lock, String(process.pid));
  const release = () => {
    try {
      if (fs.readFileSync(lock, 'utf8').trim() === String(process.pid)) fs.unlinkSync(lock);
    } catch {}
  };
  process.on('exit', release);

  // Start wait: do not start a check on low RAM.
  let waited = 0;
  let free = freeMB();
  while (free < opts['start-free-mb'] && waited < opts['wait-sec']) {
    await sleep(5000);
    waited += 5;
    free = freeMB();
  }
  if (free < opts['start-free-mb']) {
    console.log(`REFUSED: free RAM ${Math.round(free)} MB is below the start level ${opts['start-free-mb']} MB after ${waited} s. Close an app or wait, then run again.`);
    process.exit(4);
  }
  if (waited > 0) console.log(`waited ${waited} s for free RAM (now ${Math.round(free)} MB)`);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const logPath = path.join(tmp, `${opts.name.replace(/[^\w.-]/g, '-')}-${stamp}.log`);
  const logFd = fs.openSync(logPath, 'w');
  const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --max-old-space-size=${opts['cap-mb']}`.trim() };
  const t0 = Date.now();
  const child = spawn(command, { cwd: workDir, env, shell: true, stdio: ['ignore', logFd, logFd], detached: process.platform !== 'win32', windowsHide: true });
  try {
    os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {}

  let minFree = Infinity;
  let killed = false;
  const watchdog = setInterval(() => {
    const now = freeMB();
    minFree = Math.min(minFree, now);
    if (now < opts['min-free-mb'] && !killed) {
      killed = true;
      // Stop the check and every process it started.
      if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']);
      else {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {}
      }
    }
  }, 2000);

  const code = await new Promise((resolve) => child.on('close', (c) => resolve(c)));
  clearInterval(watchdog);
  fs.closeSync(logFd);

  const seconds = Math.round((Date.now() - t0) / 1000);
  const log = fs.readFileSync(logPath, 'utf8');
  const tail = log.trimEnd().split('\n').slice(-10).join('\n');
  console.log(`min free RAM MB: ${minFree === Infinity ? Math.round(freeMB()) : Math.round(minFree)} | seconds: ${seconds} | exit: ${killed ? 'stopped by watchdog' : code}`);
  if (/heap out of memory/i.test(log)) console.log('WARNING: heap out of memory. The result is not valid. Raise --cap-mb if free RAM allows.');
  if (tail) console.log(`--- last lines ---\n${tail}`);
  console.log(`log: ${logPath}`);
  process.exit(killed ? 5 : code ?? 1);
})();
