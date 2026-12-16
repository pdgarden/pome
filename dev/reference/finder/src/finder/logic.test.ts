import { describe, expect, it } from 'vitest';
import {
  commonPrefix,
  completePath,
  deletePreviousSegment,
  dirQuery,
  formatSize,
  highlight,
  iconKind,
  middleTruncate,
  modeOf,
  parentOf,
} from './logic';

describe('modes', () => {
  it('follows the query', () => {
    expect(modeOf('')).toBe('recent');
    expect(modeOf('tau ed')).toBe('fuzzy');
    expect(modeOf('notes/')).toBe('path');
    expect(modeOf('/')).toBe('path');
    expect(modeOf('.')).toBe('path');
    expect(modeOf('..')).toBe('path');
  });
});

describe('icons', () => {
  it('follow the extension', () => {
    expect(iconKind('a.md', false)).toBe('md');
    expect(iconKind('a.markdown', false)).toBe('md');
    expect(iconKind('a.mdx', false)).toBe('md');
    expect(iconKind('a.txt', false)).toBe('text');
    expect(iconKind('a.png', false)).toBe('image');
    expect(iconKind('a.test.ts', false)).toBe('code');
    expect(iconKind('a.zip', false)).toBe('other');
    expect(iconKind('README.MD', false)).toBe('md');
    expect(iconKind('photo.JPG', false)).toBe('image');
  });

  it('handles names without an extension, dotfiles and folders', () => {
    expect(iconKind('Makefile', false)).toBe('other');
    expect(iconKind('md', false)).toBe('other');
    expect(iconKind('.gitignore', false)).toBe('other');
    expect(iconKind('notes', true)).toBe('dir');
    expect(iconKind('foo.md', true)).toBe('dir');
  });
});

describe('query edits', () => {
  it('Ctrl+W deletes a segment or a word', () => {
    expect(deletePreviousSegment('a/b/')).toBe('a/');
    expect(deletePreviousSegment('a/bc')).toBe('a/');
    expect(deletePreviousSegment('foo bar')).toBe('foo ');
    expect(deletePreviousSegment('notes')).toBe('');
    expect(deletePreviousSegment('/')).toBe('');
  });

  it('folders as queries', () => {
    expect(dirQuery('')).toBe('/');
    expect(dirQuery('a/b')).toBe('a/b/');
    expect(parentOf('a/b')).toBe('a');
    expect(parentOf('a')).toBe('');
  });
});

describe('Tab completion', () => {
  const e = (name: string, isDir = false) => ({ name, path: `n/${name}`, isDir });

  it('extends to the common prefix, case-insensitively', () => {
    expect(commonPrefix(['Project-a', 'project-b'])).toBe('Project-');
    expect(completePath('n/pr', 'pr', [e('Project-a'), e('project-b')], null)).toEqual({
      query: 'n/Project-',
    });
  });

  it('enters a single folder', () => {
    expect(completePath('n/pro', 'pro', [e('projects', true)], null)).toEqual({
      query: 'n/projects/',
    });
  });

  it('completes the selection when the prefix is stuck', () => {
    const entries = [e('data.md'), e('tauri.md')];
    expect(completePath('n/ta', 'ta', entries, entries[1]!)).toEqual({
      query: 'n/tauri.md',
      select: 'n/tauri.md',
    });
    expect(completePath('n/ta', 'ta', [], null)).toBeNull();
  });
});

describe('rendering helpers', () => {
  it('highlights runs', () => {
    expect(highlight(Array.from('abcd'), new Set([1, 2]))).toEqual([
      { text: 'a', hit: false },
      { text: 'bc', hit: true },
      { text: 'd', hit: false },
    ]);
  });

  it('truncates the middle, keeping indices', () => {
    const out = middleTruncate(Array.from('abcdefghij'), 5);
    expect(out.map(([c]) => c).join('')).toBe('ab…ij');
    expect(out.map(([, i]) => i)).toEqual([0, 1, -1, 8, 9]);
    expect(middleTruncate(Array.from('abc'), 5)).toHaveLength(3);
  });

  it('formats sizes', () => {
    expect(formatSize(12)).toBe('12 B');
    expect(formatSize(2048)).toBe('2.0 KB');
    expect(formatSize(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});

describe('history', () => {
  it('keeps the most recent first, deduplicated', async () => {
    const { pushHistory } = await import('./logic');
    let h = pushHistory([], '/a/x.md');
    h = pushHistory(h, 'foo');
    h = pushHistory(h, '/a/x.md');
    expect(h).toEqual(['/a/x.md', 'foo']);
    expect(pushHistory(h, '/')).toEqual(h);
    expect(pushHistory(h, '')).toEqual(h);
  });

  it('suggests the most recent extension of the typed text', async () => {
    const { suggest } = await import('./logic');
    const h = ['/docs/new.md', '/Docs/old.md', 'readme'];
    expect(suggest(h, '/d')).toBe('/docs/new.md');
    expect(suggest(h, '/Docs/o')).toBe('/Docs/old.md');
    expect(suggest(h, 're')).toBe('readme');
    expect(suggest(h, 'readme')).toBeNull();
    expect(suggest(h, '/')).toBeNull();
    expect(suggest(h, '')).toBeNull();
    expect(suggest(h, 'zzz')).toBeNull();
  });

  it('accepts one segment at a time', async () => {
    const { acceptNextSegment } = await import('./logic');
    expect(acceptNextSegment('/d', '/docs/sub/x.md')).toBe('/docs/');
    expect(acceptNextSegment('/docs/', '/docs/sub/x.md')).toBe('/docs/sub/');
    expect(acceptNextSegment('/docs/sub/', '/docs/sub/x.md')).toBe('/docs/sub/x.md');
    expect(acceptNextSegment('tau', 'tauri editor')).toBe('tauri');
  });
});
