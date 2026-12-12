import { describe, expect, it } from 'vitest';
import { defaultKeymapFor } from './keymap';
import { menuAccelerators, toAccelerator } from './menu-keys';

describe('menu accelerators', () => {
  it('converts single strokes with Cmd / Ctrl or an F-key', () => {
    expect(toAccelerator('Mod+Shift+P')).toBe('CmdOrCtrl+Shift+P');
    expect(toAccelerator('Ctrl+Tab')).toBe('Ctrl+Tab');
    expect(toAccelerator('Mod+,')).toBe('CmdOrCtrl+,');
    expect(toAccelerator('F1')).toBe('F1');
    expect(toAccelerator('Shift+F3')).toBe('Shift+F3');
    expect(toAccelerator('Mod+s')).toBe('CmdOrCtrl+S');
  });

  it('never makes a plain or Alt key a menu key', () => {
    expect(toAccelerator('T')).toBeNull();
    expect(toAccelerator('Alt+Z')).toBeNull();
    expect(toAccelerator('Escape')).toBeNull();
    expect(toAccelerator('Mod++')).toBeNull();
  });

  it('takes the effective keymap: no chords, no preview-only keys, last wins', () => {
    const keys = menuAccelerators(defaultKeymapFor(true));
    expect(keys['palette.open']).toBe('CmdOrCtrl+Shift+P');
    expect(keys['window.new']).toBe('CmdOrCtrl+Shift+N');
    expect(keys['file.save']).toBe('CmdOrCtrl+S');
    expect(keys['edit.find']).toBe('CmdOrCtrl+F');
    expect(keys['preview.find']).toBeUndefined();
    expect(keys['theme.cycle']).toBeUndefined(); // a chord
    expect(keys['view.toggleWordWrap']).toBeUndefined(); // Alt+Z
    expect(keys['tab.next']).toBe('CmdOrCtrl+2');
    expect(keys['tab.previous']).toBe('CmdOrCtrl+1');
    expect(keys['window.previous']).toBe('CmdOrCtrl+3');
    expect(keys['window.next']).toBe('CmdOrCtrl+4');
    expect(keys['view.rich']).toBeUndefined();
    expect(keys['view.preview']).toBeUndefined();
  });
});
