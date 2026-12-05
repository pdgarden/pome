// Scroll sync in Split (EDITOR_SPEC §9): scrolling either pane brings the
// other to the same block (`sync ·` lines: top lines of both panes).
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../lib/macos.mjs';

const F6 = 97;

/** Top lines of both panes at the end of the last scroll gesture. */
async function lastSync(t, from) {
  await t.waitLog(from, /^sync · /, 5000);
  await t.sleep(600);
  const l = t
    .logLines(from)
    .filter((x) => x.what.startsWith('sync · '))
    .at(-1);
  const m = /editor line ([\d.]+) · preview line ([\d.]+)/.exec(l.what);
  t.assert(m, `no positions in "${l.what}"`);
  return { editor: Number(m[1]), preview: Number(m[2]), what: l.what };
}

function close(t, s, who) {
  // Same block: within a few lines, or 3 % of the position (long blocks).
  const ok = Math.abs(s.editor - s.preview) <= Math.max(5, s.editor * 0.03);
  t.assert(ok, `${who}: panes apart (${s.what})`);
}

export default async function scrollSync(t) {
  const f = join(t.dir, 'long.md');
  copyFileSync(join(ROOT, 'bench/docs/mixed-2000.md'), f);
  await t.open([f]);

  let from = t.mark();
  for (let i = 0; i < 15; i++) {
    t.keyCode(t.KEY.pageDown);
    await t.sleep(60);
  }
  const editorDriven = await lastSync(t, from);
  t.assert(editorDriven.editor > 200, `editor barely scrolled (${editorDriven.what})`);
  close(t, editorDriven, 'editor drives');

  // The preview drives (focus it with F6).
  t.keyCode(F6);
  await t.sleep(300);
  from = t.mark();
  for (let i = 0; i < 10; i++) {
    t.keyCode(t.KEY.pageDown);
    await t.sleep(60);
  }
  const previewDriven = await lastSync(t, from);
  t.assert(
    previewDriven.preview > editorDriven.preview + 50,
    `preview didn't scroll (${previewDriven.what})`,
  );
  close(t, previewDriven, 'preview drives');
}
