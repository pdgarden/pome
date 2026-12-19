// Helpers to drive the release `pome.app` on macOS, shared by the E2E
// scenarios (`e2e/macos/`) and the measurements (`bench/measure-macos.mjs`):
// launch with its own single-instance socket, read the `debug.perf` log,
// send keys through System Events to one process (by PID), sample memory.
//
// Keys: System Events types into the frontmost app, so every helper first
// brings the target PID to the front (the owner's own pome may be open).
// Text goes through `keystroke` (the character, any layout); shortcuts use
// `key code` (the physical key) for digits / named keys, or letters, which
// are layout-proof enough (`keystroke "s" using command down`).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/** `POME_APP=/path/pome.app` drives another build (A/B runs). */
export const APP = process.env.POME_APP ?? join(ROOT, 'target/release/bundle/macos/pome.app');
export const BIN = join(APP, 'Contents/MacOS/pome');

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const now = () => performance.timeOrigin + performance.now();

export function percentile(xs, p) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(Math.max(Math.ceil((p / 100) * s.length), 1), s.length) - 1];
}
export const median = (xs) => percentile(xs, 50);
export const ms = (x) => (x === undefined || Number.isNaN(x) ? '—' : `${x.toFixed(0)} ms`);

/** The app's data folder for a `HOME` (logs, state, crash backups). */
export const dataDir = (home) => join(home, 'Library/Application Support/dev.pome.app');
/** The app's config folder for a `HOME` (`settings.json`, `keybindings.json`). */
export const configDir = (home) => join(home, 'Library/Application Support/pome');

/** The `debug.perf` log of one `HOME`: `epoch ms \t +ms \t what` lines. */
export class PerfLog {
  constructor(home) {
    this.path = join(dataDir(home), 'logs/pome.log');
  }

  size() {
    return existsSync(this.path) ? statSync(this.path).size : 0;
  }

  /** Lines written since byte `from`: `{ at, what }`. */
  lines(from = 0) {
    if (!existsSync(this.path)) return [];
    return readFileSync(this.path)
      .subarray(from)
      .toString()
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [at, , what] = l.split('\t');
        return { at: Number(at), what };
      });
  }

  async waitFor(from, pattern, timeoutMs = 10_000) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const l = this.lines(from).find((x) => pattern.test(x.what));
      if (l) return l;
      await sleep(20);
    }
    throw new Error(`timeout waiting for ${pattern} in ${this.path}`);
  }
}

export function osascript(script) {
  return execFileSync('osascript', ['-e', script], { encoding: 'utf8' });
}

/** Brings the process `pid` to the front (keys go to the frontmost app). */
export function frontmost(pid) {
  osascript(
    `tell application "System Events" to set frontmost of (first process whose unix id is ${pid}) to true`,
  );
}

const using = (mods) => (mods.length ? ` using {${mods.map((m) => `${m} down`).join(', ')}}` : '');
const quote = (text) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** Types `text` (characters: layout-proof), or a letter shortcut with `mods`. */
export function keystroke(text, mods = []) {
  osascript(`tell application "System Events" to keystroke ${quote(text)}${using(mods)}`);
}

/** Presses a physical key (`key code`); `mods` from `command shift option control`. */
export function keyCode(code, mods = []) {
  osascript(`tell application "System Events" to key code ${code}${using(mods)}`);
}

/** macOS virtual key codes (physical keys, layout-independent). */
export const KEY = {
  return: 36,
  tab: 48,
  escape: 53,
  pageUp: 116,
  pageDown: 121,
  home: 115,
  end: 119,
  up: 126,
  down: 125,
  right: 124,
  digit: [29, 18, 19, 20, 21, 23, 22, 26, 28, 25],
};

/** The keyboard layout selected in macOS (`French`, `U.S.`…), or `undefined`. */
export function keyboardLayout() {
  try {
    const txt = execFileSync(
      'defaults',
      ['read', 'com.apple.HIToolbox', 'AppleSelectedInputSources'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    return /"KeyboardLayout Name" = "?([^";]+)"?;/.exec(txt)?.[1];
  } catch {
    return undefined;
  }
}

/**
 * Whether the screen is locked (or the session not on the console): keys
 * would go to the lock screen and nothing paints, so scripts must not run.
 */
export function screenLocked() {
  try {
    const txt = execFileSync('ioreg', ['-n', 'Root', '-d1'], { encoding: 'utf8' });
    return /"CGSSessionScreenIsLocked"=Yes/.test(txt) || /"IOConsoleLocked"=Yes/.test(txt);
  } catch {
    return false;
  }
}

/** Whether System Events may send keys (Accessibility permission of the terminal). */
export function canSendKeys() {
  try {
    osascript('tell application "System Events" to get name of first process');
    return true;
  } catch {
    return false;
  }
}

export function webkitPids() {
  try {
    return execFileSync('pgrep', ['-f', 'com.apple.WebKit'], { encoding: 'utf8' })
      .split('\n')
      .filter(Boolean)
      .map(Number);
  } catch {
    return [];
  }
}

/** Physical footprint (bytes) of each pid, as Activity Monitor's "Memory". */
export function footprints(pids) {
  const out = {};
  for (const pid of pids) {
    try {
      const txt = execFileSync('footprint', ['-p', String(pid), '-f', 'bytes', '--noCategories'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const m = txt.match(/Footprint:\s*(\d+)\s*B/);
      const name = execFileSync('ps', ['-o', 'comm=', '-p', String(pid)], { encoding: 'utf8' })
        .trim()
        .split('/')
        .pop();
      if (m) out[`${name} (${pid})`] = Number(m[1]);
    } catch {
      // process gone
    }
  }
  return out;
}

/**
 * One app instance setup: its single-instance socket (`POME_INSTANCE`, so
 * nothing is forwarded to, or killed in, a pome the user has open), its
 * `HOME` (state, settings, logs, backups; default: the user's), and the
 * apps it started (only these are ever killed).
 */
export class Pome {
  constructor({ instance, home = process.env.HOME, env = {} }) {
    this.home = home;
    this.env = {
      ...process.env,
      HOME: home,
      POME_DEBUG_PERF: '1',
      POME_INSTANCE: instance,
      ...env,
    };
    this.log = new PerfLog(home);
    this.started = new Set();
  }

  /**
   * Starts the app (`args`: files, folders, flags; `cwd`: `/` = as from the
   * Dock); returns `{ child, t0, from }`.
   */
  launch(args = [], cwd = process.cwd()) {
    const from = this.log.size();
    const t0 = now();
    const child = spawn(BIN, args, { env: this.env, stdio: 'ignore', cwd });
    this.started.add(child);
    child.on('exit', () => this.started.delete(child));
    return { child, t0, from };
  }

  /** `pome args…` as a command (forwarded to the running app); resolves `{ code, at }`. */
  command(args) {
    const cmd = spawn(BIN, args, { env: this.env, stdio: 'ignore' });
    return new Promise((res) => cmd.on('exit', (code) => res({ code, at: now() })));
  }

  /** SIGKILL every app this instance started (a "crash": backups stay). */
  async killAll() {
    const children = [...this.started];
    for (const child of children) child.kill('SIGKILL');
    await Promise.all(
      children.map((c) =>
        c.exitCode !== null || c.signalCode ? null : new Promise((r) => c.on('exit', r)),
      ),
    );
    this.started.clear();
  }
}

export function requireApp() {
  if (!existsSync(BIN)) {
    console.error(`${BIN} not found: run \`npm run tauri build\` first`);
    process.exit(1);
  }
}
