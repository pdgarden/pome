// Editing `settings.json` (EDITOR_SPEC §4.2, §11) kept in a dotfiles folder
// and symlinked: no auto save, applied on `Cmd+S`, a wrong value reported then
// fixed, the link kept by the save and by a toggle; the error toast only for a
// change made outside pome (`· toast` in the log). Then a key and its value
// picked in the completion popup, with the keyboard only.
import { lstatSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '../lib/macos.mjs';

export default async function settingsEdit(t) {
  const link = join(configDir(t.pome.home), 'settings.json');
  const before = readFileSync(link, 'utf8');
  const start = '{ "defaultView": "split", "files.autoSave": "afterDelay" }\n';
  const real = t.file('dot-settings.json', start);
  rmSync(link);
  symlinkSync(real, link);
  const isLink = () => t.assert(lstatSync(link).isSymbolicLink(), 'the link became a plain file');
  try {
    // By its real path: still pome's settings file.
    await t.open([real], /^editor first paint/);
    await t.toEnd();
    let from = t.mark();
    t.keystroke('x');
    await t.sleep(2500); // auto save would have run after 1 s
    t.assert(t.read('dot-settings.json') === start, 'settings.json was auto saved');

    await t.save('dot-settings.json', (s) => s.includes('x'));
    await t.waitLog(from, /^settings applied · problems$/); // a squiggle, no toast
    isLink();

    from = t.mark();
    writeFileSync(real, '{ "defaultView": "split", "theme": 1 }\n');
    await t.waitLog(from, /^settings applied · problems · toast$/);

    from = t.mark();
    writeFileSync(real, start); // fixed outside pome, through the target
    await t.waitLog(from, /^settings applied · ok/);

    from = t.mark();
    t.keystroke('k', ['command', 'option']);
    t.keystroke('t');
    await t.waitLog(from, /^theme · github-light/);
    await t.until(
      () => t.read('dot-settings.json').includes('github-light'),
      'the toggle did not reach the link target',
    );
    isLink();

    from = t.mark();
    writeFileSync(real, '{ "defaultView": "split",\n}\n');
    await t.waitLog(from, /^settings applied · ok/);
    await t.sleep(300); // the tab reloads
    await t.toStart();
    t.keyCode(t.KEY.right, ['command']);
    for (const text of ['"fontFam', 'Menlo']) {
      for (const c of text) t.keystroke(c);
      await t.sleep(500);
      t.keyCode(t.KEY.return);
      await t.sleep(500);
    }
    from = t.mark();
    const saved = await t.save('dot-settings.json', (s) => s.includes('Menlo'));
    const expected = '{ "defaultView": "split","editor.fontFamily": "Menlo, monospace"\n}\n';
    t.assert(saved === expected, `completion wrote ${JSON.stringify(saved)}`);
    await t.waitLog(from, /^settings applied · ok/);
  } finally {
    rmSync(link);
    writeFileSync(link, before);
  }
}
