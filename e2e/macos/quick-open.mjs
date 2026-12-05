// `pome dir/` shows Quick Open on that folder (EDITOR_SPEC §3, §4.3):
// markdown files only, `.gitignore`d / hidden / `node_modules` skipped;
// typing a name and Return opens it.
import { mkdirSync } from 'node:fs';

export default async function quickOpen(t) {
  for (const d of ['notes', 'node_modules/pkg', '.hidden', 'ignored'])
    mkdirSync(t.path(d), { recursive: true });
  t.file('alpha.md', 'alpha\n');
  t.file('notes/beta.md', 'beta\n');
  t.file('notes/gamma.md', 'gamma\n');
  t.file('readme.txt', 'not markdown\n');
  t.file('node_modules/pkg/skip.md', 'skip\n');
  t.file('.hidden/h.md', 'hidden\n');
  t.file('ignored/i.md', 'ignored\n');
  t.file('.gitignore', 'ignored/\n');

  const run = await t.open([t.dir], /^quick open · \d+ files/);
  const line = t.logLines(run.from).find((l) => /^quick open · \d+ files/.test(l.what));
  const count = Number(/(\d+) files/.exec(line.what)[1]);
  t.assert(count === 3, `Quick Open lists ${count} files, expected 3 (${line.what})`);

  t.keystroke('gamma');
  await t.sleep(400);
  t.keyCode(t.KEY.return);
  await t.sleep(800);
  await t.toStart();
  t.keystroke('Q');
  await t.save('notes/gamma.md', (x) => x === 'Qgamma\n', 'Qgamma');
}
