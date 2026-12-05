// Entry bundle sizes of a Vite build (step 29, EDITOR_SPEC §13.1), as a
// markdown table for the CI job summary; no gate.
//
// Usage: `node scripts/bundle-size.mjs [--json out.json] [--previous prev.json] [dist]`
// `--json` writes `{ entry: bytes }`, `--previous` adds a column comparing
// with such a file (CI keeps the last `main` run's one in the Actions cache).
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const jsonOut = option('--json');
const previousPath = option('--previous');
const dist = resolve(args[0] ?? join(import.meta.dirname, '..', 'dist'));

/** @type {Record<string, number>} */
const sizes = {};
for (const page of ['index', 'preview']) {
  const html = readFileSync(join(dist, `${page}.html`), 'utf8');
  const src = /<script type="module"[^>]*src="\/([^"]+)"/.exec(html)?.[1];
  if (!src) throw new Error(`${page}.html: no entry script`);
  sizes[page === 'index' ? 'main' : 'preview'] = statSync(join(dist, src)).size;
}

/** @type {Record<string, number>} */
const previous =
  previousPath && existsSync(previousPath) ? JSON.parse(readFileSync(previousPath, 'utf8')) : {};
const kb = (bytes) => `${(bytes / 1000).toFixed(1)} KB`;
const rows = Object.entries(sizes).map(([name, bytes]) => {
  const before = previous[name];
  const delta =
    before === undefined
      ? '—'
      : `${kb(before)} (${bytes >= before ? '+' : '−'}${kb(Math.abs(bytes - before))})`;
  return `| ${name} | ${kb(bytes)} | ${delta} |`;
});
console.log(
  ['### Entry bundles', '', '| Entry | Size | Last `main` |', '|---|---|---|', ...rows].join('\n'),
);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(sizes));
