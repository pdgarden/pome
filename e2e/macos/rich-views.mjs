// Rich's view keys (RICH_SPEC §3, Rich gate G1), `rich.enabled` (on by
// default) turned off then on while the app runs (the View menu loses, then
// gains Rich): `Mod+1` Rich, `Mod+2`
// Preview; Zen toggled over Rich (`Mod+Alt+K Z`), and left by Preview.
// Physical digits; letters typed as characters.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '../lib/macos.mjs';

export default async function richViews(t) {
  const settings = join(configDir(t.pome.home), 'settings.json');
  const f = t.file('rich.md', '# Rich\n\nSome **bold** text.\n');
  await t.open([f]);
  try {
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
      ['Cmd+1', digit(1), /^view · rich · editor$/],
      ['Cmd+2', digit(2), /^view · preview · preview$/],
      ['Cmd+1', digit(1), /^view · rich · editor$/],
      ['Mod+Alt+K Z', zen, /^zen · on$/],
      ['Mod+Alt+K Z', zen, /^zen · off$/],
      ['Mod+Alt+K Z', zen, /^zen · on$/],
      ['Cmd+2', digit(2), /^zen · off$/], // Preview leaves Zen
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
  }
}
