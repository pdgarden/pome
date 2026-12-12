import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandRegistry, evaluateWhen, type Context } from './commands';
import { defaultKeymap, PREVIEW_KEYS } from './keymap';
import {
  eventStroke,
  formatKeybinding,
  isAltGrText,
  KeybindingDispatcher,
  previewBindings,
  type Keybinding,
  type KeyEventLike,
} from './keybindings';

/** A synthetic keydown: `key` produced, physical `code`, modifiers. */
function ev(key: string, code: string, mods: Partial<KeyEventLike> = {}): KeyEventLike {
  return { key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods };
}

interface Setup {
  dispatcher: KeybindingDispatcher;
  ran: string[];
  hints: (string | null)[];
  ctx: Record<string, string | boolean>;
}

function setup(keymap: Keybinding[], mac: boolean, when: Record<string, string> = {}): Setup {
  const ran: string[] = [];
  const hints: (string | null)[] = [];
  const ctx: Record<string, string | boolean> = { editorFocus: true, view: 'split' };
  const context = (): Context => ctx;
  const registry = new CommandRegistry(context);
  for (const id of new Set(keymap.map((k) => k.command))) {
    registry.register({ id, title: id, run: () => void ran.push(id), when: when[id] });
  }
  const dispatcher = new KeybindingDispatcher({
    registry,
    context,
    keymap,
    mac,
    onHint: (h) => hints.push(h),
    hintMs: 1000,
  });
  return { dispatcher, ran, hints, ctx };
}

const keymap: Keybinding[] = [
  { key: 'Mod+S', command: 'save' },
  { key: 'Mod+Shift+S', command: 'saveAs' },
  { key: 'Mod+1', command: 'view1' },
  { key: 'Mod+/', command: 'comment' },
  { key: 'F6', command: 'nextPane' },
  { key: 'Shift+F6', command: 'prevPane' },
  { key: 'Mod+Alt+K Z', command: 'zen' },
  { key: 'Mod+Alt+K T', command: 'theme' },
  { key: 'Mod+Z', command: 'undo', editor: true },
];

