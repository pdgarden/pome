// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry, FinderApi, Plan, Preview, Reply } from './api';
import { Finder, type FinderHost, type Start } from './popup';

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
  '': { dir: '', entries: ROOT },
  'notes/': { dir: 'notes', parentEntries: ROOT, entries: [entry('notes/x.md')] },
  no: { dir: '', filter: 'no', entries: [folder('notes')] },
};

function replyTo(query: string, search: boolean): Reply {
  if (search && query === '')
    return { mode: 'recent', entries: [entry('b.md')], create: null, status };
  if (search)
    return { mode: 'fuzzy', entries: [entry('notes/x.md'), entry('a.md')], create: null, status };
  return {
    mode: 'path',
    dir: '',
    filter: '',
    parent: null,
    parentEntries: [],
    entries: [],
    message: null,
    create: null,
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
    currentPlace: () => ({ file: '/h/work/a.md', dir: '' }),
    rootChanged: vi.fn(),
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
    query: vi.fn((q: string, search: boolean) => Promise.resolve(replyTo(q, search))),
    preview: vi.fn((): Promise<Preview> =>
      Promise.resolve({ kind: 'text', text: '# hi', truncated: false }),
    ),
    path: vi.fn((p: string) => Promise.resolve(`/h/work/${p}`)),
    openExternal: vi.fn(() => Promise.resolve(true)),
    create: vi.fn((q: string): Promise<Plan> =>
      Promise.resolve({
        path: q.replace(/^\/|\/$/g, '') + (q.endsWith('/') ? '' : '.md'),
        isDir: q.endsWith('/'),
      }),
    ),
    place: vi.fn(() =>
      Promise.resolve({ dir: 'notes', file: 'notes/x.md', listed: true, root: null }),
    ),
    history: vi.fn(() => Promise.resolve([])),
    record: vi.fn(() => Promise.resolve()),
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

const open = async (start: Start = 'browse', early: KeyboardEvent[] = []): Promise<void> => {
  finder.open(start, { restoreFocus: restore, early });
  await flush();
};
/** Opened, then `query` typed. */
const openAt = async (query: string): Promise<void> => {
  await open();
  type(query);
  await flush();
};
const mode = (): string | null | undefined => document.querySelector('.finder-mode')?.textContent;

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
    expect([input().value, selected()]).toEqual(['', 'notes/']);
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
    type('no');
    await flush();
    input().setSelectionRange(0, 0);
    expect(press('ArrowRight')).toBe(false);
    input().setSelectionRange(2, 2);
    expect(press('ArrowRight')).toBe(true);
    await flush();
    expect(input().value).toBe('notes/');
  });

  it('Fuzzy: reveals the file in its folder', async () => {
    await open('search');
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
    expect(vi.mocked(api.query).mock.calls.at(-1)?.[2]).toBe(true);
  });
});

describe('browse and search (Mod+U)', () => {
  const asked = (): unknown[] => vi.mocked(api.query).mock.calls.at(-1)?.slice(0, 2) ?? [];

  it('opens in the mode asked for; typing never changes it', async () => {
    await open('search');
    expect([mode(), rows()]).toEqual(['search', ['b.md']]);
    for (const q of ['proj/tauri', '/proj/tauri']) {
      type(q);
      await flush();
      expect([mode(), ...asked()]).toEqual(['search', 'proj/tauri', true]);
    }
    await open();
    type('tauri');
    expect([mode(), ...asked()]).toEqual(['browse', 'tauri', false]);
  });

  it('searches what was filtered, then comes back to the folder', async () => {
    await openAt('notes/ta:3');
    expect(press('u', { metaKey: true })).toBe(true);
    expect([mode(), input().value, ...asked()]).toEqual(['search', 'ta:3', 'ta', true]);
    await flush();
    ctrl('u');
    expect([mode(), input().value, ...asked()]).toEqual([
      'browse',
      'notes/ta:3',
      'notes/ta',
      false,
    ]);
  });

  it('going to a folder browses; the label switches too', async () => {
    await open('search');
    type('x');
    await flush();
    ctrl('l');
    await flush();
    expect([mode(), input().value, selected()]).toEqual(['browse', 'notes/', 'x.md']);
    document.querySelector<HTMLElement>('.finder-mode')?.click();
    await flush();
    expect([mode(), input().value]).toEqual(['search', '']);
  });
});

