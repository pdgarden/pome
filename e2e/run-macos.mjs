#!/usr/bin/env node
// End-to-end scenarios on the release `pome.app` (EDITOR_SPEC §13.4), macOS,
// local only (System Events needs a logged-in GUI session with permissions;
// not run in CI).
//
//   npm run e2e                 every scenario
//   npm run e2e -- tabs views   only these (names: e2e/macos/*.mjs)
//
// Build first: `npm run tauri build`. The terminal running this needs the
// Accessibility permission (System Settings → Privacy & Security →
// Accessibility): keys are sent through System Events. Keep hands off the
// keyboard while it runs (~1–2 min): each scenario brings its window to the
// front.
//
// Isolation: every run uses its own single-instance socket (`POME_INSTANCE`)
// and a temporary `HOME` (settings, state, crash backups, logs) and folder
// of documents, removed at the end: a pome you have open, its files and
// its state are never touched.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canSendKeys, screenLocked, configDir, Pome, requireApp, sleep } from './lib/macos.mjs';
import { context } from './lib/scenario.mjs';

const ORDER = [
  'open-save',
  'views',
  'outline',
  'scroll-sync',
  'external-change',
  'crash-backup',
  'tabs',
  'finder',
  'finder-keys',
  'finder-create',
  'finder-current',
  'dock-launch',
  'recent-folders',
  'layout-keys',
  'theme',
  'settings-edit',
  'settings-change',
  'settings-modified',
  'settings-defaults',
  'settings-toggles',
  'rich-views',
  'rich-edit',
  'rich-link',
];

requireApp();
if (screenLocked()) {
  console.error('The screen is locked: unlock it first (keys would go to the lock screen).');
  process.exit(1);
}
if (!canSendKeys()) {
  console.error(
    'System Events refused: give this terminal the Accessibility permission ' +
      '(System Settings → Privacy & Security → Accessibility), then run again.',
  );
  process.exit(1);
}

const wanted = process.argv.slice(2);
const available = readdirSync(new URL('./macos/', import.meta.url)).map((f) =>
  f.replace(/\.mjs$/, ''),
);
const names = (wanted.length ? wanted : ORDER).filter((n) => {
  if (available.includes(n)) return true;
  console.error(`unknown scenario "${n}" (${available.join(', ')})`);
  process.exit(2);
});

const root = mkdtempSync(join(tmpdir(), 'pome-e2e-'));
const home = join(root, 'home');
mkdirSync(configDir(home), { recursive: true });
// Fixed settings: Split whatever the window width, no session-dependent view.
writeFileSync(join(configDir(home), 'settings.json'), '{ "defaultView": "split" }\n');
const pome = new Pome({ instance: `e2e-${process.pid}`, home });

const results = [];
const t0 = Date.now();
for (const name of names) {
  if (screenLocked()) {
    console.error('The screen got locked: stopping.');
    break;
  }
  const { default: scenario } = await import(`./macos/${name}.mjs`);
  const dir = join(root, name);
  mkdirSync(dir);
  const started = Date.now();
  let error;
  try {
    await scenario(context(pome, dir));
  } catch (e) {
    error = e;
  } finally {
    await pome.killAll();
    await sleep(300);
  }
  const s = ((Date.now() - started) / 1000).toFixed(1);
  results.push({
    name,
    ok: !error,
    s,
    why: error?.skip ? `skipped: ${error.message}` : error?.message,
  });
  console.log(
    `${error ? (error.skip ? '–' : '✗') : '✓'} ${name} (${s} s)${error ? `: ${error.message}` : ''}`,
  );
}

rmSync(root, { recursive: true, force: true });

console.log(`\n| Scenario | Result | Time |\n|---|---|---|`);
for (const r of results)
  console.log(
    `| ${r.name} | ${r.ok ? 'pass' : r.why.startsWith('skipped') ? r.why : `**fail**: ${r.why}`} | ${r.s} s |`,
  );
const failed = results.filter((r) => !r.ok && !r.why.startsWith('skipped'));
console.log(
  `\n${results.length - failed.length} / ${results.length} passed in ${((Date.now() - t0) / 1000).toFixed(0)} s`,
);
process.exit(failed.length ? 1 : 0);
