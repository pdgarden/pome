// The views by their keys (EDITOR_SPEC §6, P1): no default digit key (`Mod+1`
// / `Mod+2` are the tab keys), so Preview, Editor and Split are bound in
// keybindings.json; Zen toggled over the Editor (`Mod+Alt+K Z`), left by `Esc Esc`, and
// by switching to Split. Physical digits; letters typed as characters.
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '../lib/macos.mjs';

export default async function views(t) {
  const keys = join(configDir(t.pome.home), 'keybindings.json');
  const f = t.file('views.md', '# Views\n\nSome text.\n');
  await t.open([f]);
  try {
    const bound = t.mark();
    writeFileSync(
      keys,
      JSON.stringify([
        { key: 'cmd+7', command: 'view.preview' },
        { key: 'cmd+8', command: 'view.editor' },
        { key: 'cmd+9', command: 'view.split' },
      ]) + '\n',
    );
    await t.waitLog(bound, /^keybindings · 3 user entries/, 5000);
    await t.sleep(300);
    const zen = () => {
      t.keystroke('k', ['command', 'option']);
      t.keystroke('z');
    };
    const esc2 = () => {
      t.keyCode(t.KEY.escape);
      t.keyCode(t.KEY.escape);
    };
    const digit = (d) => () => t.keyCode(t.KEY.digit[d], ['command']);
    const steps = [
      ['Cmd+7', digit(7), /^view · preview · preview$/],
      ['Cmd+8', digit(8), /^view · editor · editor$/],
      ['Mod+Alt+K Z', zen, /^zen · on$/],
      ['Esc Esc', esc2, /^zen · off$/],
      ['Mod+Alt+K Z', zen, /^zen · on$/],
      ['Cmd+9', digit(9), /^zen · off$/], // Split leaves Zen
    ];
    for (const [name, press, pattern] of steps) {
      const from = t.mark();
      press();
      await t.waitLog(from, pattern, 3000).catch(() => {
        const got = t.logLines(from).filter((l) => /^(view|zen)/.test(l.what));
        throw new Error(
          `${name}: expected ${pattern}, got ${JSON.stringify(got.map((l) => l.what))}`,
        );
      });
      await t.sleep(250);
    }
  } finally {
    rmSync(keys, { force: true });
  }
}