describe('keyboard layouts (§12)', () => {
  it('US: letters, digits, punctuation, named keys', () => {
    const { dispatcher, ran } = setup(keymap, true);
    expect(dispatcher.dispatch(ev('s', 'KeyS', { metaKey: true }))).toBe(true);
    expect(dispatcher.dispatch(ev('S', 'KeyS', { metaKey: true, shiftKey: true }))).toBe(true);
    expect(dispatcher.dispatch(ev('1', 'Digit1', { metaKey: true }))).toBe(true);
    expect(dispatcher.dispatch(ev('/', 'Slash', { metaKey: true }))).toBe(true);
    expect(dispatcher.dispatch(ev('F6', 'F6'))).toBe(true);
    expect(dispatcher.dispatch(ev('F6', 'F6', { shiftKey: true }))).toBe(true);
    expect(ran).toEqual(['save', 'saveAs', 'view1', 'comment', 'nextPane', 'prevPane']);
  });

  it('Mod is Ctrl on Windows / Linux, Cmd on macOS', () => {
    const win = setup(keymap, false);
    expect(win.dispatcher.dispatch(ev('s', 'KeyS', { metaKey: true }))).toBe(false);
    expect(win.dispatcher.dispatch(ev('s', 'KeyS', { ctrlKey: true }))).toBe(true);
    const mac = setup(keymap, true);
    expect(mac.dispatcher.dispatch(ev('s', 'KeyS', { ctrlKey: true }))).toBe(false);
  });

  it('modifiers must match exactly for letters and digits', () => {
    const { dispatcher, ran } = setup(keymap, true);
    expect(dispatcher.dispatch(ev('s', 'KeyS', { metaKey: true, altKey: true }))).toBe(false);
    expect(dispatcher.dispatch(ev('!', 'Digit1', { metaKey: true, shiftKey: true }))).toBe(false);
    expect(dispatcher.dispatch(ev('s', 'KeyS'))).toBe(false);
    expect(ran).toEqual([]);
  });

  it('French AZERTY: Mod+/ is Mod+Shift+:, digits by physical key', () => {
    const { dispatcher, ran } = setup(keymap, false);
    // AZERTY: the `:` key (code Period) types `/` with Shift.
    expect(dispatcher.dispatch(ev('/', 'Period', { ctrlKey: true, shiftKey: true }))).toBe(true);
    // Unshifted it types `:`: not `Mod+/`.
    expect(dispatcher.dispatch(ev(':', 'Period', { ctrlKey: true }))).toBe(false);
    // The `1` key types `&` without Shift: Mod+1 still matches on `Digit1`.
    expect(dispatcher.dispatch(ev('&', 'Digit1', { ctrlKey: true }))).toBe(true);
    // AZERTY `A` sits on code KeyQ: the character wins.
    expect(eventStroke(ev('a', 'KeyQ', { ctrlKey: true }), false)?.key).toBe('a');
    // The key on code KeyM types `,`: punctuation, never `M`.
    expect(eventStroke(ev(',', 'KeyM', { ctrlKey: true }), false)?.key).toBe(',');
    expect(ran).toEqual(['comment', 'view1']);
  });

  it('Russian layout: Mod+S through the physical key', () => {
    const { dispatcher, ran } = setup(keymap, true);
    expect(dispatcher.dispatch(ev('ы', 'KeyS', { metaKey: true }))).toBe(true);
    expect(dispatcher.dispatch(ev('Ы', 'KeyS', { metaKey: true, shiftKey: true }))).toBe(true);
    expect(ran).toEqual(['save', 'saveAs']);
  });

  it('macOS Option characters and dead keys fall back to the physical key', () => {
    expect(eventStroke(ev('˚', 'KeyK', { metaKey: true, altKey: true }), true)?.key).toBe('k');
    expect(eventStroke(ev('Dead', 'KeyE', { altKey: true }), true)?.key).toBe('e');
  });

  it('ignores lone modifiers and IME composition', () => {
    const { dispatcher } = setup(keymap, true);
    expect(dispatcher.dispatch(ev('Meta', 'MetaLeft', { metaKey: true }))).toBe(false);
    expect(dispatcher.dispatch(ev('s', 'KeyS', { metaKey: true, isComposing: true }))).toBe(false);
  });

  it('skips editing keys left to CodeMirror', () => {
    const { dispatcher, ran } = setup(keymap, true);
    expect(dispatcher.dispatch(ev('z', 'KeyZ', { metaKey: true }))).toBe(false);
    expect(ran).toEqual([]);
  });
});

describe('AltGr rule (§12)', () => {
  it('Ctrl+Alt typing a character is text on Windows / Linux', () => {
    // German: AltGr+Q types `@`; Polish: AltGr+L types `ł`.
    expect(isAltGrText(ev('@', 'KeyQ', { ctrlKey: true, altKey: true }), false)).toBe(true);
    expect(isAltGrText(ev('ł', 'KeyL', { ctrlKey: true, altKey: true }), false)).toBe(true);
    expect(isAltGrText(ev('k', 'KeyK', { ctrlKey: true, altKey: true }), false)).toBe(false);
    expect(isAltGrText(ev('@', 'KeyQ', { ctrlKey: true, altKey: true }), true)).toBe(false);
    const altGraph = { ...ev('e', 'KeyE'), getModifierState: (k: string) => k === 'AltGraph' };
    expect(isAltGrText(altGraph, false)).toBe(true);
  });

  it('never runs a command, even when bound', () => {
    const { dispatcher, ran } = setup([{ key: 'Ctrl+Alt+@', command: 'at' }], false);
    expect(dispatcher.dispatch(ev('@', 'KeyQ', { ctrlKey: true, altKey: true }))).toBe(false);
    expect(ran).toEqual([]);
  });

  it('Ctrl+Alt+K on US is still the chord prefix', () => {
    const { dispatcher, ran } = setup(keymap, false);
    expect(dispatcher.dispatch(ev('k', 'KeyK', { ctrlKey: true, altKey: true }))).toBe(true);
    expect(dispatcher.dispatch(ev('z', 'KeyZ'))).toBe(true);
    expect(ran).toEqual(['zen']);
  });
});