describe('answers', () => {
  it('drops the one of an older query', async () => {
    await open();
    const answers: ((r: Reply) => void)[] = [];
    vi.mocked(api.query).mockImplementation(() => new Promise((r) => answers.push(r)));
    type('old');
    type('new');
    answers[1]?.({ mode: 'fuzzy', entries: [entry('new.md')], create: null, status });
    answers[0]?.({ mode: 'fuzzy', entries: [entry('old.md')], create: null, status });
    await flush();
    expect(rows()).toEqual(['new.md']);
  });

  it('keys wait for the rows they act on, in order', async () => {
    await open();
    type('no');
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
    type('no');
    press('Tab');
    expect(press('x')).toBe(true);
    await flush();
    expect(input().value).toBe('notes/x');
  });

  it('many keys behind a waiting one: each in its turn', async () => {
    await open();
    type('no');
    press('Tab');
    for (const key of ['x', 'y']) press(key);
    ctrl('u');
    for (const key of ['a', 'b', 'c']) press(key);
    for (let i = 0; i < 8; i++) await flush();
    expect([mode(), input().value]).toEqual(['search', 'xyabc']);
    expect(vi.mocked(api.query).mock.calls.map((c) => c[0])).toContain('notes/xy');
  });

  it('a change on the disk keeps the selection on its path', async () => {
    await open();
    ctrl('j');
    expect(selected()).toBe('a.md');
    LISTS[''] = { dir: '', entries: [folder('drafts'), ...ROOT] };
    changed();
    await flush();
    expect(rows()).toHaveLength(4);
    expect(selected()).toBe('a.md');
    LISTS[''] = { dir: '', entries: ROOT };
  });

  it('asks again while the index is being built', async () => {
    vi.mocked(api.query).mockResolvedValueOnce({
      ...replyTo('', false),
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
      ...replyTo('', false),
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
    await open('search');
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
    await openAt('img/');
    press('Enter');
    press('Enter');
    await flush();
    expect(api.openExternal).toHaveBeenCalledOnce();
    expect(host.revealed).toHaveBeenCalledWith('run.command');
    expect(host.openFile).not.toHaveBeenCalled();
  });

  it('a file gone: an error, the finder stays and lists again', async () => {
    vi.mocked(api.path).mockRejectedValue('b.md no longer exists');
    await open('search');
    press('Enter');
    changed(); // the watcher, at the same time
    await flush();
    const error = document.querySelector<HTMLElement>('.finder-error');
    expect([error?.hidden, error?.textContent]).toEqual([false, 'b.md no longer exists']);
    expect(vi.mocked(api.query).mock.calls.length).toBeGreaterThan(1);
    type('x');
    expect(error?.hidden).toBe(true);
  });
});

const modEnter = (): boolean => press('Enter', { metaKey: true });
const errorText = (): string | null | undefined =>
  document.querySelector('.finder-error')?.textContent;

describe('creating', () => {
  const plan = (path: string, isDir = false): Plan => ({ path, isDir });
  const fuzzy = (entries: Entry[], create: Plan | null, indexing = false): Reply => ({
    mode: 'fuzzy',
    entries,
    create,
    status: { ...status, indexing },
  });
  const CREATE = 'Create new.md';

  it('Mod+Enter creates the path typed, whatever row is selected', async () => {
    await open();
    type('no:12');
    await flush();
    expect(selected()).toBe('notes/');
    expect(modEnter()).toBe(true);
    await flush();
    expect(api.create).toHaveBeenCalledWith('no');
    expect(host.openFile).toHaveBeenCalledWith('/h/work/no.md', { line: 12, col: null }, false);
    expect(finder.isOpen).toBe(false);
  });

  it('a folder is browsed, the keys typed meanwhile kept', async () => {
    await open();
    type('notes/');
    modEnter();
    press('o');
    expect(input().value).toBe('notes/');
    await flush();
    expect([input().value, finder.isOpen]).toEqual(['notes/o', true]);
    expect(host.openFile).not.toHaveBeenCalled();
    expect(api.record).not.toHaveBeenCalled();
  });

  it('a refusal says why and changes nothing', async () => {
    vi.mocked(api.create).mockRejectedValue('That path is outside the workspace');
    await open();
    type('../x');
    modEnter();
    await flush();
    expect(errorText()).toBe('That path is outside the workspace');
    expect([finder.isOpen, input().value]).toEqual([true, '../x']);
    type('../');
    expect(errorText()).toBe('');
  });

  it('not for headings; closed meanwhile, nothing opens', async () => {
    await open();
    type('@x');
    modEnter();
    expect(api.create).not.toHaveBeenCalled();
    type('new');
    await flush();
    modEnter();
    press('Escape');
    await flush();
    expect(api.create).toHaveBeenCalledOnce();
    expect(host.openFile).not.toHaveBeenCalled();
  });

  it('the row is last, selected only when alone; Enter creates', async () => {
    await open();
    vi.mocked(api.query).mockResolvedValueOnce(fuzzy([entry('renew.md')], plan('new.md')));
    type('new');
    await flush();
    expect([rows(), selected()]).toEqual([['renew.md', CREATE], 'renew.md']);
    vi.mocked(api.query).mockResolvedValueOnce(fuzzy([], plan('new.md')));
    type('new');
    await flush();
    expect(selected()).toBe(CREATE);
    expect(document.querySelector('.finder-list')?.textContent).toMatch(/^No matching files/);
    expect(document.querySelector('.finder-preview')?.textContent).toContain('New file');
    press('Enter', { metaKey: true, shiftKey: true });
    await flush();
    expect(api.create).not.toHaveBeenCalled();
    press('Enter');
    await flush();
    expect(api.create).toHaveBeenCalledWith('new');
  });

  it('a refresh leaves it for a file found, unless it was chosen', async () => {
    await open();
    const reply = vi.mocked(api.query);
    reply.mockResolvedValue(fuzzy([], plan('new.md')));
    type('new');
    await flush();
    reply.mockResolvedValue(fuzzy([entry('renew.md')], plan('new.md')));
    changed();
    await flush();
    expect(selected()).toBe('renew.md');
    press('ArrowDown');
    reply.mockResolvedValue(fuzzy([entry('a-new.md'), entry('renew.md')], plan('new.md')));
    changed();
    await flush();
    expect(selected()).toBe(CREATE);
    // Created by someone else: its row.
    reply.mockResolvedValue(fuzzy([entry('a-new.md'), entry('new.md')], null));
    changed();
    await flush();
    expect(selected()).toBe('new.md');
  });

  it('while indexing, Enter doesn’t create what may be found later', async () => {
    await open();
    vi.mocked(api.query).mockResolvedValue(fuzzy([], plan('new.md'), true));
    type('new');
    await flush();
    expect([rows(), selected()]).toEqual([[CREATE], undefined]);
    press('Enter');
    await flush();
    expect(api.create).not.toHaveBeenCalled();
    press('ArrowDown');
    expect(selected()).toBe(CREATE);
  });
});

describe('the current file’s folder (Ctrl+G)', () => {
  it('waits for the rows, selects the file, keeps the keys after it', async () => {
    await open();
    type('no');
    press('Tab');
    ctrl('g');
    ctrl('h');
    await flush();
    await flush();
    expect(api.place).toHaveBeenCalledWith('/h/work/a.md', '', false);
    expect([input().value, selected()]).toEqual(['', 'notes/']);
    expect(host.rootChanged).not.toHaveBeenCalled();
  });

  it('a file the list hides is named in full', async () => {
    const x = entry('notes/x.txt', { hidden: true });
    LISTS['notes/x.txt'] = { dir: 'notes', filter: 'x.txt', entries: [x] };
    vi.mocked(api.place).mockResolvedValue({
      dir: 'notes',
      file: 'notes/x.txt',
      listed: false,
      root: null,
    });
    await open();
    ctrl('g');
    await flush();
    expect([input().value, selected()]).toEqual(['notes/x.txt', 'x.txt']);
  });

  it('outside the root, the root follows', async () => {
    let root = '/h/work';
    host.root = () => root;
    host.rootChanged = vi.fn((r: string) => {
      root = r;
    });
    vi.mocked(api.place).mockResolvedValue({
      dir: '',
      file: 'b.md',
      listed: true,
      root: '/h/other',
    });
    await open();
    ctrl('g');
    await flush();
    expect(document.querySelector('.finder-root')?.textContent).toBe('~/other');
    expect([input().value, selected()]).toEqual(['', 'b.md']);
    expect(api.history).toHaveBeenCalledTimes(2);
  });

  it('untitled without a folder: nothing; a folder gone: says so', async () => {
    host.currentPlace = () => null;
    await open();
    ctrl('g');
    await flush();
    expect(api.place).not.toHaveBeenCalled();
    host.currentPlace = () => ({ file: null, dir: '/gone' });
    vi.mocked(api.place).mockRejectedValue('No folder /gone');
    ctrl('g');
    await flush();
    expect(errorText()).toBe('No folder /gone');
  });
});

describe('suggestions', () => {
  const ghost = (): string | null | undefined =>
    document.querySelector('.finder-ghost-rest')?.textContent;
  beforeEach(() => {
    vi.mocked(api.history).mockResolvedValue(['/notes/deep/x.md', 'notable']);
  });

  it('→ accepts, Alt+→ up to the next /, then → browses again', async () => {
    await open();
    expect(ghost()).toBe('');
    type('no');
    expect(ghost()).toBe('tes/deep/x.md');
    expect(press('ArrowRight', { altKey: true })).toBe(true);
    expect([input().value, ghost()]).toEqual(['notes/', 'deep/x.md']);
    expect(press('ArrowRight')).toBe(true);
    expect([input().value, ghost()]).toEqual(['notes/deep/x.md', '']);
    expect(press('ArrowRight', { altKey: true })).toBe(false);
    type('');
    await flush();
    press('ArrowRight');
    await flush();
    // Browsing goes on: the past path isn't in the way.
    expect([input().value, ghost()]).toEqual(['notes/', '']);
    type('notes/d');
    expect(ghost()).toBe('eep/x.md');
  });

  it('End and Ctrl+E accept; only with the caret at the end', async () => {
    await open('search');
    type('nota');
    input().setSelectionRange(1, 1);
    input().dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft' }));
    expect(ghost()).toBe('');
    expect(press('ArrowRight')).toBe(false);
    expect(press('End')).toBe(false);
    ctrl('e');
    expect([input().selectionStart, ghost()]).toEqual([4, 'ble']);
    ctrl('e');
    expect(input().value).toBe('notable');
    type('nota');
    expect(press('End')).toBe(true);
    expect(input().value).toBe('notable');
  });

  it('records the full path from Path mode, the query from Fuzzy', async () => {
    await openAt('notes/');
    press('Enter');
    await flush();
    await open('search');
    type('ab:12');
    press('Enter');
    await flush();
    await open('search');
    press('Enter'); // a recent file
    await flush();
    await open('search');
    type('todo');
    modEnter();
    await flush();
    expect(vi.mocked(api.record).mock.calls).toEqual([['/notes/x.md'], ['ab'], ['todo']]);
  });
});

describe('keys and focus', () => {
  it('keys typed while the code loads', async () => {
    await open('browse', [
      new KeyboardEvent('keydown', { key: 'n' }),
      new KeyboardEvent('keydown', { key: 'o' }),
    ]);
    expect(input().value).toBe('no');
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

  it('Ctrl+W before the caret', async () => {
    await openAt('notes/deep');
    ctrl('w');
    expect(input().value).toBe('notes/');
    type('one two');
    input().setSelectionRange(3, 3);
    ctrl('w');
    expect(input().value).toBe(' two');
  });

  it('a click selects, a double click opens, the parent column browses', async () => {
    await openAt('notes/');
    const parent = document.querySelectorAll<HTMLElement>('.finder-parent .finder-row');
    parent[1]?.click();
    await flush();
    expect([input().value, selected()]).toEqual(['', 'a.md']);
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
  LISTS['<'] = { dir: '', filter: '<', entries: [entry(name, { spans: [[0, 4]] })] };
  vi.mocked(api.preview).mockRejectedValue(`${name} is gone`);
  await openAt('<');
  await vi.advanceTimersByTimeAsync(60);
  expect(rows()).toEqual([name]);
  expect(document.querySelector('.finder-preview')?.textContent).toContain(`${name} is gone`);
  LISTS[name] = LISTS['<'];
  type(name);
  vi.mocked(api.path).mockRejectedValue(`${name} no longer exists`);
  press('Enter');
  await flush();
  expect(document.querySelector('.finder-error')?.textContent).toContain(name);
  expect(document.querySelector('img')).toBeNull();
});

it('All files asks the preview again, with the toggle', async () => {
  await open();
  ctrl('j');
  await vi.advanceTimersByTimeAsync(60);
  expect(vi.mocked(api.preview).mock.lastCall?.[1]).toBe(false);
  ctrl('.');
  await vi.advanceTimersByTimeAsync(60);
  expect(api.preview).toHaveBeenCalledTimes(2);
  expect(vi.mocked(api.preview).mock.lastCall?.[1]).toBe(true);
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
