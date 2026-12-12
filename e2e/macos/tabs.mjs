// `pome other.md` with the app running opens a tab in it (single instance,
// EDITOR_SPEC §3, §4.1); `Cmd+1` / `Cmd+2` walk the tabs left / right and
// wrap (P1, physical digits); `Cmd+W` closes one and the other is back.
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

  // Tabs a | b, b active: previous → a, next → b, next wraps → a, previous wraps → b.
  const step = async (d, name) => {
    const from = t.mark();
    t.keyCode(t.KEY.digit[d], ['command']);
    await t.waitLog(from, /^tab · switch/, 3000).catch(() => {
      throw new Error(`Cmd+${d}: no tab switch (${name})`);
    });
    await t.sleep(250);
  };
  await step(1, 'to a');
  await t.toStart();
  t.keystroke('X');
  await t.save('a.md', (x) => x === 'Xalpha\n', 'Xalpha');
  await step(2, 'to b');
  await step(2, 'wrap to a');
  await step(1, 'wrap to b');
  await t.toStart();
  t.keystroke('Y');
  await t.save('b.md', (x) => x === 'YBbeta\n', 'YBbeta');

  t.keystroke('w', ['command']);
  await t.sleep(500);
  await t.toStart();
  t.keystroke('A');
  await t.save('a.md', (x) => x === 'AXalpha\n', 'AXalpha');
}
