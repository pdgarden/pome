// `pome other.md` with the app running opens a tab in it (single instance,
// EDITOR_SPEC §3, §4.1); `Cmd+W` closes it and the first tab is back.
import { frontmost } from '../lib/macos.mjs';

export default async function tabs(t) {
  const a = t.file('a.md', 'alpha\n');
  const b = t.file('b.md', 'beta\n');
  const run = await t.open([a]);

  const from = t.mark();
  const cmd = await t.pome.command([b]);
  t.assert(cmd.code === 0, `pome b.md exited with ${cmd.code}`);
  await t.waitLog(from, /^request served \(\d+ tabs\)/, 5000);
  await t.waitLog(from, /^preview first paint/, 5000);
  t.assert(t.pome.started.size === 1, 'a second app was started');
  frontmost(run.pid);
  await t.sleep(400);

  await t.toStart();
  t.keystroke('B');
  await t.save('b.md', (x) => x === 'Bbeta\n', 'Bbeta');
  t.assert(t.read('a.md') === 'alpha\n', 'typed into the wrong tab');

  t.keystroke('w', ['command']);
  await t.sleep(500);
  await t.toStart();
  t.keystroke('A');
  await t.save('a.md', (x) => x === 'Aalpha\n', 'Aalpha');
}
