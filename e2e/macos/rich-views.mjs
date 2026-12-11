// Rich's view keys (RICH_SPEC §3), `rich.enabled` turned on while the app
// runs (the View menu gains Rich): `Mod+5` enters Rich, `Mod+2`–`4` leave
// it, `Mod+1` enters Zen from Rich and leaves it. Physical digits.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '../lib/macos.mjs';

export default async function richViews(t) {
  const settings = join(configDir(t.pome.home), 'settings.json');
  const f = t.file('rich.md', '# Rich\n\nSome **bold** text.\n');
  await t.open([f]);
  try {
    const on = t.mark();
    writeFileSync(settings, '{ "defaultView": "split", "rich.enabled": true }\n');
    await t.waitLog(on, /settings changed/, 5000);
    await t.sleep(500);
    const steps = [
      [5, /^view · rich · editor$/],
      [2, /^view · editor · editor$/],
      [5, /^view · rich · editor$/],
      [3, /^view · split · /],
      [5, /^view · rich · editor$/],
      [4, /^view · preview · preview$/],
      [5, /^view · rich · editor$/],
      [1, /^zen · on$/],
      [1, /^zen · off$/],
    ];
    for (const [digit, pattern] of steps) {
      const from = t.mark();
      t.keyCode(t.KEY.digit[digit], ['command']);
      await t.waitLog(from, pattern, 3000).catch(() => {
        const got = t.logLines(from).filter((l) => /^(view|zen)/.test(l.what));
        throw new Error(
          `Cmd+${digit}: expected ${pattern}, got ${JSON.stringify(got.map((l) => l.what))}`,
        );
      });
      await t.sleep(250);
    }
  } finally {
    // The runner's settings, for the scenarios after this one.
    writeFileSync(settings, '{ "defaultView": "split" }\n');
  }
}
