// Punctuation shortcuts on the French layout (EDITOR_SPEC §12), with the
// real keyboard events of WKWebView: `⌘⇧:` types `/` = `Mod+/` (toggle
// comment), `⌘⌥⇧)` types `]` = `Mod+]` (indent). Skipped on other layouts.
import { keyboardLayout } from '../lib/macos.mjs';

export default async function layoutKeys(t) {
  const layout = keyboardLayout();
  if (layout !== 'French') t.skip(`layout "${layout}", needs French`);
  const f = t.file('keys.md', 'comment me\n');
  await t.open([f]);
  await t.toStart();
  t.keyCode(47, ['command', 'shift']); // the `:` key (US `.`)
  await t.save('keys.md', (x) => x.includes('<!--'), 'a comment (⌘⇧: = Mod+/)');
  t.keyCode(27, ['command', 'option', 'shift']); // the `)` key (US `-`)
  await t.save('keys.md', (x) => /^\s+<!--/.test(x), 'an indented line (⌘⌥⇧) = Mod+])');
}
