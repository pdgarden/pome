// Color themes (EDITOR_SPEC §10): `Mod+Alt+K T` switches light / dark in the
// theme's family and writes `theme` to settings.json (comments and other
// keys kept); the list shows the highlighted theme without writing it, `Esc`
// brings the saved one back, `Enter` writes.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '../lib/macos.mjs';

export default async function theme(t) {
  const settings = join(configDir(t.pome.home), 'settings.json');
  const before = readFileSync(settings, 'utf8');
  const start = (name) =>
    `{\n  // mine\n  "defaultView": "split",\n  "theme": "${name}" // colors\n}\n`;
  const applied = (from, name) =>
    t.waitLog(from, new RegExp(`^theme · ${name} · `), 3000).catch(() => {
      const got = t.logLines(from).filter((l) => /^theme/.test(l.what));
      throw new Error(`expected theme ${name}, got ${JSON.stringify(got.map((l) => l.what))}`);
    });
  const onDisk = async (name) => {
    await t.until(() => readFileSync(settings, 'utf8') === start(name), `${name} not on disk`);
    await t.sleep(300);
  };
  writeFileSync(settings, start('catppuccin-latte'));
  await t.open([t.file('theme.md', '# Theme\n\n```mermaid\ngraph LR\n  A --> B\n```\n')]);
  try {
    for (const name of ['catppuccin-mocha', 'catppuccin-latte']) {
      const from = t.mark();
      t.keystroke('k', ['command', 'option']);
      t.keystroke('t');
      await applied(from, name);
      await onDisk(name);
    }

    const openList = async () => {
      t.keystroke('p', ['command', 'shift']);
      await t.sleep(500);
      for (const c of 'change theme') t.keystroke(c);
      await t.sleep(200);
      t.keyCode(t.KEY.return);
      await t.sleep(500);
    };
    await openList();
    let from = t.mark();
    t.keyCode(t.KEY.down);
    await applied(from, 'flexoki-light');
    await t.sleep(300);
    t.assert(readFileSync(settings, 'utf8') === start('catppuccin-latte'), 'a preview was written');
    from = t.mark();
    t.keyCode(t.KEY.escape);
    await applied(from, 'catppuccin-latte');
    await onDisk('catppuccin-latte');

    await openList();
    from = t.mark();
    for (const c of 'gruvbox dark') t.keystroke(c);
    await applied(from, 'gruvbox-dark');
    t.keyCode(t.KEY.return);
    await onDisk('gruvbox-dark');
  } finally {
    // The runner's settings, for the scenarios after this one.
    writeFileSync(settings, before);
  }
}
