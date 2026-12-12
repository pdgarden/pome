#!/usr/bin/env node
// Long-session memory check (EDITOR_SPEC §13 "no growth over a long editing
// session"), macOS, local: a 2 000-line document and a second tab, typing,
// scrolling and switching views / tabs for `--minutes` (default 10), the
// footprint of the app and its WebKit processes sampled every 30 s.
//
//   npm run e2e:memory [-- --minutes 10 --every 30]
//   bisecting a growth: --actions type,scroll,views,tabs,split-editor,split-preview
//                       --settings '{"preview.minimap": false}'   --no-reclaim
//   the Rich view (RICH_SPEC §10, step 34): --view rich (typing and the view
//   round in Rich instead of Split; default --view split)
//
// Same isolation and permission as `npm run e2e` (own instance, temporary
// HOME, Accessibility for System Events). Prints the samples, the growth
// between the first and the last third of the session, and the leak figure:
// the footprint after WebKit reclaims memory, at the start and at the end.
//
// WebKit keeps garbage and freed memory until the system asks for it back:
// the plain footprint climbs during heavy use (+300 MiB in 10 min) and is
// returned on memory pressure. The script posts `org.WebKit.lowMemory`
// (what WebKit does on memory pressure: GC, caches dropped) before the
// first and after the last sample; every WebKit process on the machine gets
// it (Safari drops some caches: harmless). `--no-reclaim` skips it.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  canSendKeys,
  screenLocked,
  configDir,
  footprints,
  frontmost,
  KEY,
  keyCode,
  keystroke,
  median,
  Pome,
  requireApp,
  ROOT,
  sleep,
  webkitPids,
} from './lib/macos.mjs';

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : dflt;
};
const minutes = opt('minutes', 10);
const every = opt('every', 30);
const reclaimOn = !args.includes('--no-reclaim');
const ai = args.indexOf('--actions');
const actions = new Set((ai >= 0 ? args[ai + 1] : 'type,scroll,views,tabs').split(','));
const vi = args.indexOf('--view');
const rich = vi >= 0 && args[vi + 1] === 'rich';
/** The working view: Split (`Cmd+3`), or Rich (`Cmd+5`). */
const workDigit = rich ? 5 : 3;

requireApp();
if (screenLocked()) {
  console.error('The screen is locked: unlock it first (keys would go to the lock screen).');
  process.exit(1);
}
if (!canSendKeys()) {
  console.error('System Events refused: give this terminal the Accessibility permission.');
  process.exit(1);
}

const root = mkdtempSync(join(tmpdir(), 'pome-memory-'));
const home = join(root, 'home');
mkdirSync(configDir(home), { recursive: true });
const si = args.indexOf('--settings');
const extra = si >= 0 ? JSON.parse(args[si + 1]) : {};
writeFileSync(
  join(configDir(home), 'settings.json'),
  JSON.stringify({
    defaultView: rich ? 'rich' : 'split',
    ...(rich ? { 'rich.enabled': true } : {}),
    ...extra,
  }) + '\n',
);
// The script's digit keys (`Cmd+2` Editor, `Cmd+3` Split, `Cmd+4` Preview,
// `Cmd+5` Rich): no view has a default digit key (P1: the tab / window keys).
writeFileSync(
  join(configDir(home), 'keybindings.json'),
  JSON.stringify([
    { key: 'cmd+2', command: 'view.editor' },
    { key: 'cmd+3', command: 'view.split' },
    { key: 'cmd+4', command: 'view.preview' },
    { key: 'cmd+5', command: 'view.rich' },
  ]) + '\n',
);
const docs = join(root, 'docs');
mkdirSync(docs);
const main = join(docs, 'mixed-2000.md');
const other = join(docs, 'rich-2000.md');
copyFileSync(join(ROOT, 'bench/docs/mixed-2000.md'), main);
copyFileSync(join(ROOT, 'bench/docs/rich-2000.md'), other);

