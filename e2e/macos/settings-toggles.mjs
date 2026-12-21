// The settings' toggles (EDITOR_SPEC §11) from the palette: the file on disk
// changes and keeps its comments; run again, the toggle is undone.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '../lib/macos.mjs';

export default async function settingsToggles(t) {
  const path = join(configDir(t.pome.home), 'settings.json');
  const before = readFileSync(path, 'utf8');
  const start =
    '{\n  // mine\n  "defaultView": "split",\n  "editor.lineNumbers": true, // gutter\n  "editor.renderWhitespace": "none"\n}\n';
  writeFileSync(path, start);
  const command = async (name) => {
    t.keystroke('p', ['command', 'shift']);
    await t.sleep(500);
    for (const c of name) t.keystroke(c);
    await t.sleep(200);
    t.keyCode(t.KEY.return);
  };
  const onDisk = async (text, what) => {
    try {
      await t.until(() => readFileSync(path, 'utf8') === text, what);
    } catch {
      throw new Error(`${what}: the file is ${JSON.stringify(readFileSync(path, 'utf8'))}`);
    }
    await t.sleep(300);
  };
  try {
    await t.open([t.file('a.md', '# A\n')]);
    const off = start.replace('true', 'false');
    await command('view toggle line numbers');
    await onDisk(off, 'line numbers off');
    await command('view toggle line numbers');
    await onDisk(start, 'line numbers on again');
    await command('view toggle whitespace');
    await onDisk(start.replace('"none"', '"all"'), 'whitespace: none to all');
    await command('view toggle whitespace');
    await onDisk(start.replace('"none"', '"trailing"'), 'whitespace: all to trailing');
  } finally {
    writeFileSync(path, before);
  }
}
