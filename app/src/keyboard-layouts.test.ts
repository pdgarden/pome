/**
 * Keyboard layout tests (EDITOR_SPEC §12, §13.4): every default binding, typed
 * the way a user of US, French AZERTY and German QWERTZ keyboards types it on
 * macOS and on Windows / Linux, resolves to its own command, through the
 * matcher shared by the dispatcher and CodeMirror's punctuation keys
 * (`strokeMatches`).
 *
 * Events follow WebKit / Chromium: `key` = the character produced with Shift
 * and Option (macOS) applied, `code` = the physical key. The French Mac rows
 * were recorded in a WKWebView (step 30, System Events key codes); the
 * others come from the layouts' charts.
 */
import { describe, expect, it } from 'vitest';
import { evaluateWhen, type Context } from './commands';
import { editorKeymap } from './editor-keys';
import {
  eventStroke,
  isAltGrText,
  parseKeybinding,
  strokeMatches,
  type Keybinding,
  type KeyEventLike,
  type Stroke,
} from './keybindings';
import { defaultKeymapFor } from './keymap';

/** How a character is typed: physical key + Shift / Alt (Option on macOS, AltGr elsewhere). */
interface Typed {
  code: string;
  shift?: boolean;
  alt?: boolean;
}

interface Layout {
  name: string;
  mac: boolean;
  /** Bound punctuation characters (and a few neighbours) → how to type them. */
  chars: Record<string, Typed>;
  /** Letters not on `Key<letter>`. */
  letters?: Record<string, string>;
  /** Character of each digit key without Shift (index = digit). */
  digitBase: string;
}

const US_CHARS: Record<string, Typed> = {
  '/': { code: 'Slash' },
  '?': { code: 'Slash', shift: true },
  '[': { code: 'BracketLeft' },
  '{': { code: 'BracketLeft', shift: true },
  ']': { code: 'BracketRight' },
  '}': { code: 'BracketRight', shift: true },
  '\\': { code: 'Backslash' },
  '|': { code: 'Backslash', shift: true },
  ',': { code: 'Comma' },
  '<': { code: 'Comma', shift: true },
  '.': { code: 'Period' },
  '=': { code: 'Equal' },
  '+': { code: 'Equal', shift: true },
  '-': { code: 'Minus' },
  _: { code: 'Minus', shift: true },
  ';': { code: 'Semicolon' },
  ':': { code: 'Semicolon', shift: true },
};

/** AZERTY letters: A ↔ Q, Z ↔ W swapped, M on the US `;` key. */
const AZERTY_LETTERS = { a: 'KeyQ', q: 'KeyA', z: 'KeyW', w: 'KeyZ', m: 'Semicolon' };
/** QWERTZ: Y ↔ Z swapped. */
const QWERTZ_LETTERS = { z: 'KeyY', y: 'KeyZ' };

