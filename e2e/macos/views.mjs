// The views by their keys (EDITOR_SPEC §6, Rich gate G1), Rich off: `Mod+2`
// Preview by default; Editor and Split bound in keybindings.json (no default
// key); Zen toggled over the Editor (`Mod+Alt+K Z`), left by `Esc Esc`, and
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
        { key: 'cmd+3', command: 'view.editor' },
        { key: 'cmd+4', command: 'view.split' },
      ]) + '\n',
    );
    await t.waitLog(bound, /^keybindings · 2 user entries/, 5000);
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
      ['Cmd+2', digit(2), /^view · preview · preview$/],
      ['Cmd+3', digit(3), /^view · editor · editor$/],
      ['Mod+Alt+K Z', zen, /^zen · on$/],
      ['Esc Esc', esc2, /^zen · off$/],
      ['Mod+Alt+K Z', zen, /^zen · on$/],
      ['Cmd+4', digit(4), /^zen · off$/], // Split leaves Zen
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
