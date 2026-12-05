/**
 * Keybinding dispatcher (EDITOR_SPEC §12): the one place where app shortcuts
 * are matched, for keys typed in the editor and keys forwarded by the preview
 * iframe (§7).
 *
 * Precedence: the dispatcher runs first (window capture phase) but only knows
 * app commands; editing keys (undo, cursor moves, indent…) stay in
 * CodeMirror's keymap. They are listed here with `editor: true` so the palette
 * and the shortcut reference show them, and the dispatcher skips them.
 */
import type { CommandRegistry, Context } from './commands';
import { evaluateWhen } from './commands';

export interface Keybinding {
  /** `Mod+Shift+P`, `F6`, chord `Mod+Alt+K Z` (strokes separated by a space). */
  key: string;
  command: string;
  when?: string;
  /**
   * Handled by CodeMirror's keymap (built from these entries, `editor-keys.ts`),
   * so only while the editor has focus; the dispatcher skips them.
   */
  editor?: boolean;
  /** Default bindings of one platform only (`defaultKeymapFor`). */
  os?: 'mac' | 'other';
  /** From `keybindings.json` (line of its entry). */
  user?: { line: number };
}

/** The parts of a `KeyboardEvent` the dispatcher reads. */
export interface KeyEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
  getModifierState?: (key: string) => boolean;
}

type KeyKind = 'letter' | 'digit' | 'punct' | 'named';

export interface Stroke {
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
  kind: KeyKind;
  /** Event only: the single character produced (`/`, `]`, `&`), if any. */
  char?: string;
  /** Event only: the US character of the physical key (`BracketRight` → `]`). */
  physical?: string;
}

/** US characters of the punctuation keys (`KeyboardEvent.code`). */
const PHYSICAL_PUNCT: Record<string, string> = {
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
};

const MODIFIER_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'AltGraph',
  'CapsLock',
  'Fn',
  'OS',
]);

const NAMED: Record<string, string> = {
  esc: 'Escape',
  escape: 'Escape',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  space: 'Space',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
};

const isAsciiLetter = (c: string): boolean => /^[a-z]$/i.test(c);
const isSingleChar = (s: string): boolean => [...s].length === 1;

export function keyToken(token: string): { key: string; kind: KeyKind } {
  if (isSingleChar(token)) {
    if (isAsciiLetter(token)) return { key: token.toLowerCase(), kind: 'letter' };
    if (/^\d$/.test(token)) return { key: token, kind: 'digit' };
    return { key: token, kind: 'punct' };
  }
  const named =
    NAMED[token.toLowerCase()] ?? (/^f\d{1,2}$/i.test(token) ? token.toUpperCase() : null);
  if (!named) throw new Error(`unknown key "${token}"`);
  return { key: named, kind: 'named' };
}

/** Parses one stroke (`Mod+Shift+/`); `Mod` = `Cmd` on macOS, `Ctrl` elsewhere. */
export function parseStroke(text: string, mac: boolean): Stroke {
  // A trailing `+` is the `+` key itself (`Mod++`).
  const tokens = text.endsWith('++') ? [...text.slice(0, -2).split('+'), '+'] : text.split('+');
  const keyText = tokens.pop();
  if (!keyText) throw new Error(`no key in "${text}"`);
  const s: Stroke = { ctrl: false, meta: false, alt: false, shift: false, ...keyToken(keyText) };
  for (const m of tokens) {
    switch (m.toLowerCase()) {
      case 'mod':
        if (mac) s.meta = true;
        else s.ctrl = true;
        break;
      case 'ctrl':
      case 'control':
        s.ctrl = true;
        break;
      case 'cmd':
      case 'meta':
      case 'win':
        s.meta = true;
        break;
      case 'alt':
      case 'option':
        s.alt = true;
        break;
      case 'shift':
        s.shift = true;
        break;
      default:
        throw new Error(`unknown modifier "${m}" in "${text}"`);
    }
  }
  return s;
}

export function parseKeybinding(text: string, mac: boolean): Stroke[] {
  return text
    .trim()
    .split(/\s+/)
    .map((s) => parseStroke(s, mac));
}

/**
 * The stroke an event stands for (§12 keyboard layouts), or `null` for a
 * modifier alone:
 * - digits on the physical key (`Digit1`), since AZERTY needs `Shift` to type them;
 * - letters and punctuation on the character produced (`key`);
 * - letters fall back to the physical key when the layout produces a
 *   non-Latin letter (Cyrillic `ы` on `KeyS` = `S`), or a macOS `Option`
 *   character / dead key (`⌥⌘K` gives `˚`).
 * `char` and `physical` keep the character and the punctuation key's US
 * position for `strokeMatches` (a digit key typing `(`, a dead key).
 */
