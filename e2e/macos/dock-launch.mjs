// A launch from the Dock (no argument, cwd `/`) opens the last folder used with
// its tabs, never the home folder (EDITOR_SPEC §3); a home folder isn't indexed
// before a search in every folder (FINDER_SPEC §5.1).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default async function dockLaunch(t) {
  const home = t.pome.home;
  mkdirSync(join(home, 'docs'), { recursive: true });
  writeFileSync(join(home, 'docs/inhome.md'), 'home\n');
  const quit = async (run) => {
    t.keystroke('q', ['command']);
    await t.until(() => run.child.exitCode !== null, 'the app did not quit');
  };

  let run = await t.open([t.file('last.md', 'last\n')]);
  await quit(run);

  // The home folder: browsed without an index.
  run = await t.open([home], /^finder · first rows/);
  await t.sleep(1000);
  const indexed = () => t.logLines(run.from).some((l) => /^finder index/.test(l.what));
  t.assert(!indexed(), 'the home folder was indexed just to browse it');
  t.keystroke('u', ['control']);
  t.keystroke('inhome');
  await t.waitLog(run.from, /^finder index · 1 listed/);
  t.keyCode(t.KEY.escape);
  await t.sleep(300);
  await quit(run);

  // Closed last, but home is skipped: the folder before it, with its tab.
  run = await t.open([], /^preview first paint/, '/');
  await t.toStart();
  t.keystroke('Q');
  await t.save('last.md', (x) => x === 'Qlast\n', 'Qlast');

  // Kept running with no window, the Dock icon clicked: the same.
  t.keystroke('w', ['command', 'shift']);
  await t.sleep(1000);
  const from = t.mark();
  // By process id: never the pome the user has open.
  const js = `
    ObjC.import('Foundation');
    const code = (s) => [...s].reduce((n, c) => n * 256 + c.charCodeAt(0), 0);
    const to = $.NSAppleEventDescriptor.descriptorWithProcessIdentifier(${run.pid});
    const event = $.NSAppleEventDescriptor
      .appleEventWithEventClassEventIDTargetDescriptorReturnIDTransactionID(
        code('aevt'), code('rapp'), to, -1, 0);
    event.sendEventWithOptionsTimeoutError(1, 5, null);`;
  execFileSync('osascript', ['-l', 'JavaScript', '-e', js]);
  await t.waitLog(from, /^preview first paint/);
  await t.sleep(500);
  await t.toStart();
  t.keystroke('R');
  await t.save('last.md', (x) => x === 'RQlast\n', 'RQlast');
  await quit(run);
}
