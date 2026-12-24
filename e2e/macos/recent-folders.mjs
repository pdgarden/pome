// A closed window comes back with its tabs (EDITOR_SPEC §4.1, §4.2): from
// Open Recent Folder (`Cmd+R`) in another window, and, with every window closed
// (keep running), from File → Open Recent and Window → Reopen Closed Window.
// Clear Recently Opened forgets the folders.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir, dataDir, frontmost, osascript } from '../lib/macos.mjs';

export default async function recentFolders(t) {
  for (const d of ['project', 'other']) mkdirSync(t.path(d));
  const a = t.file('project/a.md', 'alpha\n');
  const b = t.file('project/b.md', 'beta\n');
  const other = t.file('other/o.md', 'other\n');
  const state = () => JSON.parse(readFileSync(join(dataDir(t.pome.home), 'state.json'), 'utf8'));

  const run = await t.open([other]);
  const menu = (path) =>
    osascript(`tell application "System Events" to tell (first process whose unix id is ${run.pid})
      click ${path}
    end tell`);
  // A window came up: wait for it, then for its focus.
  const window = async (from) => {
    await t.waitLog(from, /^preview first paint/);
    frontmost(run.pid);
    await t.sleep(500);
  };
  const close = async () => {
    t.keystroke('w', ['command', 'shift']);
    await t.sleep(1000);
  };
  // Both tabs, b active: typed in b, then in a.
  const bothTabs = async (mark, aText, bText) => {
    await t.toStart();
    t.keystroke(mark);
    await t.save('project/b.md', (x) => x === `${mark}${bText}`, `${mark} in b`);
    const from = t.mark();
    t.keyCode(t.KEY.digit[1], ['command']);
    await t.waitLog(from, /^tab · switch/, 3000);
    await t.sleep(250);
    await t.toStart();
    t.keystroke(mark);
    await t.save('project/a.md', (x) => x === `${mark}${aText}`, `${mark} in a`);
    t.keyCode(t.KEY.digit[2], ['command']);
    await t.sleep(400);
  };

  const recent =
    'menu 1 of menu item "Open Recent" of menu 1 of menu bar item "File" of menu bar 1';
  const clear = () => menu(`menu item "Clear Recently Opened" of ${recent}`);

  // Without the folders of the scenarios before this one.
  clear();
  let from = t.mark();
  await t.pome.command([a, b]);
  await window(from);
  await close();

  // From the other window: the folder closed last is selected.
  from = t.mark();
  t.keystroke('r', ['command']);
  await t.sleep(500);
  t.keyCode(t.KEY.return);
  await window(from);
  await bothTabs('X', 'alpha\n', 'beta\n');

  // No window left: the menus.
  await close();
  await close();
  from = t.mark();
  menu(`(first menu item of ${recent} whose name ends with "/project")`);
  await window(from);
  await bothTabs('Y', 'Xalpha\n', 'Xbeta\n');

  await close();
  from = t.mark();
  menu('menu item "Reopen Closed Window" of menu 1 of menu bar item "Window" of menu bar 1');
  await window(from);
  await bothTabs('Z', 'YXalpha\n', 'YXbeta\n');

  // `app.restoreFolderTabs` off: empty, with the finder.
  await close();
  const settings = join(configDir(t.pome.home), 'settings.json');
  const before = readFileSync(settings, 'utf8');
  try {
    writeFileSync(settings, '{ "defaultView": "split", "app.restoreFolderTabs": false }\n');
    await t.sleep(1000);
    from = t.mark();
    menu('menu item "Reopen Closed Window" of menu 1 of menu bar item "Window" of menu bar 1');
    await t.waitLog(from, /^finder · first rows/);
    t.keyCode(t.KEY.escape);
    await t.sleep(300);
  } finally {
    writeFileSync(settings, before);
  }

  await close();
  await t.until(() => state().folders.length === 2, 'the closed folders are not in state.json');
  clear();
  await t.until(() => state().folders.length === 0, 'folders left in state.json once cleared');
}
