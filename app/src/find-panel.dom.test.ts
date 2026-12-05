// @vitest-environment happy-dom
import { undo } from '@codemirror/commands';
import { EditorSelection } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { createEditor } from './editor';
import { pushQuery } from './find-history';
import { closeFind, type FindHost, findStep, findValue, openFind } from './find-panel';

function setup(text: string) {
  const pane = document.createElement('div');
  document.body.append(pane);
  const view = createEditor({
    parent: pane,
    text,
    readOnly: false,
    line: null,
    col: null,
    dark: false,
    onUpdate: () => undefined,
  });
  let history: string[] = ['older'];
  const hints: string[] = [];
  let focused = 0;
  const host: FindHost = {
    parent: pane,
    history: { list: () => history, add: (q) => (history = pushQuery(history, q)) },
    hint: (h) => hints.push(h),
    focusEditor: () => {
      focused++;
    },
    onFocus: () => undefined,
    perfLog: () => undefined,
  };
  const panel = (): HTMLElement => pane.querySelector('.find-panel') as HTMLElement;
  const input = (label: string): HTMLInputElement =>
    pane.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
  const type = (label: string, value: string): void => {
    const i = input(label);
    i.value = value;
    i.dispatchEvent(new Event('input'));
  };
  const key = (label: string, k: string, o: KeyboardEventInit = {}): void => {
    input(label).dispatchEvent(new KeyboardEvent('keydown', { key: k, ...o, cancelable: true }));
  };
  const counter = (): string => pane.querySelector('.find-panel .counter')?.textContent ?? '';
  const selected = (): string[] =>
    view.state.selection.ranges.map((r) => view.state.sliceDoc(r.from, r.to));
  return {
    view,
    host,
    panel,
    input,
    type,
    key,
    counter,
    selected,
    hints,
    history: () => history,
    focused: () => focused,
  };
}

describe('find panel (§5.5)', () => {
  it('seeds from the word, searches live, steps with wrap, Esc closes', () => {
    const t = setup('alpha beta alpha gamma alpha');
    t.view.dispatch({ selection: EditorSelection.cursor(7) }); // in "beta"
    openFind(t.view, t.host, false);
    expect(t.panel().hidden).toBe(false);
    expect(t.input('Find').value).toBe('beta');
    expect(t.counter()).toBe('1 of 1');
    t.type('Find', 'alpha');
    expect(t.counter()).toBe('2 of 3'); // first match from where the search started
    t.key('Find', 'Enter');
    expect(t.counter()).toBe('3 of 3');
    t.key('Find', 'Enter');
    expect(t.counter()).toBe('1 of 3');
    expect(t.hints).toContain('Search wrapped');
    t.key('Find', 'Enter', { shiftKey: true });
    expect(t.counter()).toBe('3 of 3');
    t.key('Find', 'Escape');
    expect(t.panel().hidden).toBe(true);
    expect(t.focused()).toBe(1);
    expect(t.selected()).toEqual(['alpha']);
    expect(t.history()[0]).toBe('alpha');
  });

  it('Alt+Enter selects every match; toggles change the matches', () => {
    const t = setup('Foo foo FOO');
    openFind(t.view, t.host, false);
    t.type('Find', 'foo');
    expect(t.counter()).toMatch(/of 3$/);
    (t.panel().querySelector('button[aria-label^="Match Case"]') as HTMLButtonElement).click();
    expect(t.counter()).toBe('1 of 1');
    t.key('Find', 'Enter', { altKey: true });
    expect(t.selected()).toEqual(['foo']);
    t.type('Find', 'x(');
    (t.panel().querySelector('button[aria-label^="Use Regular"]') as HTMLButtonElement).click();
    expect(t.counter()).toBe('Invalid regex');
    closeFind(t.view);
  });

  it('↑ / ↓ browse the shared history', () => {
    const t = setup('abc');
    openFind(t.view, t.host, false);
    t.type('Find', 'new');
    t.key('Find', 'ArrowUp');
    expect(t.input('Find').value).toBe('older');
    t.key('Find', 'ArrowDown');
    expect(t.input('Find').value).toBe('new');
  });

  it('replace one, replace all in one undo step', () => {
    const t = setup('cat cat cat');
    openFind(t.view, t.host, true);
    t.type('Find', 'cat');
    t.type('Replace', 'dog');
    t.key('Replace', 'Enter');
    expect(t.view.state.doc.toString()).toBe('dog cat cat');
    t.key('Replace', 'Enter', { metaKey: true, ctrlKey: true });
    expect(t.view.state.doc.toString()).toBe('dog dog dog');
    undo(t.view);
    expect(t.view.state.doc.toString()).toBe('dog cat cat');
  });

  it('F3 without the panel uses the last query', () => {
    const t = setup('one two one two');
    t.view.dispatch({ selection: EditorSelection.range(0, 3) });
    findStep(t.view, t.host, 1);
    expect(t.view.state.selection.main.from).toBe(8);
    expect(findValue(t.view.state).open).toBe(false);
  });
});
