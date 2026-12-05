import { describe, expect, it } from 'vitest';
import { PathFilter } from './path-fuzzy';
import { emptyQueryRows, parseQuery, queryRows, relativeTo, tilde } from './quick-open';

describe('Quick Open query', () => {
  it(':line[:col] and @', () => {
    expect(parseQuery('readme')).toEqual({ mode: 'file', text: 'readme', line: null, col: null });
    expect(parseQuery('readme:42')).toEqual({ mode: 'file', text: 'readme', line: 42, col: null });
    expect(parseQuery('readme:42:7')).toEqual({ mode: 'file', text: 'readme', line: 42, col: 7 });
    expect(parseQuery(':12')).toMatchObject({ text: '', line: 12 });
    expect(parseQuery('a:b')).toMatchObject({ text: 'a:b', line: null });
    expect(parseQuery('@intro')).toEqual({ mode: 'heading', text: 'intro', line: null, col: null });
  });

  it('paths relative to the root, home as ~', () => {
    expect(relativeTo('/r', '/r/docs/a.md')).toBe('docs/a.md');
    expect(relativeTo('/r/', '/r/a.md')).toBe('a.md');
    expect(relativeTo('/r', '/rx/a.md')).toBeNull();
    expect(tilde('/Users/me/x/a.md', '/Users/me')).toBe('~/x/a.md');
    expect(tilde('/opt/a.md', '/Users/me')).toBe('/opt/a.md');
  });
});

describe('Quick Open rows', () => {
  const all = ['a.md', 'docs/b.md', 'docs/c.md', 'd.md'];
  const rows = { open: new Set(['docs/c.md']), recent: ['d.md', 'docs/c.md', 'gone.md'] };
  const q = parseQuery('');

  it('empty query: open tabs, recent files, then the rest, no duplicates', () => {
    const items = emptyQueryRows(all, rows, q, 100);
    expect(items.map((i) => [i.label, i.description, i.tag])).toEqual([
      ['c.md', 'docs', 'open'],
      ['d.md', '', 'recent'],
      ['gone.md', '', 'recent'],
      ['a.md', '', undefined],
      ['b.md', 'docs', undefined],
    ]);
    expect(emptyQueryRows(all, rows, q, 2)).toHaveLength(2);
  });

  it('a query: matched characters split between the name and its folder', () => {
    const f = new PathFilter();
    f.set(all);
    const [first] = queryRows(f.filter('dob', 10), rows, parseQuery('dob:3'));
    expect(first?.label).toBe('b.md');
    expect(first?.description).toBe('docs');
    expect(first?.descriptionHighlights).toEqual([0, 1]);
    expect(first?.highlights).toEqual([0]);
    expect(first?.value).toEqual({
      kind: 'file',
      rel: 'docs/b.md',
      line: 3,
      col: null,
      newWindow: false,
    });
  });
});
