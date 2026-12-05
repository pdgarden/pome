// Renders the corpus with `pome-render` (the app's own renderer) into
// `target/visual/corpus.json`, read by the spec.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const CORPUS_JSON = join(ROOT, 'target/visual/corpus.json');

export default function globalSetup() {
  mkdirSync(dirname(CORPUS_JSON), { recursive: true });
  execFileSync(
    'cargo',
    ['run', '-q', '-p', 'pome-render', '--example', 'visual_corpus', '--', CORPUS_JSON],
    { cwd: ROOT, stdio: 'inherit' },
  );
}
