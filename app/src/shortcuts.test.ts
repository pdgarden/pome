import { describe, expect, it } from 'vitest';
import type { Keybinding } from './keybindings';
import { defaultKeymapFor, PREVIEW_KEYS } from './keymap';
import { areaOf, conflicts, filterRows, overlap, referenceRows } from './shortcuts';

describe('conflicts', () => {
  it('none in the default keymap, on either platform', () => {
    for (const mac of [true, false]) {
      const found = [...conflicts(defaultKeymapFor(mac), mac)].map(
        ([b, c]) => `${b.key} ${b.command} vs ${c.conflicts.join(', ')}`,
      );
      expect(found, mac ? 'mac' : 'other').toEqual([]);
    }
  });

  it('same key, overlapping when, other command → conflict', () => {
    const km: Keybinding[] = [
      { key: 'Mod+K', command: 'a' },
      { key: 'Mod+K', command: 'b', when: 'editorFocus' },
      { key: 'Mod+J', command: 'c', when: 'previewFocus' },
      { key: 'Mod+J', command: 'd', when: '!previewFocus' },
      { key: 'Mod+L', command: 'e', when: "view == 'split'" },
      { key: 'Mod+L', command: 'f', when: "view == 'editor'" },
      { key: 'Escape', command: 'g', editor: true },
      { key: 'Escape', command: 'h', when: 'previewFocus' },
    ];
    const c = conflicts(km, true);
    expect([...c.keys()].map((b) => b.command)).toEqual(['a', 'b']);
    expect(c.get(km[0] as Keybinding)).toEqual({ conflicts: ['b'] });
  });

  it('a user binding overrides a default one; two user bindings conflict', () => {
    const km: Keybinding[] = [
      { key: 'Mod+S', command: 'file.save' },
      { key: 'Cmd+S', command: 'edit.bold', user: { line: 2 } },
      { key: 'Mod+J', command: 'a', user: { line: 3 } },
      { key: 'Mod+J', command: 'b', user: { line: 4 } },
    ];
    const c = conflicts(km, true);
    expect(c.get(km[0] as Keybinding)).toEqual({ conflicts: [], overriddenBy: 'edit.bold' });
    expect(c.get(km[1] as Keybinding)).toBeUndefined();
    expect(c.get(km[2] as Keybinding)?.conflicts).toEqual(['b']);
    expect(c.get(km[3] as Keybinding)?.conflicts).toEqual(['a']);
    const rows = referenceRows(km, (id) => id, true, [
      { key: 'Mod+E', command: 'edit.inlineCode' },
    ]);
    expect(rows.find((r) => r.command === 'file.save')?.overriddenBy).toBe('edit.bold');
    expect(rows.find((r) => r.command === 'edit.bold')?.user).toBe(2);
    expect(rows.find((r) => r.command === 'edit.inlineCode')?.removed).toBe(true);
    expect(filterRows(rows, 'removed').map((r) => r.command)).toEqual(['edit.inlineCode']);
  });

  it('overlap reads alternatives', () => {
    expect(
      overlap({ key: 'x', command: 'a', when: 'a || b' }, { key: 'x', command: 'b', when: '!a' }),
    ).toBe(true);
    expect(
      overlap({ key: 'x', command: 'a', when: 'a' }, { key: 'x', command: 'b', when: '!a' }),
    ).toBe(false);
  });
});

describe('reference rows', () => {
  const km = defaultKeymapFor(true);
  const rows = referenceRows(km, (id) => id, true);

  it('every binding listed, grouped by area', () => {
    expect(rows).toHaveLength(km.length);
    const areas = [...new Set(rows.map((r) => r.area))];
    expect(areas).toEqual([
      'General',
      'File',
      'Tabs',
      'Edit',
      'Selection',
      'View',
      'Go',
      'Preview',
    ]);
    expect(areaOf({ key: 'D', command: 'theme.cycle', when: PREVIEW_KEYS })).toBe('Preview');
  });

  it('letters uppercase, chords with a space', () => {
    expect(rows.find((r) => r.command === 'preview.toggleToc')?.keys).toBe('T');
    expect(rows.find((r) => r.command === 'theme.cycle' && r.area === 'View')?.keys).toBe('⌥⌘K T');
    expect(rows.find((r) => r.command === 'selection.addNextOccurrence')?.keys).toBe('⌘D');
  });

  it('filter: every word in the title, keys, id or area', () => {
    expect(filterRows(rows, 'selection line').map((r) => r.command)).toContain(
      'selection.selectLine',
    );
    expect(filterRows(rows, '⌘D').map((r) => r.command)).toContain('selection.addNextOccurrence');
    expect(filterRows(rows, 'nothing-like-this')).toEqual([]);
  });
});
