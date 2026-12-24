import { describe, expect, it } from 'vitest';
import type { Command } from './commands';
import { paletteItems } from './palette';

const cmd = (id: string, title: string, when?: string): Command => ({
  id,
  title,
  when,
  run: () => undefined,
});

const commands = [
  cmd('file.save', 'File: Save', '!readOnly'),
  cmd('view.split', 'View: Split'),
  cmd('preview.toggleToc', 'Preview: Toggle Table of Contents', "view != 'editor'"),
  cmd('edit.undo', 'Undo', "view != 'preview'"),
  cmd('palette.open', 'Show All Commands'),
];

describe('paletteItems', () => {
  it('only commands enabled in the captured context, palette itself hidden', () => {
    const ids = paletteItems(commands, { view: 'editor' }, [], () => undefined).map((i) => i.value);
    expect(ids).toEqual(['file.save', 'edit.undo', 'view.split']);
    const ro = paletteItems(commands, { view: 'preview', readOnly: true }, [], () => undefined);
    expect(ro.map((i) => i.value)).toEqual(['preview.toggleToc', 'view.split']);
  });

  it('commands for keybindings only are not listed, even used recently', () => {
    const all = [...commands, { ...cmd('theme.nord', 'Theme: Nord'), unlisted: true }];
    const ids = paletteItems(all, { view: 'split' }, ['theme.nord'], () => undefined);
    expect(ids.map((i) => i.value)).not.toContain('theme.nord');
  });

  it('recently used first (most recent on top), then alphabetical; keys shown', () => {
    const items = paletteItems(
      commands,
      { view: 'split' },
      ['view.split', 'gone.command', 'edit.undo'],
      (id) => (id === 'file.save' ? '⌘S' : undefined),
    );
    expect(items.map((i) => i.value)).toEqual([
      'view.split',
      'edit.undo',
      'file.save',
      'preview.toggleToc',
    ]);
    expect(items[0]?.description).toBe('recently used');
    expect(items[2]?.description).toBeUndefined();
    expect(items[2]?.keys).toBe('⌘S');
  });
});
