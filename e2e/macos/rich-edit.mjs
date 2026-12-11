// Writing in Rich (RICH_SPEC §4, §7): `rich.enabled` turned on, `Cmd+5`,
// typing next to hidden markers, the slash menu (`/tab` + Return inserts a
// table, one `Cmd+Z` restores the empty line, `/h2` a heading), then save:
// the markdown on disk is exactly what was typed (no table, no `/tab`).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '../lib/macos.mjs';

export default async function richEdit(t) {
  const settings = join(configDir(t.pome.home), 'settings.json');
  const f = t.file('slash.md', '# Doc\n\nIntro with **bold**.\n');
  await t.open([f]);
  try {
    const on = t.mark();
    writeFileSync(settings, '{ "defaultView": "split", "rich.enabled": true }\n');
    await t.waitLog(on, /settings changed/, 5000);
    await t.sleep(500);
    const rich = t.mark();
    t.keyCode(t.KEY.digit[5], ['command']);
    await t.waitLog(rich, /^view · rich · editor$/, 3000);
    await t.sleep(300);

    // Typing at the end of a paragraph whose `**` are hidden.
    await t.toEnd();
    t.keyCode(t.KEY.up);
    await t.sleep(100);
    t.keyCode(t.KEY.end);
    await t.sleep(100);
    t.keystroke(' More *text*.');
    t.keyCode(t.KEY.return);
    t.keyCode(t.KEY.return);
    await t.sleep(200);

    // `/tab` + Return: a table (its first cell selected); one `Cmd+Z`: the
    // empty line back (before any save: saving adds the final newline as
    // its own undo step).
    t.keystroke('/tab');
    await t.sleep(700);
    t.keyCode(t.KEY.return);
    await t.sleep(400);
    t.keystroke('z', ['command']);
    await t.sleep(300);

    // `/h2` + Return: a heading, then its text.
    t.keystroke('/h2');
    await t.sleep(700);
    t.keyCode(t.KEY.return);
    await t.sleep(200);
    t.keystroke('Title');
    const text = await t.save('slash.md', (x) => x.includes('Title'), 'the heading');
    const want = '# Doc\n\nIntro with **bold**. More *text*.\n\n## Title\n';
    t.assert(text === want, `unexpected text on disk: ${JSON.stringify(text)}`);
  } finally {
    writeFileSync(settings, '{ "defaultView": "split" }\n');
  }
}