const pome = new Pome({ instance: `memory-${process.pid}`, home });
const before = new Set(webkitPids());
const run = pome.launch([main]);
await pome.log.waitFor(run.from, rich ? /^rich render/ : /^preview first paint/, 30_000);
await pome.command([other]);
await pome.log.waitFor(run.from, /^request served/, 10_000);
await sleep(2000);
const pids = () => [run.child.pid, ...webkitPids().filter((p) => !before.has(p))];
const MiB = (b) => b / 2 ** 20;
const total = () => MiB(Object.values(footprints(pids())).reduce((a, b) => a + b, 0));
const breakdown = () =>
  Object.entries(footprints(pids()))
    .map(([k, b]) => `${k} ${MiB(b).toFixed(0)}`)
    .join(' · ');

/** One round of use (~10 s): type and delete, scroll, switch views and tabs. */
async function round(i) {
  frontmost(run.child.pid);
  await sleep(200);
  if (actions.has('type')) {
    keyCode(KEY.digit[workDigit], ['command']); // Split / Rich
    keystroke('memory check words ');
    await sleep(300);
    for (let k = 0; k < 19; k++) keyCode(51); // Backspace
  }
  if (actions.has('scroll')) {
    for (let k = 0; k < 5; k++) {
      keyCode(i % 2 ? KEY.pageUp : KEY.pageDown);
      await sleep(80);
    }
  }
  if (actions.has('views')) {
    keyCode(KEY.digit[4], ['command']); // Preview
    await sleep(700);
    keyCode(KEY.digit[2], ['command']); // Editor
    await sleep(500);
    keyCode(KEY.digit[workDigit], ['command']); // Split / Rich
    await sleep(700);
  }
  if (actions.has('split-editor')) {
    keyCode(KEY.digit[2], ['command']); // Editor
    await sleep(700);
    keyCode(KEY.digit[3], ['command']); // Split
    await sleep(700);
  }
  if (actions.has('split-preview')) {
    keyCode(KEY.digit[4], ['command']); // Preview
    await sleep(700);
    keyCode(KEY.digit[3], ['command']); // Split
    await sleep(700);
  }
  if (actions.has('tabs')) {
    keyCode(KEY.pageDown, ['control']); // next tab
    await sleep(1500);
    keyCode(KEY.pageDown, ['control']);
    await sleep(1000);
  } else {
    await sleep(1000);
  }
}

/** Footprint after WebKit gave back what it can (GC, caches, free pages). */
async function reclaimed() {
  if (!reclaimOn) return null;
  execFileSync('notifyutil', ['-p', 'org.WebKit.lowMemory']);
  await sleep(5000);
  return total();
}

// Warm-up: both tabs' previews built, every view drawn once, before the base.
for (let i = 0; i < 3; i++) await round(i);
const base = await reclaimed();
const samples = [{ t: 0, mib: total() }];
console.log(`t 0 s: ${samples[0].mib.toFixed(0)} MiB (${breakdown()})`);
const start = Date.now();
let next = every * 1000;
for (let i = 0; Date.now() - start < minutes * 60_000; i++) {
  await round(i);
  if (Date.now() - start >= next) {
    const s = { t: Math.round((Date.now() - start) / 1000), mib: total() };
    samples.push(s);
    console.log(`t ${s.t} s: ${s.mib.toFixed(0)} MiB`);
    next += every * 1000;
  }
}
const end = await reclaimed();
console.log(`processes at the end: ${breakdown()}`);
await pome.killAll();
rmSync(root, { recursive: true, force: true });

const third = Math.max(1, Math.floor(samples.length / 3));
const first = median(samples.slice(0, third).map((s) => s.mib));
const last = median(samples.slice(-third).map((s) => s.mib));
const max = Math.max(...samples.map((s) => s.mib));
console.log(
  `\n${minutes} min, ${samples.length} samples: first third median ${first.toFixed(0)} MiB · ` +
    `last third ${last.toFixed(0)} MiB · growth ${(last - first).toFixed(0)} MiB · max ${max.toFixed(0)} MiB`,
);
if (base !== null && end !== null)
  console.log(
    `after reclaim (org.WebKit.lowMemory): start ${base.toFixed(0)} MiB · end ${end.toFixed(0)} MiB · ` +
      `retained growth ${(end - base).toFixed(0)} MiB`,
  );
