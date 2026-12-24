// A click on a linked image (a README badge) in the Rich view opens its
// source, never the link in pome's own window (EDITOR_SPEC §12): the text
// typed next lands at the block's start. A real mouse click: the webview
// follows links on `click`, whatever `mousedown` did.
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir, osascript } from '../lib/macos.mjs';
import { execFileSync } from 'node:child_process';

/** Left click at `x, y` (screen points); the pointer then goes back. */
function click(x, y) {
  execFileSync('osascript', [
    '-l',
    'JavaScript',
    '-e',
    `ObjC.import('CoreGraphics');
     const back = $.CGEventGetLocation($.CGEventCreate(null));
     const post = (type, p) =>
       $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, type, p, $.kCGMouseButtonLeft));
     const p = $.CGPointMake(${x}, ${y});
     post($.kCGEventMouseMoved, p); delay(0.1);
     post($.kCGEventLeftMouseDown, p); delay(0.05);
     post($.kCGEventLeftMouseUp, p); delay(0.1);
     post($.kCGEventMouseMoved, back);`,
  ]);
}

export default async function richLink(t) {
  const keys = join(configDir(t.pome.home), 'keybindings.json');
  t.file(
    'badge.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="teal"/></svg>',
  );
  const block =
    '<p align="center"><a href="https://example.com/"><img src="badge.svg" width="600" height="400"></a></p>';
  const f = t.file('link.md', `Intro.\n\n${block}\n\nEnd.\n`);
  writeFileSync(keys, JSON.stringify([{ key: 'cmd+7', command: 'view.rich' }]) + '\n');
  try {
    const { pid } = await t.open([f]);
    const from = t.mark();
    t.keyCode(t.KEY.digit[7], ['command']);
    await t.waitLog(from, /^view · rich · editor$/);
    await t.sleep(1000); // the block drawn, its image loaded
    const [x, y, w] = osascript(
      `tell application "System Events" to tell (first process whose unix id is ${pid}) to get {position, size} of window 1`,
    )
      .split(',')
      .map(Number);
    click(x + w / 2, y + 300);
    await t.sleep(1500); // past the double-click delay, and a page load
    t.keystroke('X');
    await t.save('link.md', (s) => s.includes(`\n\nX${block}`), 'text typed at the clicked block');
  } finally {
    rmSync(keys, { force: true });
  }
}
