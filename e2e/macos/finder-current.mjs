// `Ctrl+G` in the finder (FINDER_SPEC §4.4): the current file's folder; the
// root changes only when the file is outside it, to its repository (never the
// home folder), else its folder.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default async function finderCurrent(t) {
  const { home } = t.pome;
  for (const d of ['work/notes', 'repo/.git', 'repo/docs', 'plain'])
    mkdirSync(t.path(d), { recursive: true });
  t.file('work/notes/w1.md', 'w\n');
  t.file('work/notes/w2.md', 'w\n');
  t.file('work/ideas.txt', 'ideas\n');
  t.file('work/top.md', 'top\n');
  t.file('repo/docs/r.md', 'r\n');
  t.file('repo/one.md', '1\n');
  t.file('repo/two.md', '2\n');
  t.file('repo/three.md', '3\n');
  t.file('plain/p.md', 'p\n');
  for (const d of ['.git', 'mine', 'mine2']) mkdirSync(join(home, d), { recursive: true });
  writeFileSync(join(home, 'mine/h.md'), 'h\n');
  writeFileSync(join(home, 'mine2/h2.md'), 'h\n');
  try {
    await scenario(t, home);
  } finally {
    for (const d of ['.git', 'mine', 'mine2']) rmSync(join(home, d), { recursive: true });
  }
}

async function scenario(t, home) {
  await t.open([t.path('work')], /^finder · first rows/);
  t.keyCode(t.KEY.escape);
  await t.sleep(300);

  /** Opens `file` here, then `Ctrl+G`: `rows` in its folder, `all` under the root. */
  const check = async (file, rows, all) => {
    await t.pome.command(['-r', file]);
    await t.sleep(800);
    t.keystroke('p', ['command']);
    await t.sleep(400);
    let from = t.mark();
    t.keystroke('g', ['control']);
    await t.waitLog(from, new RegExp(`^finder · path · ${rows} rows`));
    t.keystroke('u', ['control']);
    await t.sleep(700); // a new root: its index
    t.keystroke('p', ['command']); // a file named in full stays in the query
    from = t.mark();
    t.keystroke('md');
    await t.waitLog(from, new RegExp(`^finder · fuzzy · ${all} rows`));
    t.keyCode(t.KEY.escape);
    await t.sleep(300);
  };

  await check(t.path('work/notes/w2.md'), 2, 3); // inside: the root stays
  await check(t.path('work/ideas.txt'), 1, 3); // not listed: named in full
  await check(t.path('repo/docs/r.md'), 1, 4); // the repository
  await check(t.path('plain/p.md'), 1, 1); // no repository
  await check(join(home, 'mine/h.md'), 1, 1); // never the home folder

  // The file is the selected row.
  await t.pome.command(['-r', t.path('repo/two.md')]);
  await t.sleep(800);
  t.keystroke('p', ['command']);
  await t.sleep(400);
  t.keystroke('g', ['control']);
  t.keyCode(t.KEY.return);
  await t.sleep(600);
  await t.toStart();
  t.keystroke('Q');
  await t.save('repo/two.md', (x) => x === 'Q2\n', 'Q2');
}
