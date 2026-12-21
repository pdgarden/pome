// @vitest-environment happy-dom
import { currentCompletions, startCompletion } from '@codemirror/autocomplete';
import { foldable } from '@codemirror/language';
import { forEachDiagnostic, forceLinting } from '@codemirror/lint';
import { runScopeHandlers } from '@codemirror/view';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import type { DocumentInfo } from './document';
import type { SettingsSchema } from './settings-editor';

const invoke = vi.fn<(cmd: string) => Promise<void>>(() => Promise.resolve());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ message: vi.fn(), confirm: vi.fn(), save: vi.fn() }));

const { createEditor, setEditorLanguage } = await import('./editor');
const { FileSession } = await import('./file-session');
const { Banners } = await import('./banners');
const { defaultSettingsLanguage } = await import('./settings-editor');

const schema = JSON.parse(
  readFileSync(resolve('src-tauri/tests/settings-schema.json'), 'utf8'),
) as SettingsSchema;

/** The shape `defaults_document` (`settings.rs`) writes. */
const TEXT = `// Every pome setting with its default (read-only).
{
  // ── General ──

  // Color theme.
  "theme": "system",

  // ── Editor ──

  // Editor font size, in px.
  "editor.fontSize": 14,
}
`;

function open() {
  const doc: DocumentInfo = {
    text: TEXT,
    path: null,
    origin: 'untitled',
    exists: false,
    encoding: 'UTF-8',
    bom: false,
    eol: '\n',
    readOnly: true,
    writable: false,
    malformed: false,
    warning: null,
  };
  const parent = document.createElement('div');
  document.body.append(parent);
  const ref: { s?: InstanceType<typeof FileSession> } = {};
  const view = createEditor({
    parent,
    text: doc.text,
    readOnly: doc.readOnly,
    line: null,
    col: null,
    dark: false,
    onUpdate: (u) => {
      if (u.docChanged) ref.s?.edited();
    },
  });
  const session = new FileSession({
    id: 'd1',
    host: view,
    doc,
    backupKey: 'u-01',
    banners: new Banners(document.createElement('div')),
    openDiskVersion: vi.fn(),
    onSave: () => ({ ensureFinalNewline: false, trimTrailingWhitespace: false }),
    onChange: vi.fn(),
  });
  ref.s = session;
  setEditorLanguage(
    view,
    defaultSettingsLanguage(schema, () => undefined),
  );
  return { view, session };
}

it('default settings: no edits, not dirty, never saved', async () => {
  const { view, session } = open();
  view.dispatch({ selection: { anchor: 5 } });
  for (const key of ['Enter', 'Backspace', 'Delete', 'Tab', '(']) {
    for (const mod of [{}, { shiftKey: true }, { altKey: true }, { ctrlKey: true }])
      runScopeHandlers(view, new KeyboardEvent('keydown', { key, ...mod }), 'editor');
  }
  expect(view.state.readOnly).toBe(true);
  expect(view.state.doc.toString()).toBe(TEXT);
  expect(session.dirty).toBe(false);
  expect(await session.save(false)).toBe(false);
  expect(await session.closeRequested()).toBe(true);
  expect(invoke.mock.calls.filter(([cmd]) => cmd === 'save_document')).toEqual([]);
});

it('default settings: no completion, no squiggle, sections fold', () => {
  const { view } = open();
  startCompletion(view);
  expect(currentCompletions(view.state)).toEqual([]);
  forceLinting(view);
  let problems = 0;
  forEachDiagnostic(view.state, () => problems++);
  expect(problems).toBe(0);
  const folded = (title: string): string | null => {
    const line = view.state.doc.lineAt(TEXT.indexOf(title));
    const r = foldable(view.state, line.from, line.to);
    return r && view.state.sliceDoc(r.from, r.to);
  };
  expect(folded('── General')).toBe('\n\n  // Color theme.\n  "theme": "system",');
  expect(folded('── Editor')).toBe('\n\n  // Editor font size, in px.\n  "editor.fontSize": 14,');
  expect(folded('// Color theme')).toBeNull();
});
