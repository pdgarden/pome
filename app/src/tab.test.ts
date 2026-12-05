// @vitest-environment happy-dom
import { foldedRanges, foldEffect } from '@codemirror/language';
import { undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { describe, expect, it, vi } from 'vitest';
import {
  createEditorState,
  setEditorDisplay,
  windowConfigEffects,
  DEFAULT_DISPLAY,
} from './editor';
import { Tab } from './tab';

function setup() {
  const root = document.createElement('div');
  document.body.append(root);
  const state = (text: string) =>
    createEditorState({
      text,
      readOnly: false,
      line: null,
      col: null,
      dark: false,
      onUpdate: () => undefined,
    });
  const view = new EditorView({ state: state(''), parent: root });
  const onBackgroundChange = vi.fn();
  const tab = (id: string, text: string): Tab =>
    new Tab({
      id,
      state: state(text),
      view: 'editor',
      fileState: {},
      editorconfig: {},
      detectedIndent: null,
      indentation: { insertSpaces: true, size: 2 },
      bannerRoot: root,
      previewRoot: root,
      editor: () => view,
      onBackgroundChange,
    });
  /** Makes `t` active, `from` (if any) leaving the view. */
  const swap = (from: Tab | null, t: Tab): void => {
    if (from) from.leave(view.state, view.scrollSnapshot());
    view.setState(t.enter());
  };
  return { view, tab, swap, onBackgroundChange };
}

describe('Tab: one view, a state per tab', () => {
  it('keeps undo history, selection and folds per tab', () => {
    const { view, tab, swap } = setup();
    const a = tab('a', 'alpha\nbeta\ngamma\n');
    const b = tab('b', 'one\ntwo\n');
    swap(null, a);
    view.dispatch({ changes: { from: 0, insert: 'X' }, selection: { anchor: 3 } });
    view.dispatch({ effects: foldEffect.of({ from: 7, to: 12 }) });
    swap(a, b);
    expect(view.state.doc.toString()).toBe('one\ntwo\n');
    view.dispatch({ changes: { from: 0, insert: 'Y' } });
    swap(b, a);
    expect(view.state.doc.toString()).toBe('Xalpha\nbeta\ngamma\n');
    expect(view.state.selection.main.head).toBe(3);
    expect(foldedRanges(view.state).size).toBe(1);
    // Undo in a undoes a's edit, not b's.
    undo(view);
    expect(view.state.doc.toString()).toBe('alpha\nbeta\ngamma\n');
    swap(a, b);
    expect(view.state.doc.toString()).toBe('Yone\ntwo\n');
    undo(view);
    expect(view.state.doc.toString()).toBe('one\ntwo\n');
  });

  it('a background tab is edited through its host (reload), not the view', () => {
    const { view, tab, swap, onBackgroundChange } = setup();
    const a = tab('a', 'a\n');
    const b = tab('b', 'b\n');
    swap(null, a);
    b.host.dispatch({ changes: { from: 0, insert: 'disk ' } });
    expect(onBackgroundChange).toHaveBeenCalledWith(b);
    expect(view.state.doc.toString()).toBe('a\n');
    expect(b.host.state.doc.toString()).toBe('disk b\n');
    // The active tab's host is the view.
    a.host.dispatch({ changes: { from: 0, insert: '!' } });
    expect(view.state.doc.toString()).toBe('!a\n');
    swap(a, b);
    expect(view.state.doc.toString()).toBe('disk b\n');
    // Undo goes back past the reload (§5.2).
    undo(view);
    expect(view.state.doc.toString()).toBe('b\n');
  });

  it('window configuration reaches a background state on activation', () => {
    const { view, tab, swap } = setup();
    const a = tab('a', 'a\n');
    const b = tab('b', 'b\n');
    swap(null, a);
    setEditorDisplay(view, { ...DEFAULT_DISPLAY, lineNumbers: false });
    expect(view.dom.querySelector('.cm-lineNumbers')).toBeNull();
    // b still has its old configuration until updated.
    b.update({
      effects: windowConfigEffects({
        dark: false,
        display: { ...DEFAULT_DISPLAY, lineNumbers: false },
        completion: [],
        keys: [],
      }),
    });
    swap(a, b);
    expect(view.dom.querySelector('.cm-lineNumbers')).toBeNull();
  });
});
