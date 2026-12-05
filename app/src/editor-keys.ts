/**
 * One source for editing keys (EDITOR_SPEC §12): CodeMirror's keymap is
 * built from the keymap's `editor: true` entries, so the palette, the
 * shortcut reference and the keys can't disagree, and rebinding
 * (`keybindings.json`, step 24) works for them too. CodeMirror's own
 * navigation / deletion keys (`standardKeymap`, emacs keys on macOS) follow.
 */
import type { Command as CmCommand, KeyBinding } from '@codemirror/view';
import { EDIT_COMMANDS } from './edit-commands';
import { keyToken, type Keybinding } from './keybindings';

const MODIFIERS: Record<string, string> = {
  mod: 'Mod',
  ctrl: 'Ctrl',
  control: 'Ctrl',
  cmd: 'Meta',
  meta: 'Meta',
  win: 'Meta',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
};

/** `Mod+Shift+\` → `Mod-Shift-\`, `Mod+Alt+K D` → `Mod-Alt-k d`, `Alt+Up` → `Alt-ArrowUp`. */
export function toCodeMirrorKey(key: string): string {
  return key
    .trim()
    .split(/\s+/)
    .map((stroke) => {
      const tokens = stroke.endsWith('++')
        ? [...stroke.slice(0, -2).split('+'), '+']
        : stroke.split('+');
      const last = tokens.pop() ?? '';
      const mods = tokens.map((m) => {
        const cm = MODIFIERS[m.toLowerCase()];
        if (!cm) throw new Error(`unknown modifier "${m}" in "${key}"`);
        return cm;
      });
      const { key: name } = keyToken(last);
      return [...mods, name].join('-');
    })
    .join(' ');
}

const BY_ID = new Map(EDIT_COMMANDS.map((c) => [c.id, c.run as CmCommand]));

/**
 * CodeMirror bindings of the keymap's editing entries. Later keymap entries
 * win (as in the dispatcher): CodeMirror runs the first binding that handles
 * the key, so the list is reversed.
 */
export function editorKeymap(
  keymap: readonly Keybinding[],
  /** A binding's `when` holds now (user bindings may have one). */
  holds: (when: string) => boolean = () => true,
): KeyBinding[] {
  const out: KeyBinding[] = [];
  for (const b of keymap) {
    const command = b.editor ? BY_ID.get(b.command) : undefined;
    if (!command) continue;
    const when = b.when;
    const run: CmCommand = when ? (v) => holds(when) && command(v) : command;
    try {
      const key = toCodeMirrorKey(b.key);
      // With a command modifier, the webview's own action (native undo in a
      // `contenteditable`) never runs, even when the command does nothing.
      // `Escape` / `Tab` / `Alt` keys pass on when unhandled.
      out.push({ key, run, preventDefault: /\b(?:Mod|Ctrl|Meta)-/.test(key) });
    } catch (e) {
      console.error(`ignored editor keybinding ${b.key} → ${b.command}:`, e);
    }
  }
  return out.reverse();
}
