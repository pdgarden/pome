// Open a file, edit, save: the text is on disk, written atomically (no
// temporary file left beside it). EDITOR_SPEC §4.2.
import { readdirSync } from 'node:fs';

export default async function openSave(t) {
  const f = t.file('note.md', '# Note\n\nFirst line.\n');
  await t.open([f]);
  await t.toEnd();
  t.keystroke('Typed by e2e.');
  const text = await t.save('note.md', (x) => x.includes('Typed by e2e.'));
  t.assert(
    text === '# Note\n\nFirst line.\nTyped by e2e.\n',
    `unexpected text on disk: ${JSON.stringify(text)}`,
  );
  const files = readdirSync(t.dir);
  t.assert(files.length === 1, `files left beside the document: ${files.join(', ')}`);
}
