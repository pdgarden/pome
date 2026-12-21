// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { undo } from '@codemirror/commands';
import { EditorSelection } from '@codemirror/state';
import type { DocumentInfo } from './document';

type Call = [string, Record<string, unknown>];
const calls: Call[] = [];
/** What `read_document` returns next. */
let disk: Partial<DocumentInfo> = {};

const invoke = vi.fn((cmd: string, args: Record<string, unknown>) => {
  calls.push([cmd, args]);
  if (cmd === 'save_document') return Promise.resolve({ backupKey: 'f-01' });
  if (cmd === 'read_document') return Promise.resolve({ ...baseDoc(), ...disk });
  return Promise.resolve();
});
const message = vi.fn(() => Promise.resolve('Cancel'));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/plugin-dialog', () => ({
  message,
  confirm: vi.fn(() => Promise.resolve(true)),
  save: vi.fn(() => Promise.resolve(null)),
}));

const { FileSession, saveDefaultPath } = await import('./file-session');
const { createEditor } = await import('./editor');
const { Banners } = await import('./banners');

function baseDoc(): DocumentInfo {
  return {
    text: 'one\ntwo\nthree\n',
    path: '/tmp/a.md',
    origin: 'file',
    exists: true,
    encoding: 'UTF-8',
    bom: false,
    eol: '\n',
    readOnly: false,
    writable: true,
    malformed: false,
    warning: null,
  };
}

function setup(
  doc: Partial<DocumentInfo> = {},
  o: Partial<ConstructorParameters<typeof FileSession>[0]> = {},
) {
  const d = { ...baseDoc(), ...doc };
  const parent = document.createElement('div');
  const bannerRoot = document.createElement('div');
  document.body.append(parent, bannerRoot);
  const ref: { s?: InstanceType<typeof FileSession> } = {};
  const view = createEditor({
    parent,
    text: d.text,
    readOnly: d.readOnly,
    line: null,
    col: null,
    dark: false,
    onUpdate: (u) => {
      if (u.docChanged) ref.s?.edited();
    },
  });
  // happy-dom fires `selectionchange` synchronously inside a focused editor's update.
  view.contentDOM.blur();
  const onChange = vi.fn();
  const banners = new Banners(bannerRoot);
  const s = new FileSession({
    id: 'd1',
    host: view,
    doc: d,
    backupKey: 'f-01',
    banners,
    openDiskVersion: () => undefined,
    onChange,
    ...o,
  });
  ref.s = s;
  return { s, view, banners, onChange };
}

const named = (cmd: string): Record<string, unknown>[] =>
  calls.filter(([c]) => c === cmd).map(([, a]) => a);

