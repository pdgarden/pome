import { describe, expect, it } from 'vitest';
import { keybindingsCompletions } from './settings-editor';

/** Picks `label` with the cursor at `|`; the line after it. */
function pick(
  complete: (before: string, after: string) => ReturnType<typeof keybindingsCompletions>,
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
