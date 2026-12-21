// Creating from the finder (FINDER_SPEC §6): folders, a file in them, what is
// refused, `Mod+Alt+K N`; a past query accepted with `→` (§9.2). Nothing typed
// there reaches the log.
import { existsSync, readFileSync, statSync } from 'node:fs';

export default async function finderCreate(t) {
  const exists = (name) => existsSync(t.path(name));
  const create = () => t.keyCode(t.KEY.return, ['command']);
  const openFinder = async () => {
    const from = t.mark();
    t.keystroke('p', ['command']);
    await t.waitLog(from, /^finder · path · \d+ rows/);
  };
  t.file('top.md', 'top\n');
  const run = await t.open([t.dir], /^finder · first rows/);

  // The folder is browsed: the next name is created in it.
  t.keystroke('drafts/2027/');
  create();
  await t.until(() => exists('drafts/2027'), 'the folders were not created');
  await t.sleep(300);
  t.keystroke('idea:3');
  create();
  await t.until(() => exists('drafts/2027/idea.md'), 'the file was not created');
  t.assert(statSync(t.path('drafts/2027/idea.md')).size === 0, 'the new file is not empty');
  await t.sleep(800);
  t.keystroke('X');
  await t.save('drafts/2027/idea.md', (x) => x.trim() === 'X', 'X');
  const saved = t.read('drafts/2027/idea.md');

  // Refused: the finder stays, nothing is created or emptied.
  await openFinder();
  t.keystroke('../outside');
  create();
  await t.sleep(400);
  t.assert(!exists('../outside.md'), 'a file was created outside the root');
  t.keystroke('a', ['command']); // the whole query selected
  t.keystroke('drafts/2027/idea');
  create();
  await t.sleep(400);
  t.assert(t.read('drafts/2027/idea.md') === saved, 'an existing file was changed');
  let from = t.mark();
  t.keystroke('u', ['control']);
  await t.waitLog(from, /^finder · fuzzy/);
  t.keyCode(t.KEY.escape);
  await t.sleep(300);

  // In the current file's folder.
  from = t.mark();
  t.keystroke('k', ['command', 'option']);
  t.keystroke('n');
  await t.waitLog(from, /^finder · path · 1 rows/);
  t.keystroke('two');
  create();
  await t.until(() => exists('drafts/2027/two.md'), 'Mod+Alt+K N: not in the current folder');
  await t.sleep(800);

  // `dr` alone would browse `drafts/`.
  t.keystroke('p', ['command']);
  await t.sleep(400);
  t.keystroke('dr');
  t.keyCode(t.KEY.right);
  t.keyCode(t.KEY.return);
  await t.sleep(800);
  t.keystroke('Q');
  await t.save('drafts/2027/two.md', (x) => x.trim() === 'Q', 'Q');

  const log = readFileSync(t.pome.log.path, 'utf8').slice(run.from);
  t.assert(!/idea|outside|2027/.test(log), 'a query is in the log');
}
