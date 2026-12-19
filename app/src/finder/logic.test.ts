import { describe, expect, it } from 'vitest';
import type { KeyEventLike } from '../keybindings';
import {
  commonPrefix,
  complete,
  deleteSegment,
  folderQuery,
  formatSize,
  iconKind,
  keyAction,
  middleCut,
  nextSegment,
  parentOf,
  parseQuery,
  pastQuery,
  pieces,
  placeQuery,
  suggest,
  switchMode,
  type Action,
  type Piece,
} from './logic';

describe('query', () => {
  it('mode: never from the text, except headings', () => {
    const mode = (q: string, search: boolean): string => parseQuery(q, search).mode;
    for (const q of ['', '/', '.', '..', 'a/b', 'a', 'tau ed'])
      expect(mode(q, false), q).toBe('path');
    for (const q of ['a', 'a/b', '/a', './a', '/@x', '..', ' '])
      expect(mode(q, true), q).toBe('fuzzy');
    for (const q of ['', '/', './']) expect(mode(q, true), q).toBe('recent');
    for (const search of [true, false]) expect(mode('@a/b', search)).toBe('headings');
  });

  it('a search starts at the root anyway', () => {
    expect(parseQuery('/notes/a:3', true)).toMatchObject({ text: 'notes/a', line: 3 });
    expect(parseQuery('./a', true).text).toBe('a');
    expect(parseQuery('/@x', true).text).toBe('@x');
    expect(parseQuery('/notes/a', false).text).toBe('/notes/a');
  });

  it('Mod+U keeps what was typed, and the folder to come back to', () => {
    const search = (q: string): [string, string] => {
      const to = switchMode(q, false, 'old/');
      return [to.query, to.folder];
    };
    expect(search('tauri:12')).toEqual(['tauri:12', '']);
    expect(search('notes/ta')).toEqual(['ta', 'notes/']);
    expect(search('notes/')).toEqual(['', 'notes/']);
    expect(search('a/..')).toEqual(['', 'a/../']);
    expect(search('/@x')).toEqual(['/@x', '/']);
    expect(search('@intro')).toEqual(['', 'old/']);
    const browse = (q: string): string => switchMode(q, true, 'notes/').query;
    expect(browse('ta')).toBe('notes/ta');
    expect(browse('')).toBe('notes/');
    expect(browse('proj/ta')).toBe('proj/ta');
    expect(browse('@intro')).toBe('notes/');
  });

  it('line suffix', () => {
    const at = (q: string, search = true): unknown[] => {
      const p = parseQuery(q, search);
      return [p.mode, p.text, p.line, p.col];
    };
    expect(at('readme')).toEqual(['fuzzy', 'readme', null, null]);
    expect(at('readme:42')).toEqual(['fuzzy', 'readme', 42, null]);
    expect(at('notes/a.md:42:7', false)).toEqual(['path', 'notes/a.md', 42, 7]);
    expect(at(':12')).toEqual(['recent', '', 12, null]);
    expect(at('a:b')).toEqual(['fuzzy', 'a:b', null, null]);
    expect(at('@intro:3')).toEqual(['headings', 'intro:3', null, null]);
  });

  it('folders', () => {
    expect([parentOf('a/b/c'), parentOf('a')]).toEqual(['a/b', '']);
    expect([folderQuery(''), folderQuery('a/b'), folderQuery('@x')]).toEqual(['', 'a/b/', '/@x/']);
  });

  it('Ctrl+W deletes a segment or a word', () => {
    const cases = { 'a/b/': 'a/', 'a/bc': 'a/', 'foo bar': 'foo ', notes: '', '/': '', '': '' };
    for (const [from, to] of Object.entries(cases)) expect(deleteSegment(from), from).toBe(to);
  });
});