const LAYOUTS: Layout[] = [
  { name: 'US (macOS)', mac: true, chars: US_CHARS, digitBase: '0123456789' },
  { name: 'US (Windows / Linux)', mac: false, chars: US_CHARS, digitBase: '0123456789' },
  {
    // Recorded in a WKWebView (French layout, macOS 26).
    name: 'French AZERTY (macOS)',
    mac: true,
    letters: AZERTY_LETTERS,
    digitBase: 'à&é"\'(§è!ç',
    chars: {
      ':': { code: 'Period' },
      '/': { code: 'Period', shift: true },
      '\\': { code: 'Period', shift: true, alt: true },
      '=': { code: 'Slash' },
      '+': { code: 'Slash', shift: true },
      $: { code: 'BracketRight' },
      '*': { code: 'BracketRight', shift: true },
      '-': { code: 'Equal' },
      _: { code: 'Equal', shift: true },
      ')': { code: 'Minus' },
      '°': { code: 'Minus', shift: true },
      '[': { code: 'Digit5', shift: true, alt: true },
      ']': { code: 'Minus', shift: true, alt: true },
      '{': { code: 'Digit5', alt: true },
      '}': { code: 'Minus', alt: true },
      ',': { code: 'KeyM' },
      '?': { code: 'KeyM', shift: true },
      ';': { code: 'Comma' },
      '.': { code: 'Comma', shift: true },
      '`': { code: 'Backslash' },
      '£': { code: 'Backslash', shift: true },
    },
  },
  {
    name: 'French AZERTY (Windows / Linux)',
    mac: false,
    letters: AZERTY_LETTERS,
    digitBase: 'à&é"\'(-è_ç',
    chars: {
      ':': { code: 'Period' },
      '/': { code: 'Period', shift: true },
      '=': { code: 'Equal' },
      '+': { code: 'Equal', shift: true },
      '-': { code: 'Digit6' },
      _: { code: 'Digit8' },
      ')': { code: 'Minus' },
      '[': { code: 'Digit5', alt: true },
      ']': { code: 'Minus', alt: true },
      '\\': { code: 'Digit8', alt: true },
      $: { code: 'BracketRight' },
      ',': { code: 'KeyM' },
      '?': { code: 'KeyM', shift: true },
      ';': { code: 'Comma' },
      '.': { code: 'Comma', shift: true },
    },
  },
  {
    name: 'German QWERTZ (macOS)',
    mac: true,
    letters: QWERTZ_LETTERS,
    digitBase: '0123456789',
    chars: {
      '/': { code: 'Digit7', shift: true },
      '\\': { code: 'Digit7', shift: true, alt: true },
      '=': { code: 'Digit0', shift: true },
      '+': { code: 'BracketRight' },
      '*': { code: 'BracketRight', shift: true },
      '-': { code: 'Slash' },
      _: { code: 'Slash', shift: true },
      '?': { code: 'Minus', shift: true },
      ß: { code: 'Minus' },
      '[': { code: 'Digit5', alt: true },
      ']': { code: 'Digit6', alt: true },
      '{': { code: 'Digit8', alt: true },
      '}': { code: 'Digit9', alt: true },
      ',': { code: 'Comma' },
      ';': { code: 'Comma', shift: true },
      '.': { code: 'Period' },
      ü: { code: 'BracketLeft' },
      '#': { code: 'Backslash' },
    },
  },
  {
    name: 'German QWERTZ (Windows / Linux)',
    mac: false,
    letters: QWERTZ_LETTERS,
    digitBase: '0123456789',
    chars: {
      '/': { code: 'Digit7', shift: true },
      '=': { code: 'Digit0', shift: true },
      '+': { code: 'BracketRight' },
      '-': { code: 'Slash' },
      _: { code: 'Slash', shift: true },
      '?': { code: 'Minus', shift: true },
      ß: { code: 'Minus' },
      '[': { code: 'Digit8', alt: true },
      ']': { code: 'Digit9', alt: true },
      '\\': { code: 'Minus', alt: true },
      ',': { code: 'Comma' },
      ';': { code: 'Comma', shift: true },
      '.': { code: 'Period' },
      ü: { code: 'BracketLeft' },
      '#': { code: 'Backslash' },
    },
  },
];

/**
 * Bindings a layout can't type as written, accepted (§12); users of those
 * layouts rebind them (`keybindings.json`):
 * - Windows / Linux: a character behind AltGr is text, never a shortcut
 *   (`Ctrl+AltGr+8` types `[` on QWERTZ);
 * - German Mac: `[` / `]` are `⌥5` / `⌥6`, so `⌘⌥5` / `⌘⌥6` are the heading
 *   keys `Mod+Alt+5` / `6` (digits on the physical key);
 * - German PC: `=` is `Shift+0`, so `Ctrl+=` is `Ctrl+Shift+0` (heading 0);
 *   zoom in stays on `Ctrl++`.
 */
