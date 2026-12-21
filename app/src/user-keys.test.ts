import { describe, expect, it } from 'vitest';
import type { Keybinding } from './keybindings';
import { checkWhen, fromVsCodeKey, mergeKeymap, type UserEntry } from './user-keys';

const defaults: Keybinding[] = [
  { key: 'Mod+S', command: 'file.save' },
  { key: 'Mod+E', command: 'edit.inlineCode', editor: true },
  { key: 'Mod+F', command: 'edit.find', when: '!previewFocus' },
  { key: 'Mod+F', command: 'preview.find', when: 'previewFocus' },
  { key: 'Mod+Alt+K Z', command: 'view.toggleZen' },
];
const known = new Set([...defaults.map((d) => d.command), 'file.saveAs', 'edit.bold', 'tab.next']);
const opts = (mac: boolean) => ({
  mac,
  whenKeys: ['editorFocus', 'previewFocus', 'multipleTabs', 'view'],
  known: (id: string) => known.has(id),
  editing: (id: string) => id.startsWith('edit.') && id !== 'edit.find',
});
const e = (key: string, command: string, line: number, when?: string): UserEntry => ({
  key,
  command,
  line,
  when,
});

describe('VS Code key strings', () => {
  it('modifiers, chords, named keys', () => {
    expect(fromVsCodeKey('cmd+shift+p', true)).toBe('Cmd+Shift+P');
    expect(fromVsCodeKey('ctrl+k ctrl+s', false)).toBe('Ctrl+K Ctrl+S');
    expect(fromVsCodeKey('alt+up', true)).toBe('Alt+up');
    expect(fromVsCodeKey('ctrl+pagedown', false)).toBe('Ctrl+pagedown');
    expect(fromVsCodeKey('shift+f6', true)).toBe('Shift+f6');
    expect(fromVsCodeKey('mod+]', true)).toBe('Mod+]');
    expect(fromVsCodeKey('option+cmd+[', true)).toBe('Alt+Cmd+[');
    expect(fromVsCodeKey('ctrl++', false)).toBe('Ctrl++');
  });

  it('errors', () => {
    expect(() => fromVsCodeKey('hyper+a', true)).toThrow(/modifier/);
    expect(() => fromVsCodeKey('ctrl+nope', true)).toThrow(/unknown key/);
    expect(() => fromVsCodeKey('a b c', true)).toThrow(/two keys/);
    expect(() => fromVsCodeKey('  ', true)).toThrow();
  });

  it('when clauses the dispatcher reads', () => {
    expect(checkWhen("editorFocus && view == 'split'")).toBeNull();
    expect(checkWhen('!previewFocus || multipleTabs')).toBeNull();
    expect(checkWhen('(a && b)')).toMatch(/parentheses/);
    expect(checkWhen('a =~ /x/')).toMatch(/supported/);
  });
});

describe('merge with the defaults', () => {
  it('a rebinding is added last and wins', () => {
    const m = mergeKeymap(defaults, [e('cmd+alt+s', 'file.save', 2)], opts(true));
    expect(m.warnings).toEqual([]);
    expect(m.keymap.at(-1)).toEqual({ key: 'Cmd+Alt+S', command: 'file.save', user: { line: 2 } });
    expect(m.keymap).toHaveLength(defaults.length + 1);
  });

  it('"-id" removes a default on that key (and when); "" unbinds a key', () => {
    const m = mergeKeymap(
      defaults,
      [
        e('cmd+e', '-edit.inlineCode', 2),
        e('cmd+f', '-preview.find', 3, 'previewFocus'),
        e('cmd+s', '', 4),
      ],
      opts(true),
    );
    expect(m.warnings).toEqual([]);
    expect(m.keymap.map((b) => b.command)).toEqual(['edit.find', 'view.toggleZen']);
    expect(m.removed.map((b) => b.command)).toEqual([
      'edit.inlineCode',
      'preview.find',
      'file.save',
    ]);
  });

  it('`ctrl` is `Mod` off macOS, not on macOS', () => {
    expect(mergeKeymap(defaults, [e('ctrl+s', '', 1)], opts(false)).removed).toHaveLength(1);
    expect(mergeKeymap(defaults, [e('ctrl+s', '', 1)], opts(true)).warnings).toEqual([
      'line 1: nothing is bound to "ctrl+s"',
    ]);
  });

  it('editing commands: a single key stays in the editor keymap, a chord goes to the dispatcher', () => {
    const m = mergeKeymap(
      defaults,
      [e('cmd+u', 'edit.bold', 2), e('cmd+alt+k b', 'edit.bold', 3)],
      opts(true),
    );
    expect(m.keymap.at(-2)).toMatchObject({ key: 'Cmd+U', editor: true });
    expect(m.keymap.at(-1)).toMatchObject({ key: 'Cmd+Alt+K B', when: 'editorFocus' });
    expect(m.keymap.at(-1)?.editor).toBeUndefined();
  });

  it('a `when` is kept; bad entries skipped with their line, the rest applies', () => {
    const m = mergeKeymap(
      defaults,
      [
        e('cmd+t', 'tab.next', 2, 'multipleTabs'),
        e('cmd+x', 'no.such', 3),
        e('cmd+nope', 'tab.next', 4),
        e('cmd+y', 'tab.next', 5, '(a)'),
        e('cmd+q', '-tab.next', 6),
        e('cmd+shift+s', 'file.saveAs', 7),
      ],
      opts(true),
    );
    expect(m.keymap.slice(defaults.length).map((b) => [b.key, b.command, b.when])).toEqual([
      ['Cmd+T', 'tab.next', 'multipleTabs'],
      ['Cmd+Shift+S', 'file.saveAs', undefined],
    ]);
    expect(m.warnings).toEqual([
      'line 3: unknown command "no.such"',
      'line 4: key "cmd+nope": unknown key "nope"',
      'line 5: parentheses aren’t supported in "when"',
      'line 6: "tab.next" isn\'t bound to "cmd+q"',
    ]);
  });

  it('an unknown `when` key is reported, the entry kept', () => {
    const m = mergeKeymap(
      defaults,
      [
        e('cmd+t', 'tab.next', 2, "editorFocuss && view == 'split'"),
        e('cmd+u', 'tab.next', 3, 'true'),
      ],
      opts(true),
    );
    expect(m.warnings).toEqual(['line 2: unknown context key "editorFocuss" in "when"']);
    expect(m.keymap).toHaveLength(defaults.length + 2);
  });

  it('later user entries can remove earlier user ones', () => {
    const m = mergeKeymap(
      defaults,
      [e('cmd+t', 'tab.next', 2), e('cmd+t', '-tab.next', 3)],
      opts(true),
    );
    expect(m.keymap).toHaveLength(defaults.length);
    expect(m.removed).toEqual([]);
  });
});