describe('completion', () => {
  const file = (name: string): { name: string; isDir: boolean } => ({ name, isDir: false });
  const folder = (name: string): { name: string; isDir: boolean } => ({ name, isDir: true });

  it('extends to what the entries share, whatever the case', () => {
    expect(commonPrefix(['Project-a', 'project-b'])).toBe('Project-');
    expect(commonPrefix([])).toBe('');
    expect(complete('n/pr', 'pr', [file('Project-a'), file('project-b')], null)).toBe('n/Project-');
  });

  it('enters a folder left alone', () => {
    expect(complete('/no', 'no', [folder('notes')], folder('notes'))).toBe('/notes/');
    expect(complete('.', '', [folder('notes')], null)).toBe('./notes/');
    expect(complete('a/..', '', [folder('notes')], null)).toBe('a/../notes/');
  });

  it('completes the selected entry when nothing is shared', () => {
    const all = [folder('data'), file('tauri.md')];
    expect(complete('n/a', 'a', all, file('tauri.md'))).toBe('n/tauri.md');
    expect(complete('n/a', 'a', all, folder('data'))).toBe('n/data/');
    expect(complete('n/a', 'a', [], null)).toBeNull();
    // Not the headings.
    expect(complete('', '', all, folder('@x'))).toBe('/@x/');
  });

  it('accents written as two characters', () => {
    const names = [file('résumé-1.md'), file('résumé-2.md')];
    expect(complete('/ré', 'ré', names, null)).toBe('/résumé-');
  });
});

describe('highlighting', () => {
  const show = (list: Piece[]): string =>
    list.map((p) => (p.hit ? `[${p.text}]` : p.text)).join('');

  it('a whole text or a part of it', () => {
    expect(show(pieces('abcd', [[1, 3]]))).toBe('a[bc]d');
    expect(
      show(
        pieces(
          'docs/note.md',
          [
            [0, 1],
            [5, 7],
          ],
          5,
        ),
      ),
    ).toBe('[no]te.md');
    expect(show(pieces('docs/note.md', [[3, 7]], 0, 4))).toBe('doc[s]');
    expect(show(pieces('abc', []))).toBe('abc');
  });

  it('keeps accents and surrogate pairs whole', () => {
    expect(show(pieces('été.md', [[0, 1]]))).toBe('[é]té.md');
    expect(show(pieces('a😀b', [[1, 3]]))).toBe('a[😀]b');
    expect(show(pieces('日本語.md', [[1, 2]]))).toBe('日[本]語.md');
  });

  it('a long folder keeps its last part', () => {
    const cut = (p: string): string[] => [p.slice(0, middleCut(p)), p.slice(middleCut(p))];
    expect(cut('a/b/c')).toEqual(['a/b', '/c']);
    expect(cut('a')).toEqual(['a', '']);
    expect(cut('/opt')).toEqual(['/opt', '']);
  });
});

it('icons and sizes', () => {
  const icons = [
    'a.MD',
    'a.mdx',
    'a.txt',
    'a.JPG',
    'a.test.ts',
    'a.zip',
    'md',
    '.gitignore',
    '.md',
  ];
  expect(icons.map((n) => iconKind(n, false))).toEqual([
    'markdown',
    'markdown',
    'text',
    'image',
    'code',
    'other',
    'other',
    'other',
    'other',
  ]);
  expect(iconKind('a.constructor', false)).toBe('other');
  expect(iconKind('x.md', true)).toBe('folder');
  expect([12, 2048, 5 << 20].map(formatSize)).toEqual(['12 B', '2.0 KB', '5.0 MB']);
});

