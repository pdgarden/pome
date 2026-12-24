// @vitest-environment happy-dom
import { diagnosticCount, forEachDiagnostic } from '@codemirror/lint';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commandTooltip, LINT_DELAY_MS, settingTooltip } from './config-lint';
import type { Keybinding } from './keybindings';
import { commandAt, validateKeybindings, type KeybindingsRules } from './keybindings-lint';
import { keybindingsLanguage, settingsLanguage, type SettingsSchema } from './settings-editor';
import { settingAt } from './settings-validate';
import { THEMES } from './theme';

const schema = JSON.parse(
  readFileSync(resolve('src-tauri/tests/settings-schema.json'), 'utf8'),
) as SettingsSchema;

const commands = [
  { id: 'file.save', title: 'File: Save' },
  { id: 'edit.bold', title: 'Edit: Bold' },
];
const defaults: Keybinding[] = [{ key: 'Mod+S', command: 'file.save' }];
const rules: KeybindingsRules = {
  mac: true,
  os: 'mac',
  defaults,
  whenKeys: ['editorFocus', 'view'],
  known: (id) => commands.some((c) => c.id === id),
  editing: (id) => id.startsWith('edit.'),
};

/** `[text under the squiggle, severity, message]`. */
const lint = (text: string) =>
  validateKeybindings(text, rules).map((p) => [text.slice(p.from, p.to), p.severity, p.message]);

describe('keybindings.json problems', () => {
  it('nothing in a valid file', () => {
    expect(lint('')).toEqual([]);
    expect(
      lint(`// mine
[
  { "key": "cmd+d", "command": "edit.bold", "when": "editorFocus && view == 'split'" }, // x
  { "key": "cmd+s", "command": "-file.save" },
  { "key": "ctrl+k ctrl+b", "command": "edit.bold", "os": "linux" },
  { "key": "ctrl+u", "command": "", "os": "windows" },
]`),
    ).toEqual([]);
  });

  it('each wrong value underlined', () => {
    const entry = (more: string) => `[{ "key": "cmd+d", "command": "edit.bold", ${more} }]`;
    expect(lint('[{ "key": "cmd+", "command": "edit.bold" }]')).toEqual([
      ['"cmd+"', 'error', 'key "cmd+": no key in "cmd+"'],
    ]);
    expect(lint('[{ "key": "cmd+d", "command": "no.such" }]')).toEqual([
      ['"no.such"', 'error', 'unknown command "no.such"'],
    ]);
    expect(lint('[{ "key": "cmd+d", "command": "-no.such" }]')[0]?.[2]).toBe(
      'unknown command "no.such"',
    );
    expect(lint(entry('"when": "editorFocuss"'))).toEqual([
      ['"editorFocuss"', 'warning', 'unknown context key "editorFocuss" in "when"'],
    ]);
    expect(lint(entry('"when": "(view)"'))[0]?.slice(0, 2)).toEqual(['"(view)"', 'error']);
    expect(lint(entry('"when": 3'))).toEqual([['3', 'error', '"when" must be a string']]);
    expect(lint(entry('"os": "bsd"'))).toEqual([
      ['"bsd"', 'error', '"os" must be "mac", "windows" or "linux"'],
    ]);
    expect(lint(entry('"args": {}, "foo": 1')).map((p) => p.slice(0, 2))).toEqual([
      ['"args"', 'warning'],
      ['"foo"', 'warning'],
    ]);
  });

  it('the shape: syntax, not a list, not an entry, missing fields', () => {
    expect(lint('[{]')[0]?.[2]).toMatch(/^syntax error line 1, column 3/);
    expect(lint('{}')[0]).toEqual(['{}', 'error', 'the file must hold a JSON array `[ … ]`']);
    expect(lint('[1]')[0]?.slice(0, 2)).toEqual(['1', 'error']);
    expect(lint('[{}]')).toEqual([
      ['{', 'error', '"key" must be a non-empty string'],
      ['{', 'error', '"command" must be a string'],
    ]);
    expect(lint('[{ "key": " ", "command": 1 }]').map((p) => p[0])).toEqual(['" "', '1']);
  });

  it('a removal of a binding that is not there: on its command', () => {
    expect(lint('[{ "key": "cmd+q", "command": "-file.save" }]')).toEqual([
      ['"-file.save"', 'warning', '"file.save" isn\'t bound to "cmd+q"'],
    ]);
    expect(lint('[{ "key": "cmd+q", "command": "" }]')[0]?.[0]).toBe('""');
  });
});

