import type { Keybinding } from './keybindings';

/**
 * The native menus' accelerators (EDITOR_SPEC §10, `menu.rs`): the effective
 * keymap as Tauri accelerator strings, by command id. Only single strokes
 * with `Cmd` / `Ctrl` or an F-key: a menu key equivalent fires when the page
 * leaves a key alone, so a plain or `Alt` key typed in the editor must never
 * be one. Bindings that act only with the preview focused are left out (the
 * menu shows the general one). The last binding of a command wins, as in the
 * shortcut reference.
 */
export function menuAccelerators(bindings: readonly Keybinding[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const b of bindings) {
    const key = b.key.trim();
    if (/\s/.test(key)) continue; // a chord
    if (b.when && /(^|[^!])previewFocus/.test(b.when)) continue;
    const accel = toAccelerator(key);
    if (accel) out[b.command] = accel;
  }
  return out;
}

const MODIFIERS: Record<string, string> = {
  Mod: 'CmdOrCtrl',
  Cmd: 'Cmd',
  Meta: 'Cmd',
  Ctrl: 'Ctrl',
  Alt: 'Alt',
  Shift: 'Shift',
};

/** `Mod+Shift+P` → `CmdOrCtrl+Shift+P`; `null` when it can't be a menu key. */
export function toAccelerator(key: string): string | null {
  const m = /^((?:(?:Mod|Cmd|Meta|Ctrl|Alt|Shift)\+)*)(.+)$/.exec(key);
  if (!m) return null;
  const mods = (m[1] ?? '').split('+').filter(Boolean);
  const k = m[2] ?? '';
  if (k === '+' || k.includes('+')) return null;
  const command = mods.some((x) => x === 'Mod' || x === 'Cmd' || x === 'Meta' || x === 'Ctrl');
  if (!command && !/^F\d{1,2}$/.test(k)) return null;
  return [...mods.map((x) => MODIFIERS[x] ?? x), k.length === 1 ? k.toUpperCase() : k].join('+');
}