describe('chords', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs the second key, with a hint in between', () => {
    const { dispatcher, ran, hints } = setup(keymap, true);
    expect(dispatcher.dispatch(ev('˚', 'KeyK', { metaKey: true, altKey: true }))).toBe(true);
    expect(dispatcher.chordPending).toBe(true);
    expect(hints.at(-1)).toBe('(⌥⌘K) was pressed. Waiting for second key of chord…');
    // Releasing / pressing a modifier alone keeps the chord pending.
    expect(dispatcher.dispatch(ev('Shift', 'ShiftLeft', { shiftKey: true }))).toBe(false);
    expect(dispatcher.dispatch(ev('t', 'KeyT'))).toBe(true);
    expect(ran).toEqual(['theme']);
    expect(hints.at(-1)).toBeNull();
    expect(dispatcher.chordPending).toBe(false);
  });

  it('an unknown second key is consumed and reported, then the hint clears', () => {
    const { dispatcher, ran, hints } = setup(keymap, true);
    dispatcher.dispatch(ev('k', 'KeyK', { metaKey: true, altKey: true }));
    expect(dispatcher.dispatch(ev('x', 'KeyX'))).toBe(true);
    expect(ran).toEqual([]);
    expect(hints.at(-1)).toBe('The key combination (⌥⌘K X) is not a command.');
    vi.advanceTimersByTime(1000);
    expect(hints.at(-1)).toBeNull();
    // Back to normal: `x` alone is text again.
    expect(dispatcher.dispatch(ev('x', 'KeyX'))).toBe(false);
  });

  it('Escape cancels silently', () => {
    const { dispatcher, ran, hints } = setup(keymap, true);
    dispatcher.dispatch(ev('k', 'KeyK', { metaKey: true, altKey: true }));
    expect(dispatcher.dispatch(ev('Escape', 'Escape'))).toBe(true);
    expect(hints.at(-1)).toBeNull();
    expect(ran).toEqual([]);
  });

  it('the second key needs no modifier', () => {
    const { dispatcher, ran } = setup(keymap, true);
    dispatcher.dispatch(ev('k', 'KeyK', { metaKey: true, altKey: true }));
    dispatcher.dispatch(ev('z', 'KeyZ', { metaKey: true }));
    expect(ran).toEqual([]);
  });

  it('a key that only starts chords is not a prefix when there are none', () => {
    const { dispatcher } = setup([{ key: 'Mod+S', command: 'save' }], true);
    expect(dispatcher.dispatch(ev('k', 'KeyK', { metaKey: true, altKey: true }))).toBe(false);
  });
});

describe('when contexts', () => {
  it('evaluates the clause subset', () => {
    const ctx = { editorFocus: true, previewFocus: false, view: 'split' };
    expect(evaluateWhen(undefined, ctx)).toBe(true);
    expect(evaluateWhen('editorFocus', ctx)).toBe(true);
    expect(evaluateWhen('!editorFocus', ctx)).toBe(false);
    expect(evaluateWhen('view == split', ctx)).toBe(true);
    expect(evaluateWhen("view == 'preview'", ctx)).toBe(false);
    expect(evaluateWhen('view != editor && editorFocus', ctx)).toBe(true);
    expect(evaluateWhen('previewFocus || view == split', ctx)).toBe(true);
    expect(evaluateWhen('previewFocus && view == split', ctx)).toBe(false);
    expect(evaluateWhen('unknownKey', ctx)).toBe(false);
  });

  it('binding and command clauses gate dispatch; the last matching binding wins', () => {
    const map: Keybinding[] = [
      { key: 'Mod+F', command: 'editorFind', when: 'editorFocus' },
      { key: 'Mod+F', command: 'previewFind', when: 'previewFocus' },
      { key: 'Mod+3', command: 'onlyInSplit' },
    ];
    const { dispatcher, ran, ctx } = setup(map, true, { onlyInSplit: 'view == split' });
    const modF = ev('f', 'KeyF', { metaKey: true });
    dispatcher.dispatch(modF);
    ctx.editorFocus = false;
    ctx.previewFocus = true;
    dispatcher.dispatch(modF);
    ctx.previewFocus = false;
    expect(dispatcher.dispatch(modF)).toBe(false);
    dispatcher.dispatch(ev('3', 'Digit3', { metaKey: true }));
    ctx.view = 'editor';
    expect(dispatcher.dispatch(ev('3', 'Digit3', { metaKey: true }))).toBe(false);
    expect(ran).toEqual(['editorFind', 'previewFind', 'onlyInSplit']);
  });
});

