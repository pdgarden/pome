import { describe, expect, it } from 'vitest';
import { EDIT_COMMANDS } from './edit-commands';
import { editorKeymap, toCodeMirrorKey } from './editor-keys';
import { parseKeybinding } from './keybindings';
import { defaultKeymap, defaultKeymapFor } from './keymap';

describe('toCodeMirrorKey', () => {
  it('converts modifiers, letters, named keys and chords', () => {
    expect(toCodeMirrorKey('Mod+Shift+Z')).toBe('Mod-Shift-z');
    expect(toCodeMirrorKey('Mod+Shift+\\')).toBe('Mod-Shift-\\');
    expect(toCodeMirrorKey('Alt+Up')).toBe('Alt-ArrowUp');
    expect(toCodeMirrorKey('Ctrl+Shift+Right')).toBe('Ctrl-Shift-ArrowRight');
    expect(toCodeMirrorKey('Mod+Alt+K D')).toBe('Mod-Alt-k d');
    expect(toCodeMirrorKey('Escape')).toBe('Escape');
    expect(toCodeMirrorKey('Mod++')).toBe('Mod-+');
  });

  it('every editing entry of the keymap converts and has a command', () => {
    const ids = new Set(EDIT_COMMANDS.map((c) => c.id));
    for (const b of defaultKeymap.filter((k) => k.editor)) {
      expect(() => toCodeMirrorKey(b.key), b.key).not.toThrow();
      expect(() => parseKeybinding(b.key, true), b.key).not.toThrow();
      expect(ids.has(b.command), b.command).toBe(true);
    }
  });
});

describe('editorKeymap', () => {
  it('editing entries only, later entries first, command modifiers prevent the default', () => {
    const keys = editorKeymap(defaultKeymapFor(false));
    expect(keys.find((k) => k.key === 'Mod-Alt-k d')).toBeUndefined();
    expect(keys.find((k) => k.key === 'Mod-Shift-p')).toBeUndefined();
    expect(keys.filter((k) => k.key).at(-1)?.key).toBe('Mod-z');
    expect(keys.at(-1)?.any).toBeDefined();
    expect(keys.find((k) => k.key === 'Mod-y')?.preventDefault).toBe(true);
    expect(editorKeymap(defaultKeymapFor(true)).find((k) => k.key === 'Mod-y')).toBeDefined();
    expect(keys.find((k) => k.key === 'Escape')?.preventDefault).toBe(false);
    expect(keys.find((k) => k.key === 'Mod-j')).toBeDefined();
    expect(editorKeymap(defaultKeymapFor(true)).find((k) => k.key === 'Ctrl-j')).toBeDefined();
  });

  it('macOS: no Option+key default except Alt+arrows, Alt+Z and Alt+Shift+I (§12)', () => {
    const mac = defaultKeymapFor(true).filter(
      (b) => /(^|\+)Alt\+/.test(b.key) && !/Mod|Ctrl|Cmd/.test(b.key),
    );
    const keys = mac.map((b) => b.key);
    for (const k of keys)
      expect(/Up|Down/.test(k) || k === 'Alt+Shift+I' || k === 'Alt+Z', k).toBe(true);
  });

  it('Windows / Linux: no Ctrl+Alt+<character> default (AltGr, §12)', () => {
    for (const b of defaultKeymapFor(false)) {
      const first = b.key.split(' ')[0] ?? '';
      const tokens = first.split('+');
      const ctrl = tokens.some((t) => /^(?:Mod|Ctrl)$/.test(t));
      const alt = tokens.includes('Alt');
      if (!ctrl || !alt) continue;
      const key = tokens.at(-1) ?? '';
      const chord = b.key.includes(' ') && key === 'K';
      expect(chord || /^(?:Up|Down|Left|Right|PageUp|PageDown)$/.test(key), b.key).toBe(true);
    }
  });
});
