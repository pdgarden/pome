// "Preferences: Open Default Settings" and a new `settings.json`
// (EDITOR_SPEC §11): the file created by `Cmd+,` is short; the defaults open
// in a read-only tab (typing does nothing, it closes without a question),
// once, and nothing of it is remembered.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir, dataDir } from '../lib/macos.mjs';

export default async function settingsDefaults(t) {
  const path = join(configDir(t.pome.home), 'settings.json');
  const before = readFileSync(path, 'utf8');
  rmSync(path);
  const switched = async (what, act) => {
    const from = t.mark();
    await act();
    await t.waitLog(from, /^tab · switch/).catch(() => {
      throw new Error(`no tab switch: ${what}`);
    });
    await t.sleep(300);
  };
  const openDefaults = async () => {
    t.keystroke('p', ['command', 'shift']);
    await t.sleep(500);
    for (const c of 'open default settings') t.keystroke(c);
    await t.sleep(200);
    t.keyCode(t.KEY.return);
  };
  try {
    await t.open([t.file('a.md', 'alpha\n')], /^editor first paint/);
    await switched('settings.json', () => t.keystroke(',', ['command']));
    t.assert(existsSync(path), 'settings.json not created');
    const created = readFileSync(path, 'utf8');
    t.assert(created.includes('"$schema"'), 'no $schema line');
    t.assert(created.split('\n').length < 10, `not short: ${created}`);

    await switched('defaults', openDefaults);
    t.keystroke('x');
    await switched('back to settings.json', () => t.keyCode(t.KEY.digit[1], ['command']));
    await switched('defaults, already open', openDefaults);
    t.keystroke('x');
    await switched('defaults closed, no question', () => t.keystroke('w', ['command']));
    // a.md | settings.json left: next wraps to a.md.
    await switched('to a.md', () => t.keyCode(t.KEY.digit[2], ['command']));
    await t.toStart();
    t.keystroke('X');
    await t.save('a.md', (s) => s === 'Xalpha\n', 'Xalpha');

    t.assert(readFileSync(path, 'utf8') === created, 'settings.json changed');
    const state = join(dataDir(t.pome.home), 'state.json');
    t.assert(
      !existsSync(state) || !readFileSync(state, 'utf8').includes('Default Settings'),
      'the defaults tab is in state.json',
    );
  } finally {
    writeFileSync(path, before);
  }
}