describe('keys', () => {
  const ev = (key: string, mods = '', code = ''): KeyEventLike => ({
    key,
    code: code || (/^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key),
    ctrlKey: mods.includes('c'),
    metaKey: mods.includes('m'),
    altKey: mods.includes('a'),
    shiftKey: mods.includes('s'),
  });
  const CTRL: Record<string, Action> = {
    j: 'next',
    n: 'next',
    k: 'previous',
    p: 'previous',
    l: 'into',
    h: 'up',
    w: 'deleteSegment',
    u: 'switchMode',
    g: 'currentFolder',
    e: 'lineEnd',
  };

  it.each([true, false])('the same on both platforms (macOS: %s)', (mac) => {
    for (const [k, action] of Object.entries(CTRL))
      expect(keyAction(ev(k, 'c'), mac), k).toBe(action);
    expect(keyAction(ev('ArrowDown'), mac)).toBe('next');
    expect(keyAction(ev('Escape'), mac)).toBe('close');
    expect(keyAction(ev('End'), mac)).toBe('lineEnd');
    expect(keyAction(ev('ArrowRight', 'a'), mac)).toBe('acceptSegment');
    expect(keyAction(ev('ArrowLeft', 'a'), mac)).toBeNull();
    expect(keyAction(ev('Tab', 's'), mac)).toBe('nothing');
    for (const e of [ev('a'), ev('Tab', 'c'), ev('n', 'cs'), ev('Shift', 's'), ev('j', 'ca')])
      expect(keyAction(e, mac)).toBeNull();
  });

  it('Mod', () => {
    for (const [mac, mod] of [
      [true, 'm'],
      [false, 'c'],
    ] as const) {
      expect(keyAction(ev('Enter', mod), mac)).toBe('create');
      expect(keyAction(ev('u', mod), mac)).toBe('switchMode');
      expect(keyAction(ev('Enter', `${mod}s`), mac)).toBe('openWindow');
      expect(keyAction(ev('ArrowUp', mod), mac)).toBe('jumpUp');
      expect(keyAction(ev('o', mod), mac)).toBe('openFolder');
      expect(keyAction(ev('s', mod), mac)).toBeNull();
    }
    expect(keyAction(ev('p', 'm'), true)).toBe('currentFolder');
    expect(keyAction(ev('p', 'c'), false)).toBe('previous');
    expect(keyAction(ev('w', 'm'), true)).toBeNull(); // Close Tab
  });

  it('layouts: the character typed', () => {
    for (const mac of [true, false]) {
      // US and QWERTZ, then AZERTY, where `.` is `Shift+;`.
      expect(keyAction(ev('.', 'c', 'Period'), mac)).toBe('toggleAll');
      expect(keyAction(ev('.', 'cs', 'Comma'), mac)).toBe('toggleAll');
      expect(keyAction(ev(':', 'c', 'Period'), mac)).toBeNull();
      // AZERTY: `W` is on the US `Z`.
      expect(keyAction(ev('w', 'c', 'KeyZ'), mac)).toBe('deleteSegment');
      expect(keyAction(ev('z', 'c', 'KeyW'), mac)).toBeNull();
      // Cyrillic: the physical key.
      expect(keyAction(ev('о', 'c', 'KeyJ'), mac)).toBe('next');
    }
    // AltGr types text.
    expect(keyAction(ev('@', 'ca', 'KeyQ'), false)).toBeNull();
  });
});

describe('past queries', () => {
  it('suggests the rest of the most recent one', () => {
    const past = ['/docs/new.md', '/Docs/old.md', 'readme'];
    for (const q of ['/d', './d', 'd']) expect(suggest(past, q, false), q).toBe('ocs/new.md');
    expect(suggest(past, 'docs/O', false)).toBe('ld.md');
    expect(suggest(past, 're', true)).toBe('adme');
    // Each mode has its own.
    expect([suggest(past, 're', false), suggest(past, 'd', true)]).toEqual(['', '']);
    for (const q of ['', '/', 'readme', 'zzz', '@r']) expect(suggest(past, q, true), q).toBe('');
  });

  it('a part ends after the next /', () => {
    expect(nextSegment('tes/deep/x.md')).toBe('tes/');
    expect(nextSegment('/deep/x.md')).toBe('/deep/');
    expect(nextSegment('my file.md')).toBe('my file.md');
    expect(nextSegment('')).toBe('');
  });

  it('what is kept of a query', () => {
    expect(pastQuery(parseQuery('no', true), 'notes/a.md')).toBe('no');
    expect(pastQuery(parseQuery(' no a:12', true), 'notes/a.md')).toBe('no a');
    expect(pastQuery(parseQuery('notes/', false), 'notes/a.md')).toBe('/notes/a.md');
    expect(pastQuery(parseQuery('/no/a', true), 'notes/a.md')).toBe('no/a');
    expect(pastQuery(parseQuery('', true), 'a.md')).toBe('');
  });
});

it('the query showing a file', () => {
  const at = (dir: string, file: string | null, listed: boolean): string =>
    placeQuery({ dir, file, listed });
  expect(at('notes', 'notes/a.md', true)).toBe('notes/');
  expect(at('notes', 'notes/a.txt', false)).toBe('notes/a.txt');
  expect(at('', 'a.txt', false)).toBe('a.txt');
  expect(at('', '@a.txt', false)).toBe('/@a.txt');
  expect(at('', null, false)).toBe('');
});
