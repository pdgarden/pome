#!/usr/bin/env node
// The app's version lives in four files kept in step (step 31): the workspace
// `Cargo.toml` (read by Tauri for the bundle: `tauri.conf.json` has no
// version), `Cargo.lock` (the two workspace crates), `package.json` and
// `package-lock.json`.
//
//   node scripts/version.mjs            prints the version, fails if the files disagree
//   node scripts/version.mjs 1.2.3-rc.1 writes it to every file
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const CRATES = ['pome', 'pome-render'];

/** `[workspace.package] version = "…"` of a Cargo.toml text. */
const WORKSPACE_VERSION = /(\[workspace\.package\][^[]*?\nversion = ")([^"]+)(")/;

/** `[[package]] name = "<crate>"\nversion = "…"` of a Cargo.lock text. */
const lockEntry = (crate) => new RegExp(`(\\nname = "${crate}"\\nversion = ")([^"]+)(")`);

/** Versions found in each file (`file: version`), read from `root`. */
export function readVersions(root) {
  const read = (f) => readFileSync(join(root, f), 'utf8');
  const out = {};
  out['Cargo.toml'] = WORKSPACE_VERSION.exec(read('Cargo.toml'))?.[2];
  const lock = read('Cargo.lock');
  for (const c of CRATES) out[`Cargo.lock (${c})`] = lockEntry(c).exec(lock)?.[2];
  out['package.json'] = JSON.parse(read('package.json')).version;
  const npmLock = JSON.parse(read('package-lock.json'));
  out['package-lock.json'] = npmLock.version;
  out['package-lock.json (root package)'] = npmLock.packages?.['']?.version;
  return out;
}

/** The one version of every file, or an error listing what disagrees. */
export function checkVersions(versions) {
  const values = new Set(Object.values(versions));
  if (values.size === 1 && !values.has(undefined)) return { version: [...values][0] };
  const list = Object.entries(versions)
    .map(([f, v]) => `  ${f}: ${v ?? '(not found)'}`)
    .join('\n');
  return { error: `versions disagree:\n${list}` };
}

function replaceOnce(text, re, version, file) {
  if (!re.test(text)) throw new Error(`no version found in ${file}`);
  return text.replace(re, `$1${version}$3`);
}

/** Writes `version` to every file under `root`. */
export function writeVersion(root, version) {
  if (!SEMVER.test(version)) throw new Error(`not a SemVer version: ${version}`);
  const edit = (f, change) => {
    const p = join(root, f);
    writeFileSync(p, change(readFileSync(p, 'utf8')));
  };
  edit('Cargo.toml', (t) => replaceOnce(t, WORKSPACE_VERSION, version, 'Cargo.toml'));
  edit('Cargo.lock', (t) =>
    CRATES.reduce((acc, c) => replaceOnce(acc, lockEntry(c), version, 'Cargo.lock'), t),
  );
  // npm writes both files with two-space indentation and a final newline.
  const json = (f, change) =>
    edit(f, (t) => {
      const data = JSON.parse(t);
      change(data);
      return `${JSON.stringify(data, null, 2)}\n`;
    });
  json('package.json', (d) => {
    d.version = version;
  });
  json('package-lock.json', (d) => {
    d.version = version;
    if (d.packages?.['']) d.packages[''].version = version;
  });
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const root = resolve(import.meta.dirname, '..');
  const wanted = process.argv[2];
  try {
    if (wanted) writeVersion(root, wanted.replace(/^v/, ''));
    const r = checkVersions(readVersions(root));
    if (r.error) throw new Error(r.error);
    console.log(r.version);
  } catch (e) {
    console.error(`version: ${e.message}`);
    process.exit(1);
  }
}
