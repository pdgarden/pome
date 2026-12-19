// `pome dir/` shows the finder on that folder (EDITOR_SPEC §3, FINDER_SPEC):
// markdown files only, gitignored / hidden / `node_modules` ones left out;
// browsing, revealing, a name with a line.
import { mkdirSync } from 'node:fs';

export default async function finder(t) {
  for (const d of ['notes/deep', 'node_modules/pkg', '.hidden', 'ignored', 'images'])
    mkdirSync(t.path(d), { recursive: true });
  t.file('alpha.md', 'alpha\n');
  t.file('notes/beta.md', 'beta\n');
  t.file('notes/deep/gamma.md', 'one\ntwo\nthree\n');
  t.file('images/logo.png', 'png');
  t.file('readme.txt', 'not markdown\n');
  t.file('node_modules/pkg/skip.md', 'skip\n');
  t.file('.hidden/h.md', 'hidden\n');
  t.file('ignored/i.md', 'ignored\n');
  t.file('.gitignore', 'ignored/\n');

  const run = await t.open([t.dir], /^finder · \d+ listed/);
  const { what } = t.logLines(run.from).find((l) => /^finder · \d+ listed/.test(l.what));
  t.assert(/ 3 listed,/.test(what), `expected 3 listed files (${what})`);

  const rows = async (from, mode, n) =>
    t.waitLog(from, new RegExp(`^finder · ${mode} · ${n} rows`));

  // Browse: `no` completes to `notes/`, then a level up and down again.
  let from = t.mark();
  t.keystroke('no');
  await rows(from, 'path', 1);
  from = t.mark();
  t.keyCode(t.KEY.tab);
  await rows(from, 'path', 2); // deep/, beta.md
  from = t.mark();
  t.keystroke('h', ['control']);
  await rows(from, 'path', 2); // notes/, alpha.md: images/ has no markdown
  t.keyCode(t.KEY.return); // notes/ was left selected
  await t.sleep(300);
  t.keyCode(t.KEY.down);
  t.keyCode(t.KEY.return);
  await t.sleep(800);
  await t.toStart();
  t.keystroke('Q');
  await t.save('notes/beta.md', (x) => x === 'Qbeta\n', 'Qbeta');

  // Everywhere, at a line; typed at once, nothing acts on older rows.
  t.keystroke('p', ['command']);
  await t.sleep(300);
  t.keystroke('u', ['control']);
  t.keystroke('gamma:2');
  t.keyCode(t.KEY.return);
  await t.sleep(800);
  t.keystroke('Q');
  await t.save('notes/deep/gamma.md', (x) => x === 'one\nQtwo\nthree\n', 'Qtwo');

  // Reveal in Path mode, and a gitignored file isn't found.
  t.keystroke('p', ['command']);
  await t.sleep(300);
  t.keystroke('u', ['control']);
  await t.sleep(200);
  t.keystroke('gamma');
  await t.sleep(300);
  from = t.mark();
  t.keyCode(t.KEY.tab);
  await rows(from, 'path', 1);
  t.keystroke('u', ['control']);
  await t.sleep(200);
  from = t.mark();
  t.keystroke('i.md');
  await rows(from, 'fuzzy', 0);

  // A part of a path is searched too: `/` doesn't go back to browsing.
  t.keystroke('p', ['command']); // the whole query selected
  from = t.mark();
  t.keystroke('eep/gam');
  await rows(from, 'fuzzy', 1);
  from = t.mark();
  t.keystroke('u', ['command']);
  await rows(from, 'path', 0); // no folder `eep/` in the root
  t.keyCode(t.KEY.escape);
  await t.sleep(200);
}