beforeEach(() => {
  vi.useFakeTimers();
  calls.length = 0;
  disk = {};
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('FileSession', () => {
  it('tracks dirty against the saved text (undo back = clean)', () => {
    const { s, view, onChange } = setup();
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    expect(s.dirty).toBe(true);
    view.dispatch({ changes: { from: 0, to: 1 } });
    expect(s.dirty).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('writes a crash backup ≤ 2 s while typing, removes it once clean', async () => {
    const { view } = setup();
    for (let i = 0; i < 10; i++) {
      view.dispatch({ changes: { from: 0, insert: 'x' } });
      await vi.advanceTimersByTimeAsync(300);
    }
    // 3 s of continuous typing: the 2 s max wait wrote one.
    expect(named('write_backup')).toHaveLength(1);
    expect(named('write_backup')[0]).toMatchObject({
      backup: { key: 'f-01', path: '/tmp/a.md', encoding: 'UTF-8', eol: '\n' },
    });
    view.dispatch({ changes: { from: 0, to: 10 } });
    await vi.runAllTimersAsync();
    expect(named('remove_backup')).toEqual([{ key: 'f-01' }]);
  });

  it('saves with the file format and the final newline', async () => {
    const { s, view } = setup({ text: 'a\r\nb', eol: '\r\n', encoding: 'windows-1252' });
    view.dispatch({ changes: { from: 0, insert: 'é' } });
    expect(await s.save(false)).toBe(true);
    expect(named('save_document')).toEqual([
      {
        id: 'd1',
        path: '/tmp/a.md',
        text: 'éa\r\nb\r\n',
        encoding: 'windows-1252',
        bom: false,
      },
    ]);
    expect(view.state.doc.toString()).toBe('éa\nb\n');
    expect(s.dirty).toBe(false);
  });

  it('auto save: never for pome’s config files, until saved elsewhere', async () => {
    for (const autoSave of ['afterDelay', 'onFocusChange'] as const) {
      calls.length = 0;
      const settings = setup({ path: '/cfg/settings.json' }, { autoSave, configFile: 'settings' });
      settings.view.dispatch({ changes: { from: 0, insert: 'x' } });
      await vi.advanceTimersByTimeAsync(5000);
      settings.s.autoSave.focusLost();
      expect(named('save_document')).toHaveLength(0);
      expect(settings.s.dirty).toBe(true);
      // Explicit save; the mock answers "not a config file" (as after a Save As).
      expect(await settings.s.save(false)).toBe(true);
      expect(settings.s.configFile).toBeNull();

      // Another folder's `settings.json` is a normal file.
      calls.length = 0;
      const other = setup({ path: '/project/settings.json' }, { autoSave });
      other.view.dispatch({ changes: { from: 0, insert: 'x' } });
      await vi.advanceTimersByTimeAsync(5000);
      other.s.autoSave.focusLost();
      await vi.advanceTimersByTimeAsync(0);
      expect(named('save_document')).toHaveLength(1);
    }
  });

  it('a line ending change is dirty and saved', async () => {
    const { s } = setup();
    s.toggleEol();
    expect(s.dirty).toBe(true);
    await s.save(false);
    expect(named('save_document')[0]?.text).toBe('one\r\ntwo\r\nthree\r\n');
    expect(s.dirty).toBe(false);
  });

  it('clean buffer: external change reloads in place, cursor mapped, undo kept', async () => {
    const { s, view } = setup();
    view.dispatch({ changes: { from: 0, insert: 'X' } }); // undoable edit…
    await s.save(false); // …then saved: clean
    view.dispatch({ selection: EditorSelection.cursor(view.state.doc.line(3).from) });
    disk = { text: 'zero\r\nXone\r\ntwo\r\nthree\r\n', eol: '\r\n' };
    await s.diskChanged('changed');
    expect(view.state.doc.toString()).toBe('zero\nXone\ntwo\nthree\n');
    expect(view.state.selection.main.head).toBe(view.state.doc.line(4).from);
    expect(s.dirty).toBe(false);
    expect(s.doc.eol).toBe('\r\n');
    undo(view); // the reload
    expect(view.state.doc.toString()).toBe('Xone\ntwo\nthree\n');
    undo(view); // the edit before it
    expect(view.state.doc.toString()).toBe('one\ntwo\nthree\n');
  });

  it('dirty buffer: external change shows the banner, Reload applies the disk text', async () => {
    const { s, view, banners } = setup();
    view.dispatch({ changes: { from: 0, insert: 'mine ' } });
    disk = { text: 'theirs\n' };
    await s.diskChanged('changed');
    expect(view.state.doc.toString()).toBe('mine one\ntwo\nthree\n');
    expect(banners.has('changed')).toBe(true);
    await s.reload(true);
    expect(view.state.doc.toString()).toBe('theirs\n');
    expect(banners.has('changed')).toBe(false);
    expect(s.dirty).toBe(false);
  });

  it('deleted on disk: dirty, banner; save recreates', async () => {
    const { s, banners } = setup();
    await s.diskChanged('deleted');
    expect(s.dirty).toBe(true);
    expect(banners.has('deleted')).toBe(true);
    await s.save(false);
    expect(named('save_document')).toHaveLength(1);
    expect(s.dirty).toBe(false);
    expect(banners.has('deleted')).toBe(false);
  });

  it('restored backup: dirty with a banner, Discard goes back to the file', () => {
    const { s, view, banners } = setup();
    s.restore('one\nunsaved\n');
    expect(s.dirty).toBe(true);
    expect(banners.has('restored')).toBe(true);
    const discard = [...document.querySelectorAll('.banner button')].find(
      (b) => b.textContent === 'Discard',
    ) as HTMLButtonElement;
    discard.click();
    expect(view.state.doc.toString()).toBe('one\ntwo\nthree\n');
    expect(s.dirty).toBe(false);
  });

  it('invalid encoding: read-only with a banner', () => {
    const { s, view, banners } = setup({ readOnly: true, malformed: true });
    expect(view.state.readOnly).toBe(true);
    expect(banners.has('encoding')).toBe(true);
    expect(s.doc.readOnly).toBe(true);
  });

  it('closing: clean closes and removes the backup; dirty + Cancel stays open', async () => {
    const { s, view } = setup();
    expect(await s.closeRequested()).toBe(true);
    expect(named('remove_backup')).toEqual([{ key: 'f-01' }]);
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    expect(await s.closeRequested()).toBe(false);
    message.mockResolvedValueOnce('Don’t Save');
    expect(await s.closeRequested()).toBe(true);
  });
});

describe('saveDefaultPath', () => {
  it('the file, else Untitled.md in the inherited folder (§4.2)', () => {
    expect(saveDefaultPath('/a/b.md', '/c')).toBe('/a/b.md');
    expect(saveDefaultPath(null, '/a/docs')).toBe('/a/docs/Untitled.md');
    expect(saveDefaultPath(null, '/')).toBe('/Untitled.md');
    expect(saveDefaultPath(null, 'C:\\docs')).toBe('C:\\docs\\Untitled.md');
    expect(saveDefaultPath(null, null)).toBe('Untitled.md');
  });
});
