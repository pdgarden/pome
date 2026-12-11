// @vitest-environment happy-dom
import { history, undo } from '@codemirror/commands';
import { codeFolding, ensureSyntaxTree, foldedRanges } from '@codemirror/language';
import { EditorSelection, EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it } from 'vitest';
import { markdownSupport } from '../editor';
import { revealAll } from '../editor-display';
import { richExtension, toggleTaskAt } from './index';
import { richOptions } from './test-options';

afterEach(() => document.body.replaceChildren());

function richView(doc: string, cursor = doc.length, more: Extension = []): EditorView {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [
      markdownSupport(),
      history(),
      EditorState.allowMultipleSelections.of(true),
      richExtension(richOptions()),
      more,
    ],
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

describe('Rich §9, §10', () => {
  const lines = (view: EditorView): string[] =>
    [...view.contentDOM.querySelectorAll('.cm-line')].map((l) => l.textContent ?? '');

  it('rich.revealAll shows every marker, the cursor anywhere', () => {
    const view = richView('## Title\n\na **b** and [l](u)\n\nend', 0, revealAll.of(true));
    expect(lines(view)).toContain('## Title');
    expect(lines(view)).toContain('a **b** and [l](u)');
    view.destroy();
  });

  it('a heading chevron folds and unfolds its section, the cursor left alone', () => {
    const view = richView('# A\n\nbody\n\n# B\n\nmore', 12, codeFolding());
    const chevron = (): HTMLElement | null =>
      view.contentDOM.querySelector<HTMLElement>('.cm-line .cm-rich-fold');
    expect(chevron()?.getAttribute('aria-label')).toBe('Fold section');
    const click = (): void => {
      chevron()?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    };
    click();
    expect(foldedRanges(view.state).size).toBe(1);
    expect(view.state.selection.main.head).toBe(12);
    expect(view.contentDOM.querySelector('.cm-rich-folded')).not.toBeNull();
    click();
    expect(foldedRanges(view.state).size).toBe(0);
    view.destroy();
  });

  it('a column selection (one range per line) stays as is in Rich', () => {
    const ranges = [EditorSelection.range(0, 2), EditorSelection.range(4, 6)];
    const view = richView('abcd\nefgh');
    view.dispatch({ selection: EditorSelection.create(ranges) });
    expect(view.state.selection.ranges.map((r) => [r.from, r.to])).toEqual([
      [0, 2],
      [4, 6],
    ]);
    view.destroy();
  });
});
