#!/usr/bin/env node
// macOS measurements of EDITOR_SPEC §13 (step 05), on the release `.app`.
//
//   node bench/measure-macos.mjs size
//   node bench/measure-macos.mjs startup <file.md> [--runs 6] [--until 'preview first paint'] [--timeout 60]
//   node bench/measure-macos.mjs typing  <file.md[:line]> [--keys 500] [--delay 0.06]
//   node bench/measure-macos.mjs forward [<file.md>] [--runs 10]
//     (`pome other.md` with the app running: the command's exit and the
//      forwarded tab's "request served" line, timed from the command's spawn)
//   node bench/measure-macos.mjs quickopen [<dir>] [--runs 5]
//     (`pome dir/` shows Quick Open on that root: the walk's first batch and
//      end, then a second window on the same root served from the cache)
//   node bench/measure-macos.mjs warm [<file.md>] [--runs 5]
//     (keep running: close the last window through the File menu, then
//      `pome file.md`; needs the Accessibility permission like `typing`)
//   node bench/measure-macos.mjs scroll  <file.md> [--pages 40] [--delay 0.05] [--view preview]
//     (Page Down then Page Up in the focused pane; frame times from the preview;
//      `--view split`: the editor scrolls and the preview follows, `sync ·` lines)
//
// Every run launches `pome.app/Contents/MacOS/pome <file>` with
// POME_DEBUG_PERF=1 and POME_INSTANCE=bench (its own single-instance socket:
// never forwarded to, nor killing, a pome the user has open) and reads the phases it
// writes to ~/Library/Application Support/dev.pome.app/logs/pome.log.
// `typing` sends real keystrokes through System Events: the terminal running
// it needs the Accessibility permission (System Settings → Privacy &
// Security → Accessibility). Build first: `npm run tauri build`.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// `POME_APP=/path/pome.app` measures another build (A/B runs).
const APP = process.env.POME_APP ?? join(ROOT, 'target/release/bundle/macos/pome.app');
const BIN = join(APP, 'Contents/MacOS/pome');
const LOG = join(homedir(), 'Library/Application Support/dev.pome.app/logs/pome.log');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.timeOrigin + performance.now();

function opt(args, name, dflt) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
}

function percentile(xs, p) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(Math.max(Math.ceil((p / 100) * s.length), 1), s.length) - 1];
}
const median = (xs) => percentile(xs, 50);
const ms = (x) => (x === undefined || Number.isNaN(x) ? '—' : `${x.toFixed(0)} ms`);

function logSize() {
  return existsSync(LOG) ? statSync(LOG).size : 0;
}

/** Log lines written since byte `from`: `{ at, what }`. */
function logLines(from) {
  if (!existsSync(LOG)) return [];
  return readFileSync(LOG)
    .subarray(from)
    .toString()
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [at, , what] = l.split('\t');
      return { at: Number(at), what };
    });
}

async function waitFor(from, pattern, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const l = logLines(from).find((x) => pattern.test(x.what));
    if (l) return l;
    await sleep(20);
  }
  throw new Error(`timeout waiting for "${pattern}" in ${LOG}`);
}

