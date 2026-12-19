// The finder's keys win over the app's (FINDER_SPEC §9): every one of them is
// bound to "Close Window" in `keybindings.json` (so in the native menus too),
// and the window is still there at the end.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir, osascript } from '../lib/macos.mjs';

const TAKEN = ['j', 'k', 'l', 'h', 'n', 'p', 'w', 'u', 'g', 'e'].map((k) => `ctrl+${k}`);

export default async function finderKeys(t) {
  const bindings = join(configDir(t.pome.home), 'keybindings.json');
  const keys = [...TAKEN, 'cmd+p', 'cmd+u', 'cmd+enter', 'ctrl+.', 'cmd+down', 'cmd+up'];
  writeFileSync(
    bindings,
    JSON.stringify([
      { key: 'cmd+e', command: 'file.quickOpen' },
      ...keys.map((key) => ({ key, command: 'window.close' })),
    ]),
  );
  try {
    await scenario(t);
  } finally {
    if (existsSync(bindings)) rmSync(bindings);
  }
}

async function scenario(t) {
  mkdirSync(t.path('notes'));
  t.file('notes/a.md', 'a\n');
  t.file('notes/b.md', 'b\n');
  t.file('top1.md', 'one\n');
  t.file('top2.md', 'two\n');
  t.file('logo.png', 'png');
  const { pid } = await t.open([t.path('top1.md')]);

  let from = t.mark();
  const rows = async (mode, n) => {
    await t.waitLog(from, new RegExp(`^finder · ${mode} · ${n} rows`));
    from = t.mark();
  };
  const ctrl = async (k) => {
    t.keystroke(k, ['control']);
    await t.sleep(120);
  };

  t.keystroke('e', ['command']);
  await rows('path', 3); // notes/, top1, top2
  await ctrl('j');
  await ctrl('n');
  await ctrl('k');
  await ctrl('p'); // back on notes/
  await ctrl('l');
  await rows('path', 2);
  await ctrl('h');
  await rows('path', 3);
  t.keyCode(t.KEY.down, ['command']);
  t.keyCode(t.KEY.up, ['command']); // notes/ again
  await ctrl('l');
  await rows('path', 2);
  t.keystroke('b');
  await rows('path', 1);
  await ctrl('w'); // the word, then the folder
  await rows('path', 2);
  await ctrl('w');
  await rows('path', 3);
  t.keystroke('top');
  await t.sleep(300);
  from = t.mark();
  await ctrl('u'); // the same word, everywhere
  await rows('fuzzy', 2);
  t.keystroke('u', ['command']); // and back
  await rows('path', 2);
  await ctrl('w');
  await rows('path', 3);
  from = t.mark();
  await ctrl('.');
  await rows('path', 4); // logo.png too
  await ctrl('.');
  await rows('path', 3);
  t.keyCode(t.KEY.return, ['command']); // nothing typed: says so, stays open
  await ctrl('e');
  await ctrl('g'); // top1.md, selected here
  await rows('path', 3);
  // The whole query selected, then replaced.
  t.keystroke('p', ['command']);
  await t.sleep(120);
  from = t.mark();
  t.keystroke('b');
  await rows('path', 0);
  t.keystroke('u', ['command']);
  await rows('fuzzy', 1);
  t.keyCode(t.KEY.return);
  await t.sleep(800);
  await t.toStart();
  t.keystroke('Q');
  await t.save('notes/b.md', (x) => x === 'Qb\n', 'Qb');

  // `Esc`: the focus and the cursor are where they were.
  t.keystroke('e', ['command']);
  await t.sleep(300);
  t.keystroke('top');
  await t.sleep(200);
  t.keyCode(t.KEY.escape);
  await t.sleep(200);
  t.keystroke('R');
  await t.save('notes/b.md', (x) => x === 'QRb\n', 'QRb');

  // Closed: the same keys are the app's again.
  await t.sleep(500); // the save is done: no question when closing
  t.keystroke('h', ['control']);
  await t.until(() => windows(pid) === 0, 'Ctrl+H, rebound, did not close the window');
}

const windows = (pid) =>
  Number(
    osascript(
      `tell application "System Events" to count windows of (first process whose unix id is ${pid})`,
    ),
  );