describe('formatKeybinding', () => {
  it('uses symbols on macOS and names elsewhere', () => {
    expect(formatKeybinding('Mod+Shift+S', true)).toBe('⇧⌘S');
    expect(formatKeybinding('Mod+Alt+K Z', true)).toBe('⌥⌘K Z');
    expect(formatKeybinding('Mod+Alt+K Z', false)).toBe('Ctrl+Alt+K Z');
    expect(formatKeybinding('Shift+F6', false)).toBe('Shift+F6');
    expect(formatKeybinding('Mod++', false)).toBe('Ctrl++');
  });

  it('letters uppercase (shared by the shortcut reference and the preview help)', () => {
    expect(formatKeybinding('t', true)).toBe('T');
    expect(formatKeybinding('Mod+Alt+K d', false)).toBe('Ctrl+Alt+K D');
    expect(formatKeybinding('Ctrl+Shift+Right', true)).toBe('⌃⇧→');
  });

  it('keyFor shows the binding that dispatch would use', () => {
    const { dispatcher } = setup(keymap, true);
    expect(dispatcher.keyFor('zen')).toBe('⌥⌘K Z');
    expect(dispatcher.keyFor('nope')).toBeUndefined();
  });
});

describe('preview single keys (RENDERING_SPEC §16, EDITOR_SPEC §7)', () => {
  const previewMap: Keybinding[] = [
    { key: 'T', command: 'toc', when: PREVIEW_KEYS },
    { key: '?', command: 'help', when: PREVIEW_KEYS },
    { key: 'D', command: 'theme', when: PREVIEW_KEYS },
  ];

  it('never match with the editor focused', () => {
    const { dispatcher, ran, ctx } = setup(previewMap, true);
    ctx.editorFocus = true;
    ctx.previewFocus = false;
    expect(dispatcher.dispatch(ev('t', 'KeyT'))).toBe(false);
    expect(dispatcher.dispatch(ev('?', 'Slash', { shiftKey: true }))).toBe(false);
    expect(ran).toEqual([]);
  });

  it('match with the preview focused, not while typing in its fields, not with modifiers', () => {
    const { dispatcher, ran, ctx } = setup(previewMap, true);
    ctx.editorFocus = false;
    ctx.previewFocus = true;
    ctx.previewSingleKeys = true;
    expect(dispatcher.dispatch(ev('t', 'KeyT'))).toBe(true);
    expect(dispatcher.dispatch(ev('?', 'Slash', { shiftKey: true }))).toBe(true);
    expect(dispatcher.dispatch(ev('T', 'KeyT', { shiftKey: true }))).toBe(false);
    expect(dispatcher.dispatch(ev('t', 'KeyT', { metaKey: true }))).toBe(false);
    expect(dispatcher.dispatch(ev('d', 'KeyD', { altKey: true }))).toBe(false);
    ctx.previewInputFocus = true;
    expect(dispatcher.dispatch(ev('t', 'KeyT'))).toBe(false);
    expect(ran).toEqual(['toc', 'help']);
  });

  it('never match with the setting off or the zoom viewer open', () => {
    const { dispatcher, ran, ctx } = setup(previewMap, true);
    ctx.editorFocus = false;
    ctx.previewFocus = true;
    ctx.previewSingleKeys = false;
    expect(dispatcher.dispatch(ev('t', 'KeyT'))).toBe(false);
    ctx.previewSingleKeys = true;
    ctx.previewZoom = true;
    expect(dispatcher.dispatch(ev('?', 'Slash', { shiftKey: true }))).toBe(false);
    ctx.previewZoom = false;
    expect(dispatcher.dispatch(ev('t', 'KeyT'))).toBe(true);
    expect(ran).toEqual(['toc']);
  });

  it('Mod+F opens the find of the focused pane; Esc focuses the editor in Split only', () => {
    const { dispatcher, ran, ctx } = setup(defaultKeymap, true);
    ctx.editorFocus = true;
    ctx.previewFocus = false;
    expect(dispatcher.dispatch(ev('f', 'KeyF', { metaKey: true }))).toBe(true);
    expect(dispatcher.dispatch(ev('Escape', 'Escape'))).toBe(false);
    ctx.editorFocus = false;
    ctx.previewFocus = true;
    expect(dispatcher.dispatch(ev('f', 'KeyF', { metaKey: true }))).toBe(true);
    expect(dispatcher.dispatch(ev('Escape', 'Escape'))).toBe(true);
    ctx.view = 'preview';
    expect(dispatcher.dispatch(ev('Escape', 'Escape'))).toBe(false);
    expect(ran).toEqual(['edit.find', 'preview.find', 'focus.editor']);
  });

  it('Mod+Alt+K V reveals in the preview, from any pane', () => {
    const { dispatcher, ran, ctx } = setup(defaultKeymap, true);
    ctx.editorFocus = true;
    ctx.previewFocus = false;
    expect(dispatcher.dispatch(ev('˚', 'KeyK', { metaKey: true, altKey: true }))).toBe(true);
    expect(dispatcher.dispatch(ev('v', 'KeyV'))).toBe(true);
    expect(ran).toEqual(['preview.reveal']);
  });

  it('previewBindings lists the bindings requiring preview focus, last one per key', () => {
    const map: Keybinding[] = [
      { key: 'Mod+S', command: 'save' },
      { key: 'T', command: 'toc', when: PREVIEW_KEYS },
      { key: 'X', command: 'other', when: 'editorFocus || previewFocus' },
      { key: 'Y', command: 'not', when: '!previewFocus' },
      { key: 'J', command: 'next', when: 'previewFocus' },
      { key: 'T', command: 'toc2', when: PREVIEW_KEYS },
    ];
    expect(previewBindings(map).map((b) => b.command)).toEqual(['next', 'toc2']);
    expect(previewBindings(defaultKeymap).map((b) => b.key)).toEqual([
      '/',
      'J',
      'K',
      'T',
      'M',
      'L',
      'W',
      'E',
      'D',
      '?',
      'Mod+F',
      'Escape',
    ]);
  });
});