const UNREACHABLE: Record<string, string[]> = {
  'French AZERTY (Windows / Linux)': ['Mod+]', 'Mod+['],
  'German QWERTZ (macOS)': ['Mod+]', 'Mod+['],
  'German QWERTZ (Windows / Linux)': ['Mod+]', 'Mod+[', 'Mod+='],
};

/** The character the layout produces at a physical key with Shift / Alt. */
function charAt(layout: Layout, code: string, shift: boolean, alt: boolean): string {
  const hit = Object.entries(layout.chars).find(
    ([, t]) => t.code === code && !!t.shift === shift && !!t.alt === alt,
  );
  // Not a bound character: any character no binding names.
  return hit?.[0] ?? '§';
}

const NAMED_CODES: Record<string, string> = { Space: 'Space' };

/** The keydown a user of `layout` presses for one stroke of a binding. */
function typeStroke(layout: Layout, s: Stroke): KeyEventLike {
  const { mac } = layout;
  const ev = (key: string, code: string, shift = s.shift, alt = s.alt): KeyEventLike => ({
    key,
    code,
    ctrlKey: s.ctrl,
    metaKey: s.meta,
    altKey: alt,
    shiftKey: shift,
  });
  switch (s.kind) {
    case 'letter': {
      // macOS Option changes the character (`⌥⌘K` types `˚` / `È`): the
      // letter is then the physical key at its US position (§12), so `Alt+Z`
      // is `⌥W` on AZERTY.
      if (mac && s.alt) return ev('˚', `Key${s.key.toUpperCase()}`);
      const code = layout.letters?.[s.key] ?? `Key${s.key.toUpperCase()}`;
      return ev(s.shift ? s.key.toUpperCase() : s.key, code);
    }
    case 'digit': {
      const key = s.shift ? s.key : (layout.digitBase[Number(s.key)] ?? s.key);
      return ev(mac && s.alt ? '¡' : key, `Digit${s.key}`);
    }
    case 'named':
      return ev(s.key === 'Space' ? ' ' : s.key, NAMED_CODES[s.key] ?? s.key);
    case 'punct': {
      if (s.shift || s.alt) {
        // The physical key at that US position (§12).
        const code = US_CHARS[s.key]?.code ?? '';
        return ev(charAt(layout, code, s.shift, s.alt), code);
      }
      const t = layout.chars[s.key];
      if (!t) throw new Error(`${layout.name}: no way to type "${s.key}"`);
      const altGr = !mac && !!t.alt;
      return {
        key: s.key,
        code: t.code,
        // AltGr is reported as Ctrl+Alt on Windows.
        ctrlKey: s.ctrl || altGr,
        metaKey: s.meta,
        altKey: !!t.alt,
        shiftKey: !!t.shift,
      };
    }
  }
}

/** Contexts tried, in order, to find one where a binding's `when` holds. */
const CONTEXTS: Context[] = [
  { editorFocus: true, view: 'split' },
  { editorFocus: true, view: 'editor' },
  { previewFocus: true, previewSingleKeys: true, view: 'split' },
  { previewFocus: true, previewSingleKeys: true, view: 'preview' },
  { editorFocus: true, view: 'rich', richEnabled: true },
];

/**
 * The command the dispatcher (app keys) or the editor (editing keys) runs for
 * these events: the last matching binding whose `when` holds, an editing
 * binding met first while the editor has focus winning (decision 24).
 */
function resolve(
  keymap: Keybinding[],
  events: KeyEventLike[],
  ctx: Context,
  mac: boolean,
): string | undefined {
  if (events.some((e) => isAltGrText(e, mac))) return undefined;
  const strokes = events.map((e) => eventStroke(e, mac));
  for (let i = keymap.length - 1; i >= 0; i--) {
    const b = keymap[i] as Keybinding;
    const bs = parseKeybinding(b.key, mac);
    if (bs.length !== strokes.length) continue;
    if (!bs.every((s, j) => strokes[j] && strokeMatches(s, strokes[j] as Stroke, mac))) continue;
    if (!evaluateWhen(b.when, ctx)) continue;
    if (b.editor && !ctx.editorFocus) continue;
    return b.command;
  }
  return undefined;
}

