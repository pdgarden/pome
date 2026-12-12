import { describe, expect, it } from 'vitest';
import { stepWindow, visibleRange, windowNames, type WindowItem } from './window-bar';

const w = (label: string, root: string, file: string | null = null): WindowItem => ({
  label,
  root,
  title: '',
  file,
});

describe('window names (§4.1)', () => {
  it('root folder names, disambiguated like tab labels', () => {
    const names = windowNames([w('1', '/x/a/docs'), w('2', '/y/b/docs/'), w('3', '/r/notes')]);
    expect([...names.values()]).toEqual(['a/docs', 'b/docs', 'notes']);
  });

  it('without a root: the active file, else Untitled', () => {
    const names = windowNames([w('1', '', '/p/notes.md'), w('2', ''), w('3', '/q/notes.md')]);
    expect([...names.values()]).toEqual(['notes.md', 'Untitled', 'notes.md']);
  });
});

describe('stepWindow', () => {
  const items = [w('a', '/a'), w('b', '/b'), w('c', '/c')];
  it('next / previous in bar order, wrapping', () => {
    expect(stepWindow(items, 'a', 1)).toBe('b');
    expect(stepWindow(items, 'c', 1)).toBe('a');
    expect(stepWindow(items, 'a', -1)).toBe('c');
    expect(stepWindow(items, 'b', -1)).toBe('a');
  });
  it('nothing with one window, or an unknown one', () => {
    expect(stepWindow([w('a', '/a')], 'a', 1)).toBeNull();
    expect(stepWindow(items, 'z', 1)).toBeNull();
  });
});

describe('visibleRange (overflow, §10)', () => {
  it('everything when it fits', () => {
    expect(visibleRange(3, 1, 5)).toEqual([0, 3]);
  });
  it('a run around the current one, kept inside the list', () => {
    expect(visibleRange(10, 5, 3)).toEqual([4, 7]);
    expect(visibleRange(10, 0, 3)).toEqual([0, 3]);
    expect(visibleRange(10, 9, 3)).toEqual([7, 10]);
    expect(visibleRange(10, 4, 0)).toEqual([4, 5]);
  });
});
