// "Preferences: Change Setting…" (EDITOR_SPEC §11), keyboard only: a boolean
// flipped in place, an enum through its values, a number refused then
// accepted; the file keeps its comments, a nested key is edited where it is.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '../lib/macos.mjs';

export default async function settingsChange(t) {
  const path = join(configDir(t.pome.home), 'settings.json');
  const before = readFileSync(path, 'utf8');
  const start =
    '{\n  // mine\n  "defaultView": "split", // side by side\n  "preview": { "toc": true }\n}\n';
  writeFileSync(path, start);
  const type = async (text) => {
    for (const c of text) t.keystroke(c);
    await t.sleep(200);
  };
  const enter = async () => {
    t.keyCode(t.KEY.return);
    await t.sleep(300);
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
    t.keystroke('p', ['command', 'shift']);
    await t.sleep(500);
    await type('change setting');
    await enter();
    await t.sleep(500);

    const from = t.mark();
    await type('toc');
    await enter();
    let text = start.replace('true', 'false');
    await onDisk(text, 'nested boolean');
    await t.waitLog(from, /^settings applied · ok/);

    const field = async (key) => {
      t.keystroke('a', ['command']);
      await type(key);
      await enter();
    };
    await field('theme');
    t.keyCode(t.KEY.down);
    await enter();
    text = text.replace('false }', 'false },\n  "theme": "github-light"');
    await onDisk(text, 'enum');

    await field('fontsize');
    await type('200');
    await enter();
    await t.sleep(300);
    await onDisk(text, 'out of range');
    t.keystroke('a', ['command']);
    await type('16');
    await enter();
    text = text.replace('"github-light"', '"github-light",\n  "editor.fontSize": 16');
    await onDisk(text, 'number');
  } finally {
    writeFileSync(path, before);
  }
}
