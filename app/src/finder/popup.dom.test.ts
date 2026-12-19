// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry, FinderApi, Preview, Reply } from './api';
import { Finder, type FinderHost } from './popup';

const entry = (path: string, more: Partial<Entry> = {}): Entry => ({
  path,
  name: path.slice(path.lastIndexOf('/') + 1),
  isDir: false,
  text: true,
  count: null,
  hidden: false,
  open: false,
  spans: [],
  ...more,
});
const folder = (path: string): Entry => entry(path, { isDir: true, text: false, count: 2 });
const status = { indexing: false, waiting: false, listed: 3, files: 5, truncated: false };

/** What the disk holds, by query. */
const ROOT = [folder('notes'), entry('a.md'), entry('b.md')];
const LISTS: Record<string, Partial<Extract<Reply, { mode: 'path' }>>> = {
  '/': { dir: '', entries: ROOT },
  'notes/': { dir: 'notes', parentEntries: ROOT, entries: [entry('notes/x.md')] },
  '/no': { dir: '', filter: 'no', entries: [folder('notes')] },
  '/notes/': { dir: 'notes', parentEntries: ROOT, entries: [entry('notes/x.md')] },
};

function replyTo(query: string): Reply {
  if (query === '') return { mode: 'recent', entries: [entry('b.md')], status };
  if (!query.includes('/'))
    return { mode: 'fuzzy', entries: [entry('notes/x.md'), entry('a.md')], status };
  return {
    mode: 'path',
    dir: '',
    filter: '',
    parent: null,
    parentEntries: [],
    entries: [],
    message: null,
    ...LISTS[query],
    status,
  };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

let finder: Finder;
let host: { [K in keyof FinderHost]: FinderHost[K] };
let api: FinderApi;
let changed: () => void;
let restore: ReturnType<typeof vi.fn<() => void>>;

const input = (): HTMLInputElement => document.querySelector('.finder-input') as HTMLInputElement;
const rows = (): string[] =>
  [...document.querySelectorAll('.finder-list .finder-row .finder-name')].map(
    (r) => r.textContent ?? '',
  );
const selected = (): string | undefined =>
  document.querySelector('.finder-list [aria-selected="true"] .finder-name')?.textContent;
const press = (key: string, o: KeyboardEventInit = {}): boolean =>
  finder.key(
    new KeyboardEvent('keydown', {
      key,
      code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
      ...o,
    }),
  );
const ctrl = (key: string): boolean => press(key, { ctrlKey: true });
const type = (text: string): void => {
  input().value = text;
  input().setSelectionRange(text.length, text.length);
  input().dispatchEvent(new Event('input'));
};

beforeEach(() => {
  vi.useFakeTimers();
  restore = vi.fn();
  host = {
    mac: true,
    home: '/h',
    root: () => '/h/work',
    current: () => ({ path: '/h/work/a.md', name: 'a.md' }),
    openPaths: () => ['/h/work/a.md'],
    headings: () => [
      { level: 1, text: 'Intro', line: 1, from: 0 },
      { level: 2, text: 'Usage', line: 5, from: 40 },
    ],
    openFile: vi.fn(),
    goToLine: vi.fn(),
    goToHeading: vi.fn(),
    revealed: vi.fn(),
    openFolder: vi.fn(),
    closed: vi.fn(),
    perfLog: vi.fn(),
  };
  api = {
    query: vi.fn((q: string) => Promise.resolve(replyTo(q))),
    preview: vi.fn((): Promise<Preview> =>
      Promise.resolve({ kind: 'text', text: '# hi', truncated: false }),
    ),
    path: vi.fn((p: string) => Promise.resolve(`/h/work/${p}`)),
    openExternal: vi.fn(() => Promise.resolve(true)),
    onChange: (f) => {
      changed = f;
    },
  };
  finder = new Finder(host, api);
});
afterEach(() => {
  finder.close();
  vi.useRealTimers();
});

const open = async (query = '/', early: KeyboardEvent[] = []): Promise<void> => {
  finder.open(query, { restoreFocus: restore, early });
  await flush();
};

describe('browsing', () => {
  it('lists the root, goes in and back with the folder selected', async () => {
    await open();
    expect(document.activeElement).toBe(input());
    expect(rows()).toEqual(['notes/', 'a.md', 'b.md']);
    expect(document.querySelector('.finder-root')?.textContent).toBe('~/work');
    ctrl('l');
    await flush();
    expect(input().value).toBe('notes/');
    expect(document.querySelector('.finder-parent [aria-selected="true"]')?.textContent).toBe(
      'notes/',
    );
    ctrl('h');
    await flush();
    expect([input().value, selected()]).toEqual(['/', 'notes/']);
  });

  it('wraps by one row, not by three', async () => {
    await open();
    ctrl('k');
    expect(selected()).toBe('b.md');
    press('ArrowDown');
    expect(selected()).toBe('notes/');
    press('ArrowDown', { metaKey: true });
    expect(selected()).toBe('b.md');
    press('ArrowDown', { metaKey: true });
    expect(selected()).toBe('b.md');
  });

  it('arrows browse only with the caret at the end', async () => {
    await open();
    input().setSelectionRange(0, 0);
    expect(press('ArrowRight')).toBe(false);
    input().setSelectionRange(1, 1);
    expect(press('ArrowRight')).toBe(true);
    await flush();
    expect(input().value).toBe('notes/');
  });

  it('Fuzzy: reveals the file in its folder', async () => {
    await open('');
    type('x');
    await flush();
    press('Tab');
    await flush();
    expect([input().value, selected()]).toEqual(['notes/', 'x.md']);
  });

  it('All files is kept for the next opening', async () => {
    await open();
    press('.', { ctrlKey: true, code: 'Period' });
    await flush();
    finder.close();
    await open();
    expect(vi.mocked(api.query).mock.calls.at(-1)?.[1]).toBe(true);
  });
});

describe('answers', () => {
  it('drops the one of an older query', async () => {
    await open();
    const answers: ((r: Reply) => void)[] = [];
    vi.mocked(api.query).mockImplementation(() => new Promise((r) => answers.push(r)));
    type('old');
    type('new');
    answers[1]?.({ mode: 'fuzzy', entries: [entry('new.md')], status });
    answers[0]?.({ mode: 'fuzzy', entries: [entry('old.md')], status });
    await flush();
    expect(rows()).toEqual(['new.md']);
  });

  it('keys wait for the rows they act on, in order', async () => {
    await open();
    type('/no');
    press('Tab');
    press('Enter');
    await flush();
    expect(host.openFile).toHaveBeenCalledWith(
      '/h/work/notes/x.md',
      { line: null, col: null },
      false,
    );
  });

  it('characters typed after a waiting key stay after it', async () => {
    await open();
    type('/no');
    press('Tab');
    expect(press('x')).toBe(true);
    await flush();
    expect(input().value).toBe('/notes/x');
  });

  it('a change on the disk keeps the selection on its path', async () => {
    await open();
    ctrl('j');
    expect(selected()).toBe('a.md');
    LISTS['/'] = { dir: '', entries: [folder('drafts'), ...ROOT] };
    changed();
    await flush();
    expect(rows()).toHaveLength(4);
    expect(selected()).toBe('a.md');
    LISTS['/'] = { dir: '', entries: ROOT };
  });

  it('asks again while the index is being built', async () => {
    vi.mocked(api.query).mockResolvedValueOnce({
      ...replyTo('/'),
      status: { ...status, indexing: true },
    });
    await open();
    expect(document.querySelector('.finder-status')?.textContent).toContain('Indexing…');
    await vi.advanceTimersByTimeAsync(500);
    expect(document.querySelector('.finder-status')?.textContent).toContain('3 md · 5 files');
    expect(api.query).toHaveBeenCalledTimes(2);
  });

  it('says when the root is not indexed, without asking again', async () => {
    vi.mocked(api.query).mockResolvedValueOnce({
      ...replyTo('/'),
      status: { ...status, waiting: true, listed: 0, files: 0 },
    });
    await open();
    expect(document.querySelector('.finder-status')?.textContent).toContain('not indexed');
    await vi.advanceTimersByTimeAsync(500);
    expect(api.query).toHaveBeenCalledTimes(1);
  });
});

describe('opening', () => {
  it('a line suffix, a new window', async () => {
    await open('');
    type('x:12:3');
    press('Enter', { metaKey: true, shiftKey: true });
    await flush();
    expect(host.openFile).toHaveBeenCalledWith('/h/work/notes/x.md', { line: 12, col: 3 }, true);
    expect(restore).toHaveBeenCalledOnce();
    expect(finder.isOpen).toBe(false);
  });

  it(':42 alone is the current file', async () => {
    await open();
    type(':42');
    expect(rows()).toEqual(['a.md']);
    press('Enter');
    expect(host.goToLine).toHaveBeenCalledWith({ line: 42, col: null });
  });

  it('headings', async () => {
    await open();
    type('@us');
    expect(rows()).toEqual(['Usage']);
    press('Enter');
    expect(host.goToHeading).toHaveBeenCalledWith(expect.objectContaining({ line: 5 }));
  });

  it('other files go to their app; a program is only shown', async () => {
    LISTS['img/'] = { dir: 'img', entries: [entry('img/run.command', { text: false })] };
    vi.mocked(api.openExternal).mockResolvedValue(false);
    await open('img/');
    press('Enter');
    press('Enter');
    await flush();
    expect(api.openExternal).toHaveBeenCalledOnce();
    expect(host.revealed).toHaveBeenCalledWith('run.command');
    expect(host.openFile).not.toHaveBeenCalled();
  });

  it('a file gone: an error, the finder stays and lists again', async () => {
    vi.mocked(api.path).mockRejectedValue('b.md no longer exists');
    await open('');
    press('Enter');
    changed(); // the watcher, at the same time
    await flush();
    const error = document.querySelector<HTMLElement>('.finder-error');
    expect([error?.hidden, error?.textContent]).toEqual([false, 'b.md no longer exists']);
    expect(vi.mocked(api.query).mock.calls.length).toBeGreaterThan(1);
    type('x');
    expect(error?.hidden).toBe(true);
  });

  it('Mod+Enter does nothing yet, and nobody else gets it', async () => {
    await open();
    expect(press('Enter', { metaKey: true })).toBe(true);
    await flush();
    expect(finder.isOpen).toBe(true);
  });
});

describe('keys and focus', () => {
  it('keys typed while the code loads', async () => {
    await open('/', [
      new KeyboardEvent('keydown', { key: 'n' }),
      new KeyboardEvent('keydown', { key: 'o' }),
    ]);
    expect(input().value).toBe('/no');
    expect(rows()).toEqual(['notes/']);
  });

  it('leaves other keys and compositions alone', async () => {
    await open();
    expect(press('n')).toBe(false);
    expect(press('s', { metaKey: true })).toBe(false);
    expect(press('Enter', { isComposing: true })).toBe(false);
    expect(finder.isOpen).toBe(true);
  });

  it('Esc and the backdrop close it and give the focus back', async () => {
    await open();
    expect(press('Escape')).toBe(true);
    expect(restore).toHaveBeenCalledOnce();
    expect(host.closed).toHaveBeenCalledOnce();
    expect(press('Escape')).toBe(false);
    await open();
    document
      .querySelector('.finder-backdrop')
      ?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(finder.isOpen).toBe(false);
  });

  it('Ctrl+W before the caret, Ctrl+U', async () => {
    await open('notes/deep');
    ctrl('w');
    expect(input().value).toBe('notes/');
    type('one two');
    input().setSelectionRange(3, 3);
    ctrl('w');
    expect(input().value).toBe(' two');
    await flush();
    ctrl('u');
    expect(input().value).toBe('');
  });

  it('a click selects, a double click opens, the parent column browses', async () => {
    await open('notes/');
    const parent = document.querySelectorAll<HTMLElement>('.finder-parent .finder-row');
    parent[1]?.click();
    await flush();
    expect([input().value, selected()]).toEqual(['/', 'a.md']);
    const row = document.querySelectorAll<HTMLElement>('.finder-list .finder-row')[2];
    row?.click();
    expect(selected()).toBe('b.md');
    row?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await flush();
    expect(host.openFile).toHaveBeenCalledOnce();
  });
});

it('a file name is text everywhere', async () => {
  const name = '<img src=x>.md';
  LISTS['/<'] = { dir: '', filter: '<', entries: [entry(name, { spans: [[0, 4]] })] };
  vi.mocked(api.preview).mockRejectedValue(`${name} is gone`);
  await open('/<');
  await vi.advanceTimersByTimeAsync(60);
  expect(rows()).toEqual([name]);
  expect(document.querySelector('.finder-preview')?.textContent).toContain(`${name} is gone`);
  type(name);
  vi.mocked(api.path).mockRejectedValue(`${name} no longer exists`);
  press('Enter');
  await flush();
  expect(document.querySelector('.finder-error')?.textContent).toContain(name);
  expect(document.querySelector('img')).toBeNull();
});

it('previews settle for 50 ms, then are kept until something changes', async () => {
  await open();
  ctrl('j');
  ctrl('j');
  await vi.advanceTimersByTimeAsync(60);
  expect(api.preview).toHaveBeenCalledTimes(1);
  expect(document.querySelector('.finder-preview pre')?.textContent).toBe('# hi');
  ctrl('k');
  await vi.advanceTimersByTimeAsync(60);
  ctrl('j');
  await vi.advanceTimersByTimeAsync(60);
  expect(api.preview).toHaveBeenCalledTimes(2);
  changed();
  await vi.advanceTimersByTimeAsync(60);
  expect(api.preview).toHaveBeenCalledTimes(3);
});
