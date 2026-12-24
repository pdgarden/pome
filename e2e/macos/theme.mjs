// The color theme list (EDITOR_SPEC §10, P2): `Mod+Alt+K T` steps through
// the whole list and back to system, and each
// step writes `theme` to settings.json (comments and other keys kept).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '../lib/macos.mjs';

export default async function theme(t) {
  const settings = join(configDir(t.pome.home), 'settings.json');
  const before = readFileSync(settings, 'utf8');
  const f = t.file('theme.md', '# Theme\n');
  await t.open([f]);
  try {
    const order = [
      'github-light',
      'github-dark',
      ...['solarized-light', 'solarized-dark', 'catppuccin-latte', 'catppuccin-mocha'],
      ...['flexoki-light', 'flexoki-dark', 'gruvbox-light', 'gruvbox-dark', 'system'],
    ];
    for (const name of order) {
      const from = t.mark();
      t.keystroke('k', ['command', 'option']);
      t.keystroke('t');
      await t.waitLog(from, new RegExp(`^theme · ${name} · `), 3000).catch(() => {
        const got = t.logLines(from).filter((l) => /^theme/.test(l.what));
        throw new Error(`expected theme ${name}, got ${JSON.stringify(got.map((l) => l.what))}`);
      });
      // The setting is written (then read back by every window).
      const deadline = Date.now() + 3000;
      let json;
      do {
        await t.sleep(100);
        json = JSON.parse(readFileSync(settings, 'utf8'));
      } while (json.theme !== name && Date.now() < deadline);
      t.assert(json.theme === name, `settings.json theme ${json.theme}, expected ${name}`);
      t.assert(json.defaultView === 'split', 'settings.json lost its other keys');
      await t.sleep(300);
    }
  } finally {
    // The runner's settings, for the scenarios after this one.
    writeFileSync(settings, before);
  }
}