export function eventStroke(e: KeyEventLike, mac: boolean): Stroke | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  const mods = { ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, shift: e.shiftKey };
  const extra: Pick<Stroke, 'char' | 'physical'> = {};
  if (isSingleChar(e.key) && e.key !== ' ') extra.char = e.key;
  const physicalPunct = PHYSICAL_PUNCT[e.code];
  if (physicalPunct) extra.physical = physicalPunct;
  const digit = /^Digit(\d)$/.exec(e.code);
  if (digit?.[1]) return { ...mods, ...extra, key: digit[1], kind: 'digit' };
  const physical = /^Key([A-Z])$/.exec(e.code)?.[1]?.toLowerCase();
  if (isSingleChar(e.key)) {
    if (isAsciiLetter(e.key))
      return { ...mods, ...extra, key: e.key.toLowerCase(), kind: 'letter' };
    if (physical && (/\p{L}/u.test(e.key) || (mac && e.altKey))) {
      return { ...mods, ...extra, key: physical, kind: 'letter' };
    }
    if (e.key === ' ') return { ...mods, key: 'Space', kind: 'named' };
    return { ...mods, ...extra, key: e.key, kind: 'punct' };
  }
  if ((e.key === 'Dead' || e.key === 'Unidentified') && physical) {
    return { ...mods, key: physical, kind: 'letter' };
  }
  if (e.key === 'Dead' || e.key === 'Unidentified') {
    return { ...mods, ...extra, key: e.key, kind: 'named' };
  }
  return { ...mods, key: e.key, kind: 'named' };
}

/**
 * AltGr rule (§12): on Windows / Linux, `Ctrl+Alt+key` typing a character
 * (`@`, `€`, `ł`…) is text input, never a shortcut. Plain Latin letters and
 * digits (`Ctrl+Alt+K` on US) are not text, so the chord prefix still works.
 */
export function isAltGrText(e: KeyEventLike, mac: boolean): boolean {
  if (mac) return false;
  if (e.getModifierState?.('AltGraph')) return true;
  return e.ctrlKey && e.altKey && !e.metaKey && isSingleChar(e.key) && !/^[a-z0-9]$/i.test(e.key);
}

/**
 * Whether an event stroke matches a binding's stroke (§12):
 * - punctuation without `Shift` / `Alt` in the binding = the key typing that
 *   character, whatever `Shift` (and on macOS `Option`) it takes: `Mod+/` is
 *   `⌘⇧:` on AZERTY, `Mod+]` is `⌘⌥⇧)` on a French Mac;
 * - punctuation with `Shift` or `Alt` in the binding (`Mod+Shift+]`,
 *   `Mod+Alt+[`) = the physical key at that US position, modifiers exact,
 *   since those modifiers change the character typed;
 * - letters, digits and named keys: key and modifiers exact.
 */
export function strokeMatches(binding: Stroke, ev: Stroke, mac: boolean): boolean {
  if (binding.ctrl !== ev.ctrl || binding.meta !== ev.meta) return false;
  if (binding.kind === 'punct') {
    if (binding.shift || binding.alt) {
      return ev.physical === binding.key && binding.shift === ev.shift && binding.alt === ev.alt;
    }
    if ((ev.char ?? (ev.kind === 'punct' ? ev.key : undefined)) !== binding.key) return false;
    return mac || !ev.alt;
  }
  if (binding.key !== ev.key || binding.kind !== ev.kind) return false;
  return binding.alt === ev.alt && binding.shift === ev.shift;
}

const MAC_KEYS: Record<string, string> = {
  Escape: 'Esc',
  Enter: '↩',
  Backspace: '⌫',
  Delete: '⌦',
  Tab: '⇥',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
};

function formatStroke(s: Stroke, mac: boolean): string {
  const key = s.kind === 'letter' ? s.key.toUpperCase() : s.key;
  if (mac) {
    return (
      (s.ctrl ? '⌃' : '') +
      (s.alt ? '⌥' : '') +
      (s.shift ? '⇧' : '') +
      (s.meta ? '⌘' : '') +
      (MAC_KEYS[key] ?? key)
    );
  }
  const parts = [s.ctrl && 'Ctrl', s.meta && 'Win', s.alt && 'Alt', s.shift && 'Shift'].filter(
    Boolean,
  );
  return [...parts, key.startsWith('Arrow') ? key.slice(5) : key].join('+');
}

/** Platform display of a binding: `⌥⌘K T` on macOS, `Ctrl+Alt+K T` elsewhere. */
export function formatKeybinding(text: string, mac: boolean): string {
  return parseKeybinding(text, mac)
    .map((s) => formatStroke(s, mac))
    .join(' ');
}

/**
 * The bindings that act only with the preview focused (a `when` requiring
 * `previewFocus`), one per key (the last one wins, as in dispatch), in keymap
 * order: what the preview's help overlay lists.
 */
export function previewBindings(keymap: readonly Keybinding[]): Keybinding[] {
  const byKey = new Map<string, Keybinding>();
  for (const b of keymap) {
    if (b.editor || !b.when) continue;
    const requires = b.when.split('||').every((alt) => /(^|&&)\s*previewFocus\s*(&&|$)/.test(alt));
    if (!requires) continue;
    byKey.delete(b.key);
    byKey.set(b.key, b);
  }
  return [...byKey.values()].sort((a, b) => keymap.indexOf(a) - keymap.indexOf(b));
}

