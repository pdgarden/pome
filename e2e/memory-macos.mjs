#!/usr/bin/env node
// Long-session memory check (EDITOR_SPEC §13 "no growth over a long editing
// session"), macOS, local: a 2 000-line document and a second tab, typing,
// scrolling and switching views / tabs for `--minutes` (default 10), the
// footprint of the app and its WebKit processes sampled every 30 s.
//
//   npm run e2e:memory [-- --minutes 10 --every 30]
//
// Same isolation and permission as `npm run e2e` (own instance, temporary
// HOME, Accessibility for System Events). Prints the samples and the growth
// between the first and the last third of the session.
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
writeFileSync(join(configDir(home), 'settings.json'), '{ "defaultView": "split" }\n');
const docs = join(root, 'docs');
mkdirSync(docs);
const main = join(docs, 'mixed-2000.md');
const other = join(docs, 'rich-2000.md');
copyFileSync(join(ROOT, 'bench/docs/mixed-2000.md'), main);
copyFileSync(join(ROOT, 'bench/docs/rich-2000.md'), other);

const pome = new Pome({ instance: `memory-${process.pid}`, home });
const before = new Set(webkitPids());
const run = pome.launch([main]);
await pome.log.waitFor(run.from, /^preview first paint/, 30_000);
await pome.command([other]);
await pome.log.waitFor(run.from, /^request served/, 10_000);
await sleep(2000);
const pids = () => [run.child.pid, ...webkitPids().filter((p) => !before.has(p))];
const MiB = (b) => b / 2 ** 20;
const total = () => MiB(Object.values(footprints(pids())).reduce((a, b) => a + b, 0));

/** One round of use (~10 s): type and delete, scroll, switch views and tabs. */
async function round(i) {
  frontmost(run.child.pid);
  await sleep(200);
  keyCode(KEY.digit[3], ['command']); // Split
  keystroke('memory check words ');
  await sleep(300);
  for (let k = 0; k < 19; k++) keyCode(51); // Backspace
  for (let k = 0; k < 5; k++) {
    keyCode(i % 2 ? KEY.pageUp : KEY.pageDown);
    await sleep(80);
  }
  keyCode(KEY.digit[4], ['command']); // Preview
  await sleep(700);
  keyCode(KEY.digit[2], ['command']); // Editor
  await sleep(500);
  keyCode(KEY.digit[3], ['command']); // Split
  await sleep(700);
  keyCode(KEY.pageDown, ['control']); // next tab
  await sleep(1500);
  keyCode(KEY.pageDown, ['control']);
  await sleep(1000);
}

const samples = [{ t: 0, mib: total() }];
console.log(`t 0 s: ${samples[0].mib.toFixed(0)} MiB`);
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
