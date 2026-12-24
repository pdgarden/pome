// The outline panel (EDITOR_SPEC §5.6): `Cmd+Shift+E` shows it in the Editor
// and writes `editor.outline`; a new heading reaches the list; Split and Zen
// hide it and it comes back by itself; still there after a restart, in Rich;
// in Split the key says so and only the setting changes. Its right edge
// dragged with a real mouse: `editor.outlineWidth` on disk.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir, osascript } from '../lib/macos.mjs';

/** Left button drag from `x, y` to `x + dx, y` (screen points); the pointer then goes back. */
function drag(x, y, dx) {
  execFileSync('osascript', [
    '-l',
    'JavaScript',
    '-e',
    `ObjC.import('CoreGraphics');
     const back = $.CGEventGetLocation($.CGEventCreate(null));
     const post = (type, x) =>
       $.CGEventPost($.kCGHIDEventTap,
         $.CGEventCreateMouseEvent(null, type, $.CGPointMake(x, ${y}), $.kCGMouseButtonLeft));
     post($.kCGEventMouseMoved, ${x}); delay(0.1);
     post($.kCGEventLeftMouseDown, ${x}); delay(0.1);
     for (let i = 1; i <= 10; i++) { post($.kCGEventLeftMouseDragged, ${x} + ${dx} * i / 10); delay(0.02); }
     post($.kCGEventLeftMouseUp, ${x} + ${dx}); delay(0.1);
     $.CGEventPost($.kCGHIDEventTap,
       $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, back, $.kCGMouseButtonLeft));`,
  ]);
}

export default async function outline(t) {
  const settings = join(configDir(t.pome.home), 'settings.json');
  const keys = join(configDir(t.pome.home), 'keybindings.json');
  const before = readFileSync(settings, 'utf8');
  const setting = () =>
    /"editor\.outline":\s*(true|false)/.exec(readFileSync(settings, 'utf8'))?.[1];
  const f = t.file('outline.md', '# One\n\n## Two\n\ntext\n');
  const toggle = () => t.keystroke('e', ['command', 'shift']);
  const zen = () => {
    t.keystroke('k', ['command', 'option']);
    t.keystroke('z');
  };
  const digit = (d) => () => t.keyCode(t.KEY.digit[d], ['command']);
  const step = async (name, press, pattern) => {
    const from = t.mark();
    press();
    await t.waitLog(from, pattern, 3000).catch(() => {
      const got = t.logLines(from).map((l) => l.what);
      throw new Error(`${name}: expected ${pattern}, got ${JSON.stringify(got)}`);
    });
    await t.sleep(300);
  };
  const SHOWN = /^outline · shown$/;
  const HIDDEN = /^outline · hidden$/;
  try {
    writeFileSync(settings, '{ "defaultView": "editor" }\n');
    writeFileSync(
      keys,
      JSON.stringify([
        { key: 'cmd+7', command: 'view.rich' },
        { key: 'cmd+8', command: 'view.editor' },
        { key: 'cmd+9', command: 'view.split' },
      ]) + '\n',
    );
    await t.open([f], /^editor first paint/);
    await step('Cmd+Shift+E', toggle, /^outline · 2 headings$/);
    await t.until(() => setting() === 'true', 'editor.outline: true not on disk');
    await t.toEnd();
    await step(
      'a new heading',
      () => {
        for (const c of '## x') t.keystroke(c);
      },
      /^outline · 3 headings$/,
    );
    await t.save(
      'outline.md',
      (s) => s === '# One\n\n## Two\n\ntext\n## x\n',
      'only the heading typed',
    );
    await step('Split', digit(9), HIDDEN);
    await step('Editor', digit(8), SHOWN);
    await step('Rich', digit(7), /^view · rich/);
    await step('Zen on', zen, HIDDEN);
    await step('Zen off', zen, SHOWN);
    await t.pome.killAll();
    await t.sleep(300);
    const again = await t.open([f], /^editor first paint/);
    await t.waitLog(again.from, /^outline · 3 headings$/);
    await step('Split', digit(9), HIDDEN);
    const from = t.mark();
    toggle();
    await t.until(() => setting() === 'false', 'editor.outline: false not on disk');
    toggle();
    await t.until(() => setting() === 'true', 'editor.outline: true again not on disk');
    await t.sleep(300);
    t.assert(!t.logLines(from).some((l) => SHOWN.test(l.what)), 'the panel showed in Split');
    await step('Editor', digit(8), SHOWN);
    const [x, y, , h] = osascript(
      `tell application "System Events" to tell (first process whose unix id is ${again.pid}) to get {position, size} of window 1`,
    )
      .split(',')
      .map(Number);
    drag(x + 240, y + h / 2, 60);
    const width = () =>
      Number(/"editor\.outlineWidth":\s*(\d+)/.exec(readFileSync(settings, 'utf8'))?.[1]);
    await t.until(() => Math.abs(width() - 300) <= 2, 'editor.outlineWidth: 300 not on disk');
    await step('Cmd+Shift+E', toggle, HIDDEN);
  } finally {
    writeFileSync(settings, before);
    rmSync(keys, { force: true });
  }
}