describe('what is under the pointer', () => {
  const at = (text: string, word: string) => settingAt(text, text.indexOf(word) + 1, schema);

  it('a setting key, flat or nested, its value wrong or not', () => {
    const text = '{ // é\n  "theme": 1, "editor": { "tabSize": 4 }, "nope": 1 }';
    expect(at(text, '"theme"')).toMatchObject({ key: 'theme', invalid: true });
    const nested = at(text, '"tabSize"');
    expect(nested).toMatchObject({ key: 'editor.tabSize', invalid: false });
    expect(text.slice(nested?.from, nested?.to)).toBe('"tabSize"');
    for (const word of ['"editor"', '"nope"', '1', '4']) expect(at(text, word)).toBeNull();
  });

  it('a key while the file has a syntax error', () => {
    const text = '{\n  "theme": ,\n  "editor.tabSize": 4\n';
    expect(at(text, '"editor.tabSize"')).toMatchObject({ key: 'editor.tabSize' });
    expect(at(text, '4')).toBeNull();
  });

  it('a command id, removed ones too', () => {
    const text = '[{ "key": "cmd+s", "command": "-file.save" }]';
    expect(commandAt(text, text.indexOf('file.save'))).toMatchObject({ id: 'file.save' });
    expect(commandAt(text, text.indexOf('cmd+s'))).toBeNull();
    expect(commandAt('[{', 1)).toBeNull();
  });
});

describe('tooltips', () => {
  const setting = (key: string, current: unknown, invalid = false) => {
    const p = schema.properties[key];
    if (!p) throw new Error(key);
    return settingTooltip(p, current, invalid);
  };

  it('a setting: description with its code, type, default, current value', () => {
    const el = setting('editor.fontSize', 16);
    expect(el.textContent).toContain('Editor font size, in px.');
    expect(el.textContent).toContain('Type a number from');
    expect(el.textContent).toContain('Default 14');
    expect(el.textContent).toContain('Current 16');
    expect(setting('theme', 'system').querySelector('code')?.textContent).toBe('system');
  });

  it('an enum: every value with its label', () => {
    const items = [...setting('theme', 'system').querySelectorAll('li')].map((l) => l.textContent);
    expect(items).toHaveLength(THEMES.length);
    expect(items[1]).toBe('"github-light" GitHub light');
  });

  it('a wrong value: the default, now or once saved', () => {
    expect(setting('editor.fontSize', 14, true).textContent).toMatch(/the default is used$/);
    expect(setting('editor.fontSize', 16, true).textContent).toMatch(/used once saved$/);
  });

  it('a command: its title and default key', () => {
    const text = (i: number) =>
      commandTooltip(commands[i] ?? { id: '', title: '' }, defaults, true).textContent;
    expect(text(0)).toMatch(/^File: SaveDefault key .*S$/);
    expect(text(1)).toBe('Edit: BoldDefault key none');
  });
});

describe('squiggles in the editor', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const open = (doc: string, extensions = settingsLanguage(schema, () => undefined)) =>
    new EditorView({
      state: EditorState.create({ doc, extensions }),
      parent: document.body,
    });
  const type = (view: EditorView, from: number, to: number, insert: string) =>
    view.dispatch({ changes: { from, to, insert } });

  it('shown as the file opens, cleared once fixed, after the delay', async () => {
    const view = open('{ "theme": 1 }');
    await vi.advanceTimersByTimeAsync(LINT_DELAY_MS + 10);
    expect(diagnosticCount(view.state)).toBe(1);
    forEachDiagnostic(view.state, (d, from, to) => {
      expect([from, to, d.severity]).toEqual([11, 12, 'error']);
      expect(d.message).toMatch(/^"theme": expected /);
    });
    type(view, 11, 12, '"system"');
    await vi.advanceTimersByTimeAsync(LINT_DELAY_MS - 50);
    expect(diagnosticCount(view.state)).toBe(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(diagnosticCount(view.state)).toBe(0);
    view.destroy();
  });

  it('keybindings.json', async () => {
    const view = open('[]', keybindingsLanguage({ commands, whenKeys: [] }, rules));
    type(view, 1, 1, '{ "key": "cmd+", "command": "file.save" }');
    await vi.advanceTimersByTimeAsync(LINT_DELAY_MS + 10);
    expect(diagnosticCount(view.state)).toBe(1);
    view.destroy();
  });
});
