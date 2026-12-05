import { describe, expect, it } from 'vitest';
import { ClosedTabs, previewsToRelease, TabList } from './tab-list';

const t = (id: string): { id: string } => ({ id });
const ids = (l: TabList<{ id: string }>): string[] => l.tabs.map((x) => x.id);

function list(...names: string[]): TabList<{ id: string }> {
  const l = new TabList<{ id: string }>();
  for (const n of names) {
    l.insert(t(n));
    l.activate(n);
  }
  return l;
}

describe('TabList', () => {
  it('opens after the active tab, several in order', () => {
    const l = list('a', 'b', 'c');
    l.activate('a');
    l.insert(t('x'));
    l.insert(t('y'));
    expect(ids(l)).toEqual(['a', 'x', 'y', 'b', 'c']);
    l.activate('y');
    l.insert(t('z'));
    expect(ids(l)).toEqual(['a', 'x', 'y', 'z', 'b', 'c']);
  });

  it('replaces a tab in place', () => {
    const l = list('u');
    l.insert(t('a'), 'u');
    expect(ids(l)).toEqual(['a']);
    expect(l.active).toBeNull();
    expect(l.recent).toEqual([]);
  });

  it('closing the active tab activates the most recently used one', () => {
    const l = list('a', 'b', 'c', 'd');
    l.activate('b');
    l.activate('d');
    expect(l.remove('d')?.id).toBe('b');
    l.activate('b');
    expect(l.remove('a')).toBeNull(); // not the active one
    expect(l.active?.id).toBe('b');
    expect(l.remove('b')?.id).toBe('c');
    l.activate('c');
    expect(l.remove('c')).toBeNull();
    expect(l.size).toBe(0);
  });

  it('falls back to the right neighbour without history', () => {
    const l = new TabList<{ id: string }>();
    for (const n of ['a', 'b', 'c']) l.insert(t(n));
    l.activate('b');
    // MRU only holds b: the tab now at its index.
    expect(l.remove('b')?.id).toBe('c');
  });

  it('next / previous wrap, go to 1…9 (9 = last)', () => {
    const l = list('a', 'b', 'c');
    expect(l.neighbour(1)?.id).toBe('a');
    expect(l.neighbour(-1)?.id).toBe('b');
    expect(l.nth(1)?.id).toBe('a');
    expect(l.nth(2)?.id).toBe('b');
    expect(l.nth(5)).toBeUndefined();
    expect(l.nth(9)?.id).toBe('c');
  });

  it('moves tabs, clamped', () => {
    const l = list('a', 'b', 'c');
    expect(l.move('a', 1)).toBe(true);
    expect(ids(l)).toEqual(['b', 'a', 'c']);
    expect(l.move('c', 1)).toBe(false);
    expect(l.move('c', -5)).toBe(true);
    expect(ids(l)).toEqual(['c', 'b', 'a']);
    expect(l.moveTo('c', 2)).toBe(true);
    expect(ids(l)).toEqual(['b', 'a', 'c']);
  });

  it('keeps the MRU order', () => {
    const l = list('a', 'b', 'c');
    l.activate('a');
    expect(l.recent).toEqual(['a', 'c', 'b']);
    expect(l.find((x) => x.id === 'b')?.id).toBe('b');
  });
});

describe('previewsToRelease', () => {
  it('keeps the 3 most recently used previews', () => {
    const recent = ['f', 'e', 'd', 'c', 'b', 'a'];
    expect(previewsToRelease(recent, ['a', 'b', 'c', 'd', 'e', 'f'], 3)).toEqual(['a', 'b', 'c']);
    expect(previewsToRelease(recent, ['e', 'f'], 3)).toEqual([]);
  });
});

describe('ClosedTabs', () => {
  it('pops the most recently closed file that is not open, at most 20', () => {
    const c = new ClosedTabs();
    for (let i = 0; i < 25; i++) c.push({ path: `/${i}.md`, index: i });
    expect(c.size).toBe(20);
    c.push({ path: '/3.md', index: 1 });
    expect(c.size).toBe(20);
    expect(c.pop()).toEqual({ path: '/3.md', index: 1 });
    expect(c.pop((p) => p === '/24.md')?.path).toBe('/23.md');
    expect(c.size).toBe(17);
  });
});

describe('insertAt', () => {
  it('puts a tab back at its index, clamped', () => {
    const l = list('a', 'b');
    l.insertAt({ id: 'c' }, 1);
    l.insertAt({ id: 'd' }, 99);
    expect(ids(l)).toEqual(['a', 'c', 'b', 'd']);
  });
});