interface Compiled {
  binding: Keybinding;
  strokes: Stroke[];
}

export interface DispatcherOptions {
  registry: CommandRegistry;
  context: () => Context;
  keymap: Keybinding[];
  mac: boolean;
  /** Status bar hint during a chord (`null` clears it). */
  onHint: (text: string | null) => void;
  /** How long "not a command" stays, ms. */
  hintMs?: number;
}

export class KeybindingDispatcher {
  private compiled: Compiled[] = [];
  private pending: Stroke | null = null;
  private hintTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly o: DispatcherOptions) {
    this.setKeymap(o.keymap);
  }

  /** Replaces the keymap (defaults + `keybindings.json`, `user-keys.ts`). */
  setKeymap(keymap: Keybinding[]): void {
    this.compiled = [];
    for (const binding of keymap) {
      try {
        this.compiled.push({ binding, strokes: parseKeybinding(binding.key, this.o.mac) });
      } catch (e) {
        console.error(`ignored keybinding ${binding.key} → ${binding.command}:`, e);
      }
    }
    this.cancelChord();
  }

  /** The bindings that parsed, in keymap order. */
  bindings(): Keybinding[] {
    return this.compiled.map((c) => c.binding);
  }

  /** The shortcut shown for a command (last binding wins, as in dispatch). */
  keyFor(command: string): string | undefined {
    const found = this.compiled.findLast((c) => c.binding.command === command);
    return found && formatKeybinding(found.binding.key, this.o.mac);
  }

  get chordPending(): boolean {
    return this.pending !== null;
  }

  cancelChord(): void {
    if (!this.pending) return;
    this.pending = null;
    this.hint(null);
  }

  /** Handles a keydown; `true` = consumed (the caller prevents the default). */
  dispatch(e: KeyEventLike): boolean {
    if (e.isComposing) return false;
    const ev = eventStroke(e, this.o.mac);
    if (!ev) return false;
    if (isAltGrText(e, this.o.mac)) {
      this.cancelChord();
      return false;
    }
    const ctx = this.o.context();

    const prefix = this.pending;
    if (prefix) {
      this.pending = null;
      const hit = this.find(
        ctx,
        (s) =>
          s.length === 2 &&
          strokeMatches(s[0] as Stroke, prefix, this.o.mac) &&
          strokeMatches(s[1] as Stroke, ev, this.o.mac),
      );
      if (hit) {
        this.hint(null);
        this.o.registry.execute(hit.binding.command);
      } else if (ev.key === 'Escape' && !ev.ctrl && !ev.meta && !ev.alt) {
        this.hint(null);
      } else {
        const chord = `${formatStroke(prefix, this.o.mac)} ${formatStroke(ev, this.o.mac)}`;
        this.hint(`The key combination (${chord}) is not a command.`, this.o.hintMs ?? 3000);
      }
      return true; // the second key of a chord never reaches the editor
    }

    const hit = this.find(
      ctx,
      (s) => s.length === 1 && strokeMatches(s[0] as Stroke, ev, this.o.mac),
    );
    if (hit) {
      this.o.registry.execute(hit.binding.command);
      return true;
    }
    // `when` clauses of chords are checked on the full chord, as in VS Code.
    const isPrefix = this.compiled.some(
      (c) =>
        !c.binding.editor &&
        c.strokes.length === 2 &&
        strokeMatches(c.strokes[0] as Stroke, ev, this.o.mac),
    );
    if (isPrefix) {
      this.pending = ev;
      this.hint(`(${formatStroke(ev, this.o.mac)}) was pressed. Waiting for second key of chord…`);
      return true;
    }
    return false;
  }

  /**
   * Last matching binding whose own `when` and command's `when` hold. An
   * editing binding (CodeMirror's) met first while the editor has focus
   * wins: the key is left to the editor (a user's rebinding of an app key
   * to an editing command, `keybindings.json`).
   */
  private find(ctx: Context, match: (strokes: Stroke[]) => boolean): Compiled | undefined {
    for (let i = this.compiled.length - 1; i >= 0; i--) {
      const c = this.compiled[i] as Compiled;
      if (!match(c.strokes) || !evaluateWhen(c.binding.when, ctx)) continue;
      if (c.binding.editor) {
        if (ctx.editorFocus) return undefined;
        continue;
      }
      if (this.o.registry.isEnabled(c.binding.command, ctx)) return c;
    }
    return undefined;
  }

  private hint(text: string | null, clearAfterMs?: number): void {
    clearTimeout(this.hintTimer);
    this.o.onHint(text);
    if (text !== null && clearAfterMs !== undefined) {
      this.hintTimer = setTimeout(() => this.o.onHint(null), clearAfterMs);
    }
  }
}
