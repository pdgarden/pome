import { describe, expect, it } from 'vitest';
import { nextUntitled, relativeTo, tabLabels } from './tab-labels';

const t = (id: string, path: string | null, untitled = 0, diskOf?: string) => ({
  id,
  path,
  untitled,
  diskOf,
});

describe('tabLabels', () => {
  it('a text made by pome has its own name', () => {
    const l = tabLabels([{ id: '1', path: null, untitled: 0, title: 'Default Settings' }]);
    expect(l.get('1')).toBe('Default Settings');
  });

  it('uses the file name when it is unique', () => {
    const l = tabLabels([t('1', '/x/a.md'), t('2', '/x/b.md')]);
    expect([...l.values()]).toEqual(['a.md', 'b.md']);
  });

  it('adds the shortest distinct parent path for the same name', () => {
    const l = tabLabels([t('1', '/p/a/README.md'), t('2', '/p/b/README.md'), t('3', '/q/c.md')]);
    expect(l.get('1')).toBe('a/README.md');
    expect(l.get('2')).toBe('b/README.md');
    expect(l.get('3')).toBe('c.md');
  });

  it('goes up as far as needed (nested)', () => {
    const l = tabLabels([t('1', '/x/a/docs/README.md'), t('2', '/x/b/docs/README.md')]);
    expect(l.get('1')).toBe('a/docs/README.md');
    expect(l.get('2')).toBe('b/docs/README.md');
  });

  it('only as far as each tab needs', () => {
    const l = tabLabels([
      t('1', '/x/a/docs/README.md'),
      t('2', '/x/b/docs/README.md'),
      t('3', '/x/c/README.md'),
    ]);
    expect(l.get('3')).toBe('c/README.md');
    expect(l.get('1')).toBe('a/docs/README.md');
  });

  it('names untitled and disk version tabs', () => {
    const l = tabLabels([t('1', null, 1), t('2', null, 3), t('3', null, 0, '/x/a.md')]);
    expect(l.get('1')).toBe('Untitled-1');
    expect(l.get('2')).toBe('Untitled-3');
    expect(l.get('3')).toBe('a.md (on disk)');
  });

  it('handles Windows paths', () => {
    const l = tabLabels([t('1', 'C:\\a\\x.md'), t('2', 'C:\\b\\x.md')]);
    expect(l.get('1')).toBe('a/x.md');
  });
});

describe('nextUntitled', () => {
  it('takes the smallest free number', () => {
    expect(nextUntitled([])).toBe(1);
    expect(nextUntitled([1, 2, 4])).toBe(3);
  });
});

describe('relativeTo', () => {
  it('is relative to the window root, else the file name', () => {
    expect(relativeTo('/r', '/r/docs/a.md')).toBe('docs/a.md');
    expect(relativeTo('/r/', '/r/a.md')).toBe('a.md');
    expect(relativeTo('/r', '/rx/a.md')).toBe('a.md');
    expect(relativeTo('', '/x/a.md')).toBe('a.md');
    expect(relativeTo('C:\\r', 'C:\\r\\a.md')).toBe('a.md');
  });
});
