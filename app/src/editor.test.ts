// @vitest-environment happy-dom
import { EditorSelection } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { createEditor } from './editor';

function editor(text: string) {
  const parent = document.createElement('div');
  document.body.append(parent);
  return createEditor({
    parent,
    text,
    readOnly: false,
    line: null,
    col: null,
    dark: false,
    onUpdate: () => undefined,
  });
}

function paste(view: ReturnType<typeof editor>, text: string): void {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as Event & {
    clipboardData: { getData: (t: string) => string };
  };
  Object.defineProperty(event, 'clipboardData', {
    value: { getData: (t: string) => (t === 'text/plain' ? text : '') },
  });
  view.contentDOM.dispatchEvent(event);
}

describe('editor (§5.1, §5.2)', () => {
  it('pasting N lines into N cursors puts one line per cursor', () => {
    const view = editor('a\nb\nc');
    view.dispatch({
      selection: EditorSelection.create([0, 2, 4].map((p) => EditorSelection.cursor(p + 1))),
    });
    paste(view, 'x\ny\nz');
    expect(view.state.doc.toString()).toBe('ax\nby\ncz');
    view.destroy();
  });

  it('pasting into a different number of cursors pastes the whole text at each', () => {
    const view = editor('a\nb');
    view.dispatch({
      selection: EditorSelection.create([1, 3].map((p) => EditorSelection.cursor(p))),
    });
    paste(view, '1\n2\n3');
    expect(view.state.doc.toString()).toBe('a1\n2\n3\nb1\n2\n3');
    view.destroy();
  });
});
