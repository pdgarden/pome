// Killed with unsaved changes: the next start restores them from the crash
// backup, with its banner, and they can be saved (EDITOR_SPEC §4.2).
export default async function crashBackup(t) {
  const f = t.file('crash.md', 'saved\n');
  const run = await t.open([f]);
  await t.toEnd();
  t.keystroke('unsaved words');
  await t.waitLog(run.from, /^crash backup written/, 5000);
  await t.pome.killAll(); // SIGKILL: no chance to save or clean up
  await t.sleep(500);
  t.assert(t.read('crash.md') === 'saved\n', 'file changed before the crash');

  await t.open([f], /^banner: restored from crash backup/);
  const text = await t.save('crash.md', (x) => x.includes('unsaved words'));
  t.assert(text === 'saved\nunsaved words\n', `unexpected text ${JSON.stringify(text)}`);
}
