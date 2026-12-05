#!/usr/bin/env node
// A large folder for Quick Open (EDITOR_SPEC §4.3, step 24): `bench/tree.noindex/` (`.noindex`: Spotlight skips it)
// with 60 000 markdown files (over the 50 000 cap) in nested folders, plus
// other files and an ignored `node_modules`. Usage: node bench/gen-tree.mjs [count]
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), 'tree.noindex');
const count = Number(process.argv[2] ?? 60_000);
const words = ['notes', 'docs', 'plan', 'archive', 'guide', 'spec', 'api', 'design', 'meeting'];
rmSync(ROOT, { recursive: true, force: true });
for (let i = 0; i < count; i++) {
  const dir = join(ROOT, words[i % 9], `${words[(i >> 4) % 9]}-${(i >> 8) % 40}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${words[(i >> 2) % 9]}_${i}.md`), `# ${i}\n`);
  if (i % 10 === 0) writeFileSync(join(dir, `data_${i}.json`), '{}\n');
}
mkdirSync(join(ROOT, 'node_modules/pkg'), { recursive: true });
writeFileSync(join(ROOT, 'node_modules/pkg/README.md'), '# ignored\n');
console.log(`${count} markdown files in ${ROOT}`);
