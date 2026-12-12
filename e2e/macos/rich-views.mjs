// The Rich view by a bound key (RICH_SPEC §3, P1: no default digit key),
// `rich.enabled` (on by default) turned off then on while the app runs (the
// View menu loses, then gains Rich): `Cmd+7` Rich, `Cmd+8` Preview bound in
// keybindings.json; Zen toggled over Rich (`Mod+Alt+K Z`), and left by
// Preview. Physical digits; letters typed as characters.
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '../lib/macos.mjs';

export default async function richViews(t) {
  const settings = join(configDir(t.pome.home), 'settings.json');
  const keys = join(configDir(t.pome.home), 'keybindings.json');
  const f = t.file('rich.md', '# Rich\n\nSome **bold** text.\n');
  await t.open([f]);
  try {
    const bound = t.mark();
    writeFileSync(
      keys,
      JSON.stringify([
        { key: 'cmd+7', command: 'view.rich' },
        { key: 'cmd+8', command: 'view.preview' },
      ]) + '\n',
    );
    await t.waitLog(bound, /^keybindings · 2 user entries/, 5000);
    const off = t.mark();
    writeFileSync(settings, '{ "defaultView": "split", "rich.enabled": false }\n');
    await t.waitLog(off, /settings changed/, 5000);
    await t.sleep(500);
    const on = t.mark();
    writeFileSync(settings, '{ "defaultView": "split", "rich.enabled": true }\n');
    await t.waitLog(on, /settings changed/, 5000);
    await t.sleep(500);
    const zen = () => {
      t.keystroke('k', ['command', 'option']);
      t.keystroke('z');
    };
    const digit = (d) => () => t.keyCode(t.KEY.digit[d], ['command']);
    const steps = [
      ['Cmd+7', digit(7), /^view · rich · editor$/],
      ['Cmd+8', digit(8), /^view · preview · preview$/],
      ['Cmd+7', digit(7), /^view · rich · editor$/],
      ['Mod+Alt+K Z', zen, /^zen · on$/],
      ['Mod+Alt+K Z', zen, /^zen · off$/],
      ['Mod+Alt+K Z', zen, /^zen · on$/],
      ['Cmd+8', digit(8), /^zen · off$/], // Preview leaves Zen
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
    // The runner's settings, for the scenarios after this one.
    writeFileSync(settings, '{ "defaultView": "split" }\n');
    rmSync(keys, { force: true });
  }
}