describe('default bindings on US / AZERTY / QWERTZ (§12, §13.4)', () => {
  for (const layout of LAYOUTS) {
    it(layout.name, () => {
      const keymap = defaultKeymapFor(layout.mac);
      const missed: string[] = [];
      for (const b of keymap) {
        const ctx = CONTEXTS.find((c) => evaluateWhen(b.when, c) && (!b.editor || c.editorFocus));
        if (!ctx) throw new Error(`no context for ${b.key} (${b.when})`);
        const events = parseKeybinding(b.key, layout.mac).map((s) => typeStroke(layout, s));
        const got = resolve(keymap, events, ctx, layout.mac);
        // Two bindings of one key for one command (`Mod+=` / `Mod++`) are fine.
        if (got !== b.command) missed.push(`${b.key} → ${got ?? 'nothing'} (want ${b.command})`);
      }
      const unreachable = UNREACHABLE[layout.name] ?? [];
      expect(missed.filter((m) => !unreachable.some((u) => m.startsWith(`${u} `)))).toEqual([]);
      for (const u of unreachable)
        expect(
          missed.some((m) => m.startsWith(`${u} `)),
          u,
        ).toBe(true);
    });
  }
});

describe('Mod+punctuation in the editor matches the character (§12)', () => {
  const ran: string[] = [];
  const keys = (mac: boolean) =>
    editorKeymap(
      [
        { key: 'Mod+/', command: 'edit.toggleComment', editor: true },
        { key: 'Mod+]', command: 'edit.indent', editor: true },
        { key: 'Mod+Shift+\\', command: 'edit.jumpToBracket', editor: true },
      ],
      () => true,
      mac,
    );
  /** Runs the `any` binding and reports whether it consumed the key. */
  const press = (mac: boolean, e: KeyEventLike): boolean => {
    const any = keys(mac).find((k) => k.any)?.any;
    const event = { ...e, preventDefault: () => ran.push('prevented') } as unknown as KeyboardEvent;
    // Commands need a view; a stub that throws tells us a command ran.
    try {
      return any?.({} as never, event) ?? false;
    } catch {
      return true;
    }
  };

  it('French Mac: ⌘⇧: (types `/`) and ⌘⌥⇧) (types `]`) reach the editing commands', () => {
    // Recorded: {"key":"/","code":"Period","shift":true,"meta":true}.
    expect(press(true, ev('/', 'Period', { metaKey: true, shiftKey: true }))).toBe(true);
    expect(press(true, ev(']', 'Minus', { metaKey: true, shiftKey: true, altKey: true }))).toBe(
      true,
    );
    // ⌘: types `:`, ⌘$ types `$`: not `Mod+/`, not `Mod+]` (the US positions).
    expect(press(true, ev(':', 'Period', { metaKey: true }))).toBe(false);
    expect(press(true, ev('$', 'BracketRight', { metaKey: true }))).toBe(false);
  });

  it('US: Mod+Shift+\\ on the physical key, whatever it types', () => {
    expect(press(true, ev('|', 'Backslash', { metaKey: true, shiftKey: true }))).toBe(true);
    expect(press(false, ev('|', 'Backslash', { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(press(false, ev('\\', 'Backslash', { ctrlKey: true }))).toBe(false);
  });

  it('AltGr characters are text on Windows / Linux', () => {
    // QWERTZ `Ctrl+AltGr+9` types `]`.
    expect(press(false, ev(']', 'Digit9', { ctrlKey: true, altKey: true }))).toBe(false);
  });
});

function ev(key: string, code: string, mods: Partial<KeyEventLike> = {}): KeyEventLike {
  return { key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods };
}
