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
