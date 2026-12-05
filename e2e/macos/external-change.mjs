// External changes (EDITOR_SPEC §4.4): a clean buffer reloads silently, a
// dirty one shows the "changed on disk" banner and keeps the user's text.
import { writeFileSync } from 'node:fs';

export default async function externalChange(t) {
  const f = t.file('ext.md', 'one\n');
  await t.open([f]);

  let from = t.mark();
  writeFileSync(f, 'two\nthree\n');
  await t.waitLog(from, /^reloaded from disk/, 5000);
  await t.toEnd();
  t.keystroke('X');
  const text = await t.save('ext.md', (x) => x.includes('X'));
  t.assert(text === 'two\nthree\nX\n', `clean reload: unexpected text ${JSON.stringify(text)}`);
  await t.sleep(500);

  // Dirty: the banner, never an overwrite.
  t.keystroke('Y');
  await t.sleep(300);
  from = t.mark();
  writeFileSync(f, 'four\n');
  await t.waitLog(from, /^banner: file changed on disk/, 5000);
  t.assert(
    !t.logLines(from).some((l) => l.what.startsWith('reloaded from disk')),
    'dirty buffer reloaded',
  );
  await t.sleep(500);
  t.assert(t.read('ext.md') === 'four\n', 'file on disk changed by the app');
}
