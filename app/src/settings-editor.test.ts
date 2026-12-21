import { describe, expect, it } from 'vitest';
import {
  keybindingsCompletions,
  settingsCompletions,
  type SettingsSchema,
} from './settings-editor';

const schema: SettingsSchema = {
  properties: {
    $schema: { type: 'string' },
    theme: { type: 'string', enum: ['auto', 'light', 'dark'], default: 'auto' },
    'editor.softWrap': { type: 'boolean', default: true },
    'editor.fontSize': { type: 'number', default: 14 },
  },
};

describe('settings completion', () => {
  it('completes keys after { or ,', () => {
    const r = settingsCompletions('{\n  "the', schema);
    expect(r?.from).toBe(4);
    expect(r?.options.map((o) => o.label)).toEqual(['theme', 'editor.softWrap', 'editor.fontSize']);
    expect(r?.options[0]?.apply).toBe('"theme": "auto"');
    expect(settingsCompletions('{ "a": 1,\n  ', schema)?.options).toHaveLength(3);
    expect(settingsCompletions('{ "a": "x', schema)).toBeNull();
  });

  it('completes values of known keys', () => {
    const r = settingsCompletions('  "theme": "d', schema);
    expect(r?.from).toBe('  "theme": '.length);
    expect(r?.options.map((o) => o.label)).toEqual(['"auto"', '"light"', '"dark"']);
    expect(settingsCompletions('"editor.softWrap": ', schema)?.options.map((o) => o.label)).toEqual(
      ['true', 'false'],
    );
    expect(settingsCompletions('"editor.fontSize": ', schema)?.options[0]?.label).toBe('14');
    expect(settingsCompletions('"nope": ', schema)).toBeNull();
  });
});

/** Picks `label` with the cursor at `|`; the line after it. */
function pick(
  complete: (before: string, after: string) => ReturnType<typeof settingsCompletions>,
  line: string,
  label: string,
): string {
  const [before = '', after = ''] = line.split('|');
  const r = complete(before, after);
  const o = r?.options.find((x) => x.label === label);
  if (!r || !o) throw new Error(`no ${label} for ${line}`);
  return before.slice(0, r.from) + o.apply + after.slice(r.over);
}

describe('a closing quote after the cursor is replaced, never doubled', () => {
  const settings = (line: string, label: string) =>
    pick((b, a) => settingsCompletions(b, schema, a), line, label);

  it('settings values', () => {
    expect(settings('"theme": "da|"', '"dark"')).toBe('"theme": "dark"');
    expect(settings('"theme": "|",', '"dark"')).toBe('"theme": "dark",');
    expect(settings('"theme": "li|ght", // x', '"dark"')).toBe('"theme": "dark", // x');
    expect(settings('"theme": "da|', '"dark"')).toBe('"theme": "dark"');
    expect(settings('"editor.softWrap": "|"', 'false')).toBe('"editor.softWrap": false');
  });

  it('settings keys, a value already there kept', () => {
    expect(settings('{ "the|"', 'theme')).toBe('{ "theme": "auto"');
    expect(settings('{ "the|": "dark" }', 'theme')).toBe('{ "theme": "dark" }');
    // The quote after the cursor opens the next key.
    expect(settings('{ "|"theme": "dark" }', 'editor.softWrap')).toBe(
      '{ "editor.softWrap": true"theme": "dark" }',
    );
  });

  it('keybindings fields, commands, when keys', () => {
    const v = { commands: [{ id: 'file.save', title: 'Save' }], whenKeys: ['editorFocus'] };
    const keys = (line: string, label: string) =>
      pick((b, a) => keybindingsCompletions(b, v, a), line, label);
    expect(keys('{ "ke|"', 'key')).toBe('{ "key": ""');
    expect(keys('{ "ke|": "cmd+s" }', 'key')).toBe('{ "key": "cmd+s" }');
    expect(keys('{ "command": "fi|" }', 'file.save')).toBe('{ "command": "file.save" }');
    expect(keys('{ "when": "!ed|" }', 'editorFocus')).toBe('{ "when": "!editorFocus" }');
  });
});

describe('keybindings.json completion', () => {
  const v = {
    commands: [
      { id: 'file.save', title: 'File: Save' },
      { id: 'edit.bold', title: 'Bold' },
    ],
    whenKeys: ['editorFocus', 'previewFocus'],
  };
  it('command ids, also after "-"', () => {
    const r = keybindingsCompletions('{ "key": "cmd+s", "command": "fi', v);
    expect(r?.options.map((o) => o.label)).toEqual(['file.save', 'edit.bold']);
    expect(r?.from).toBe('{ "key": "cmd+s", "command": "'.length);
    const neg = keybindingsCompletions('"command": "-ed', v);
    expect(neg?.from).toBe('"command": "-'.length);
  });
  it('when keys after an operator', () => {
    const r = keybindingsCompletions('"when": "editorFocus && !pre', v);
    expect(r?.options.map((o) => o.label)).toEqual(['editorFocus', 'previewFocus']);
    expect(r?.from).toBe('"when": "editorFocus && !'.length);
  });
  it('fields inside an entry only', () => {
    expect(keybindingsCompletions('[\n  { ', v)?.options.map((o) => o.label)).toEqual([
      'key',
      'command',
      'when',
    ]);
    expect(keybindingsCompletions('[\n  { "key": "x" },\n  ', v)).toBeNull();
  });
});