function webkitPids() {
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
function footprints(pids) {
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

const ENV = { ...process.env, POME_DEBUG_PERF: '1', POME_INSTANCE: 'bench' };
/** Apps started by this script (only these are ever killed). */
const started = new Set();

function quitAll() {
  for (const child of started) child.kill('SIGKILL');
  started.clear();
}

/** Launches pome on `file`; returns the child, the launch time and the log offset. */
async function launch(file, extra = []) {
  quitAll();
  await sleep(800);
  const webkitBefore = new Set(webkitPids());
  const from = logSize();
  const t0 = now();
  const child = spawn(BIN, [...extra, file], { env: ENV, stdio: 'ignore' });
  started.add(child);
  return { child, t0, from, webkitBefore };
}

const PHASES = [
  ['main', /^main( |$)/],
  ['window created (setup)', /^setup/],
  ['page load started', /^page load started/],
  ['frontend loaded', /^frontend loaded/],
  ['document received', /^document received/],
  ['editor created', /^editor created/],
  ['window shown', /^window shown/],
  ['editor first paint', /^editor first paint/],
  ['preview first paint', /^preview first paint/],
];

async function startup(args) {
  const file = resolve(args[0] ?? join(ROOT, 'bench/docs/mixed-2000.md'));
  const runs = Number(opt(args, 'runs', 6));
  // Paint never happens with the screen locked / display off: `--until render`.
  const until = new RegExp(`^${opt(args, 'until', 'preview first paint')}`);
  const timeout = Number(opt(args, 'timeout', 60)) * 1000;
  const rows = [];
  const mem = [];
  for (let r = 0; r < runs; r++) {
    const run = await launch(file);
    await waitFor(run.from, until, timeout);
    await sleep(3000); // settle before measuring memory
    const lines = logLines(run.from);
    const row = {};
    for (const [name, re] of PHASES) {
      const l = lines.find((x) => re.test(x.what));
      row[name] = l ? l.at - run.t0 : NaN;
    }
    const renders = lines.filter((x) => x.what.startsWith('render #')).map((x) => x.what);
    row.firstRender = renders[0];
    const pids = [run.child.pid, ...webkitPids().filter((p) => !run.webkitBefore.has(p))];
    const fp = footprints(pids);
    const total = Object.values(fp).reduce((a, b) => a + b, 0);
    mem.push({ total, fp });
    rows.push(row);
    console.log(
      `run ${r + 1}: editor first paint ${ms(row['editor first paint'])} · ` +
        `preview first paint ${ms(row['preview first paint'])} · memory ${(total / 2 ** 20).toFixed(0)} MiB`,
    );
    run.child.kill('SIGKILL');
  }
  console.log(`\nStartup of ${file} (ms from launch; run 1 = first launch, median of the others)`);
  for (const [name] of PHASES) {
    const rest = rows.slice(1).map((x) => x[name]);
    console.log(
      `  ${name.padEnd(24)} run 1 ${ms(rows[0][name]).padStart(8)} · median ${ms(median(rest)).padStart(8)}`,
    );
  }
  console.log(`  first render: ${rows.at(-1).firstRender}`);
  const last = mem.at(-1);
  console.log(
    `\nMemory (footprint, last run, 3 s after preview first paint): ${(last.total / 2 ** 20).toFixed(0)} MiB`,
  );
  for (const [k, v] of Object.entries(last.fp))
    console.log(`  ${k.padEnd(40)} ${(v / 2 ** 20).toFixed(1)} MiB`);
  console.log(`  median over runs: ${(median(mem.map((m) => m.total)) / 2 ** 20).toFixed(0)} MiB`);
}

async function forward(args) {
  const first = args[0]?.startsWith('--') ? undefined : args[0];
  const file = resolve(first ?? join(ROOT, 'bench/docs/mixed-2000.md'));
  const runs = Number(opt(args, 'runs', 10));
  const dir = join(dirname(file), 'forward');
  mkdirSync(dir, { recursive: true });
  const text = readFileSync(file);
  const run = await launch(file);
  await waitFor(run.from, /^preview first paint/, 60_000);
  await sleep(1500);
  const rows = [];
  for (let r = 0; r < runs; r++) {
    // A file of the same folder each time: a new tab in the same window.
    const other = join(dir, `fwd-${r}.md`);
    writeFileSync(other, text);
    const from = logSize();
    const t0 = now();
    const cmd = spawn(BIN, [other], { env: ENV, stdio: 'ignore' });
    const exited = await new Promise((res) => cmd.on('exit', (code) => res({ code, at: now() })));
    const served = await waitFor(from, /^request served \(\d+ tabs\)/, 10_000);
    const paint = await waitFor(from, /^preview first paint/, 10_000).catch(() => undefined);
    const row = {
      exit: exited.at - t0,
      tab: served.at - t0,
      preview: paint ? paint.at - t0 : NaN,
      code: exited.code,
    };
    rows.push(row);
    console.log(
      `run ${r + 1}: command exits ${ms(row.exit)} (code ${row.code}) · tab ready ${ms(row.tab)} · preview painted ${ms(row.preview)}`,
    );
    await sleep(700);
  }
  quitAll();
  rmSync(dir, { recursive: true, force: true });
  console.log(`\nForward to the running app (${runs} runs, medians from the command's spawn)`);
  for (const k of ['exit', 'tab', 'preview'])
    console.log(
      `  ${k.padEnd(8)} median ${ms(median(rows.map((x) => x[k]))).padStart(7)} · max ${ms(Math.max(...rows.map((x) => x[k]))).padStart(7)}`,
    );
}

function osascript(script) {
  return execFileSync('osascript', ['-e', script], { encoding: 'utf8' });
}

async function typing(args) {
  const target = args[0] ?? `${join(ROOT, 'bench/docs/mixed-2000.md')}:1000`;
  const keys = Number(opt(args, 'keys', 500));
  const delay = Number(opt(args, 'delay', 0.06));
  const run = await launch(resolve(target));
  await waitFor(run.from, /^preview first paint/, 60_000);
  await sleep(1000);
  osascript(
    `tell application "System Events" to set frontmost of (first process whose unix id is ${run.child.pid}) to true`,
  );
  await sleep(500);
  // Words of 5 letters and a space; every 60 keys a newline.
  osascript(`tell application "System Events"
  repeat with i from 1 to ${keys}
    if i mod 60 = 0 then
      key code 36
    else if i mod 6 = 0 then
      keystroke " "
    else
      keystroke "e"
    end if
    delay ${delay}
  end repeat
end tell`);
  await waitFor(run.from, new RegExp(`^keys n=${keys}`), 10_000).catch(() => {});
  await sleep(1500); // last render
  const lines = logLines(run.from);
  run.child.kill('SIGKILL');
  const keyLines = lines.filter((x) => x.what.startsWith('keys n='));
  console.log(
    `Typing ${keys} keys in ${target} (one every ${delay * 1000} ms + AppleScript overhead)`,
  );
  console.log(
    `  ${keyLines.at(-1)?.what ?? 'no key summary in the log (Accessibility permission?)'}`,
  );
  const renders = lines
    .filter((x) => x.what.startsWith('render #'))
    .map((x) => {
      const n = (k) => Number(x.what.match(new RegExp(`${k} ([\\d.]+) ms`))?.[1]);
      return { rust: n('rust'), ipc: n('ipc'), roundTrip: n('round trip'), apply: n('apply') };
    })
    .slice(1); // the first one is the startup render
  if (renders.length) {
    const col = (f) => {
      const xs = renders.map(f);
      return `p50 ${percentile(xs, 50).toFixed(1)} · p95 ${percentile(xs, 95).toFixed(1)} · max ${percentile(xs, 100).toFixed(1)} ms`;
    };
    console.log(`  renders while typing: ${renders.length}`);
    console.log(`    rust render          ${col((r) => r.rust)}`);
    console.log(`    ipc (+ JSON decode)  ${col((r) => r.ipc)}`);
    console.log(`    apply (diff + DOM)   ${col((r) => r.apply)}`);
    console.log(`    render + ipc + apply ${col((r) => r.roundTrip + r.apply)}`);
  }
  // Highlighting batches (step 12), after the startup one.
  const hl = lines
    .filter((x) => x.what.startsWith('highlight · '))
    .map((x) => x.what.match(/(\d+) blocks in ([\d.]+) ms · (\d+) from cache/))
    .filter(Boolean)
    .map((m) => ({ blocks: Number(m[1]), ms: Number(m[2]), cached: Number(m[3]) }));
  if (hl.length) {
    const [first, ...rest] = hl;
    const sum = (f) => rest.reduce((a, h) => a + f(h), 0);
    const p = (f) => (rest.length ? `p95 ${percentile(rest.map(f), 95).toFixed(1)}` : '—');
    console.log(`  highlight at startup: ${first.blocks} blocks in ${first.ms.toFixed(1)} ms`);
    console.log(
      `  highlight while typing: ${rest.length} batches · ${sum((h) => h.blocks)} blocks ` +
        `(${p((h) => h.blocks)} per batch) · ${sum((h) => h.cached)} from cache · ms ${p((h) => h.ms)}`,
    );
  }
}

async function scroll(args) {
  const file = resolve(args[0] ?? join(ROOT, 'bench/docs/blocks-5000.md'));
  const pages = Number(opt(args, 'pages', 40));
  const delay = Number(opt(args, 'delay', 0.05));
  const view = opt(args, 'view', 'preview');
  const run = await launch(file, ['--view', view]);
  await waitFor(run.from, /^preview first paint/, 60_000);
  await sleep(1500);
  osascript(
    `tell application "System Events" to set frontmost of (first process whose unix id is ${run.child.pid}) to true`,
  );
  await sleep(500);
  // Page Down (121) then Page Up (116), one gesture each way.
  for (const code of [121, 116]) {
    osascript(`tell application "System Events"
  repeat ${pages} times
    key code ${code}
    delay ${delay}
  end repeat
end tell`);
    await sleep(1200);
  }
  const lines = logLines(run.from);
  run.child.kill('SIGKILL');
  console.log(
    `Scrolling ${file} (${view}): ${pages} pages down, then up (every ${delay * 1000} ms)`,
  );
  for (const l of lines.filter((x) => /^(scroll ·|sync ·|minimap ·|render #1 ·)/.test(x.what)))
    console.log(`  ${l.what}`);
}

async function quickopen(args) {
  const first = args[0]?.startsWith('--') ? undefined : args[0];
  const dir = resolve(first ?? join(ROOT, 'bench/tree.noindex'));
  const runs = Number(opt(args, 'runs', 5));
  const rows = [];
  for (let r = 0; r < runs; r++) {
    const run = await launch(dir);
    const walk = await waitFor(run.from, /^quick open walk ·/, 60_000);
    const firstFiles = await waitFor(run.from, /^quick open · first files/, 10_000);
    const all = await waitFor(run.from, /^quick open · \d+ files/, 60_000);
    // A second window on the same root: the list comes from the cache.
    const from2 = logSize();
    const cmd = spawn(BIN, [dir], { env: ENV, stdio: 'ignore' });
    await new Promise((res) => cmd.on('exit', res));
    const cached = await waitFor(from2, /^quick open · \d+ files/, 60_000);
    const row = {
      walk: walk.what,
      first: Number(/(\d+) ms/.exec(firstFiles.what)?.[1]),
      all: Number(/files (\d+) ms/.exec(all.what)?.[1]),
      cached: Number(/files (\d+) ms/.exec(cached.what)?.[1]),
    };
    rows.push(row);
    console.log(
      `run ${r + 1}: ${row.walk} | window: first files ${ms(row.first)}, all ${ms(row.all)} | cached window: all ${ms(row.cached)}`,
    );
    run.child.kill('SIGKILL');
  }
  console.log(`\nQuick Open on ${dir} (medians, ms from the Quick Open command in the window)`);
  for (const k of ['first', 'all', 'cached'])
    console.log(`  ${k.padEnd(7)} median ${ms(median(rows.map((x) => x[k]))).padStart(7)}`);
}

async function warm(args) {
  const first = args[0]?.startsWith('--') ? undefined : args[0];
  const file = resolve(first ?? join(ROOT, 'bench/docs/mixed-2000.md'));
  const runs = Number(opt(args, 'runs', 5));
  const run = await launch(file);
  await waitFor(run.from, /^preview first paint/, 60_000);
  const pid = run.child.pid;
  const closeWindow = () =>
    osascript(
      `tell application "System Events" to tell (first process whose unix id is ${pid}) to ` +
        'click menu item "Close Window" of menu "File" of menu bar 1',
    );
  const rows = [];
  for (let r = 0; r < runs; r++) {
    await sleep(1000);
    const closed = logSize();
    closeWindow();
    await waitFor(closed, /^last window closed: keep running/, 10_000);
    await sleep(1000);
    const from = logSize();
    const t0 = now();
    const cmd = spawn(BIN, [file], { env: ENV, stdio: 'ignore' });
    const exited = await new Promise((res) => cmd.on('exit', () => res(now())));
    const paint = await waitFor(from, /^editor first paint/, 20_000);
    const preview = await waitFor(from, /^preview first paint/, 20_000).catch(() => undefined);
    const row = {
      exit: exited - t0,
      editor: paint.at - t0,
      preview: preview ? preview.at - t0 : NaN,
    };
    rows.push(row);
    console.log(
      `run ${r + 1}: command exits ${ms(row.exit)} · editor first paint ${ms(row.editor)} · preview ${ms(row.preview)}`,
    );
  }
  quitAll();
  console.log(`\nWarm start after the last window closed (${runs} runs, from the command's spawn)`);
  for (const k of ['exit', 'editor', 'preview'])
    console.log(`  ${k.padEnd(8)} median ${ms(median(rows.map((x) => x[k]))).padStart(7)}`);
}

function size() {
  const kib = Number(execFileSync('du', ['-sk', APP], { encoding: 'utf8' }).split('\t')[0]);
  const bin = statSync(BIN).size;
  console.log(
    `pome.app: ${(kib / 1024).toFixed(2)} MiB on disk (binary ${(bin / 2 ** 20).toFixed(2)} MiB)`,
  );
}

const [cmd, ...rest] = process.argv.slice(2);
if (!existsSync(BIN)) {
  console.error(`${BIN} not found: run \`npm run tauri build\` first`);
  process.exit(1);
}
const commands = { size, startup, typing, scroll, forward, quickopen, warm };
if (!commands[cmd]) {
  console.error(
    'usage: node bench/measure-macos.mjs size | startup <file> [--runs N] | forward [<file>] [--runs N] | typing <file[:line]> [--keys N] | scroll <file> | quickopen [<dir>] | warm [<file>]',
  );
  process.exit(2);
}
await commands[cmd](rest);
