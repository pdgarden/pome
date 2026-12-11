// @vitest-environment happy-dom
import { history, undo } from '@codemirror/commands';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it } from 'vitest';
import { markdownSupport } from '../editor';
import { richExtension, toggleTaskAt } from './index';
import { richOptions } from './test-options';

afterEach(() => document.body.replaceChildren());

function richView(doc: string, cursor = doc.length): EditorView {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [markdownSupport(), history(), richExtension(richOptions())],
  });
  ensureSyntaxTree(state, doc.length, 5000);
  return new EditorView({ state, parent: document.body });
}

describe('Rich extension (RICH_SPEC §4, §5)', () => {
  it('scopes its stylesheet and draws the reveal in the selection update', () => {
    const view = richView('a **b** c\n\nx');
    expect(view.dom.classList.contains('cm-rich')).toBe(true);
    // Markers hidden: the line's text shows without `**`.
    const line = (): string => view.contentDOM.querySelector('.cm-line')?.textContent ?? '';
    expect(line()).toBe('a b c');
    view.dispatch({ selection: { anchor: 3 } });
    expect(line()).toBe('a **b** c');
    view.destroy();
  });

  it('a task checkbox toggles the source in one undo step', () => {
    const view = richView('- [ ] todo\n\nx');
    expect(view.contentDOM.querySelector('.cm-rich-task input')).not.toBeNull();
    expect(toggleTaskAt(view, 0)).toBe(true);
    expect(view.state.doc.line(1).text).toBe('- [x] todo');
    expect(toggleTaskAt(view, 0)).toBe(true);
    expect(view.state.doc.line(1).text).toBe('- [ ] todo');
    undo(view);
    expect(view.state.doc.line(1).text).toBe('- [x] todo');
    undo(view);
    expect(view.state.doc.line(1).text).toBe('- [ ] todo');
    // Not a task line: nothing.
    expect(toggleTaskAt(view, view.state.doc.length)).toBe(false);
    view.destroy();
  });

  it('copying a selection copies the markdown (the source is the document)', () => {
    const view = richView('a **b** c\n\nx');
    view.dispatch({ selection: { anchor: 0, head: 9 } });
    const { from, to } = view.state.selection.main;
    expect(view.state.sliceDoc(from, to)).toBe('a **b** c');
    view.destroy();
  });
});