describe('editing bindings shadow earlier app bindings', () => {
  it('the editor keeps a key rebound to an editing command, only while focused', () => {
    const km: Keybinding[] = [
      { key: 'Mod+S', command: 'file.save' },
      { key: 'Mod+S', command: 'edit.bold', editor: true, user: { line: 1 } },
    ];
    const s = setup(km, true);
    expect(s.dispatcher.dispatch(ev('s', 'KeyS', { metaKey: true }))).toBe(false);
    expect(s.ran).toEqual([]);
    s.ctx.editorFocus = false;
    expect(s.dispatcher.dispatch(ev('s', 'KeyS', { metaKey: true }))).toBe(true);
    expect(s.ran).toEqual(['file.save']);
  });

  it('a later app binding still wins over an editing one', () => {
    const km: Keybinding[] = [
      { key: 'Mod+B', command: 'edit.bold', editor: true },
      { key: 'Mod+B', command: 'view.cycle', user: { line: 1 } },
    ];
    const s = setup(km, true);
    expect(s.dispatcher.dispatch(ev('b', 'KeyB', { metaKey: true }))).toBe(true);
    expect(s.ran).toEqual(['view.cycle']);
  });
});

describe('digit keys (P1)', () => {
  it('Mod+1…4: previous / next tab, previous / next window; views have no digit', async () => {
    const { defaultKeymap } = await import('./keymap');
    const keyOf = (c: string): string[] =>
      defaultKeymap.filter((k) => k.command === c).map((k) => k.key);
    const commandOf = (key: string): string[] =>
      defaultKeymap.filter((k) => k.key === key).map((k) => k.command);
    expect(commandOf('Mod+1')).toEqual(['tab.previous']);
    expect(commandOf('Mod+2')).toEqual(['tab.next']);
    expect(commandOf('Mod+3')).toEqual(['window.previous']);
    expect(commandOf('Mod+4')).toEqual(['window.next']);
    // Last binding: the one the menus show.
    expect(keyOf('tab.next').at(-1)).toBe('Mod+2');
    expect(keyOf('tab.previous').at(-1)).toBe('Mod+1');
    expect(keyOf('view.rich')).toEqual([]);
    expect(keyOf('view.preview')).toEqual([]);
    expect(keyOf('view.editor')).toEqual([]);
    expect(keyOf('view.split')).toEqual([]);
    expect(keyOf('view.cycle')).toEqual(['Mod+;']);
    expect(keyOf('view.toggleZen')).toEqual(['Mod+Alt+K Z']);
    expect(defaultKeymap.some((k) => /^Mod\+[5-9]$/.test(k.key))).toBe(false);
  });
});
