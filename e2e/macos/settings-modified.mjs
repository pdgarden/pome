// "Preferences: Show Modified Settings" and "Reset Setting to Default…"
// (EDITOR_SPEC §11), keyboard only: `Enter` lands on the setting, its value
// selected; `Cmd+Backspace` and the reset command take keys out of the file,
// nested and wrong ones too, its comments kept.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '../lib/macos.mjs';

export default async function settingsModified(t) {
  const path = join(configDir(t.pome.home), 'settings.json');
  const before = readFileSync(path, 'utf8');
  const start =
    '{\n  // mine\n  "defaultView": "split",\n  "preview": {\n    // contents\n    "toc": false\n  },\n  "editor.fontSize": "big" // wrong\n}\n';
  writeFileSync(path, start);
  const type = async (text) => {
    for (const c of text) t.keystroke(c);
    await t.sleep(200);
  };
  const command = async (name) => {
    t.keystroke('p', ['command', 'shift']);
    await t.sleep(500);
    await type(name);
    t.keyCode(t.KEY.return);
    await t.sleep(700);
  };
  const onDisk = async (text, what) => {
    try {
      await t.until(() => readFileSync(path, 'utf8') === text, what);
    } catch {
      throw new Error(`${what}: the file is ${JSON.stringify(readFileSync(path, 'utf8'))}`);
    }
  };
  try {
    await t.open([t.file('a.md', '# A\n')]);
    // The value is selected: typing replaces it.
    await command('show modified settings');
    await type('toc');
    const from = t.mark();
    t.keyCode(t.KEY.return);
    await t.waitLog(from, /^tab · switch/);
    await t.sleep(500);
    await type('true');
    t.keystroke('s', ['command']);
    let text = start.replace('false', 'true');
    await onDisk(text, 'value typed over');
    t.keystroke('z', ['command']);
    await t.sleep(200);
    t.keystroke('s', ['command']);
    await onDisk(start, 'undone');
    await t.sleep(500);

    // Reset from the list, then with the command; both picks stay open.
    await command('show modified settings');
    await type('fontsize');
    t.keyCode(BACKSPACE, ['command']);
    text = start.replace('  },\n  "editor.fontSize": "big" // wrong\n', '  }\n');
    await onDisk(text, 'wrong value reset');
    t.keyCode(t.KEY.escape);
    await t.sleep(500);
    await command('reset setting');
    await type('toc');
    t.keyCode(t.KEY.return);
    await onDisk(text.replace('    "toc": false\n', ''), 'nested value reset');
    t.keyCode(t.KEY.escape);
  } finally {
    writeFileSync(path, before);
  }
}

/** The Delete key of a Mac keyboard. */
const BACKSPACE = 51;
