/** Select All by block (P5, EDITOR_SPEC §5.1): each level, nesting, edges. */
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, type Transaction } from '@codemirror/state';
import { describe, expect, it, vi } from 'vitest';
import { selectAllScoped } from './edit-commands';
import { markdownSupport } from './editor';
import { parsed, show, st, stopClock } from './test-state';

stopClock();

function state(marked: string): EditorState {
  const s = st(marked);
  return parsed(
    EditorState.create({
      doc: s.doc,
      selection: s.selection,
      extensions: [EditorState.allowMultipleSelections.of(true), markdownSupport()],
    }),
  );
}

/** A state whose parse stopped early (its time ran out), the clock stopped again after it. */
function cutState(doc: string, cursor: number): EditorState {
  let now = Date.now();
  vi.mocked(Date.now).mockImplementation(() => (now += 25));
  const s = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [markdownSupport()],
  });
  vi.mocked(Date.now).mockReturnValue(now);
  expect(syntaxTree(s).length).toBeLessThan(doc.length / 2);
  return s;
}

/** What `n` presses select, one after the other (`ALL`: the document). */
const ALL = '<all>';
function presses(marked: string, n: number): string[] {
  let s = state(marked);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    selectAllScoped({
      state: s,
      dispatch: (tr: Transaction) => {
        s = tr.state;
      },
    });
    const { from, to } = s.selection.main;
    expect(s.selection.ranges.length).toBe(1);
    out.push(from === 0 && to === s.doc.length ? ALL : s.sliceDoc(from, to));
  }
  return out;
}

const around = (block: string): string => `before\n\n${block}\n\nafter`;

describe('Select All by block', () => {
  it.each([
    ['fenced code', '```js\nlet ¦a;\n\nb();\n```', 'let a;\n\nb();'],
    ['tilde fence', '~~~\na¦\n~~~', 'a'],
    ['Mermaid', '```mermaid\ngraph TD\n¦A-->B\n```', 'graph TD\nA-->B'],
    ['math', '$$\nx¦^2\ny\n$$', 'x^2\ny'],
    ['math fence', '```math\nx¦^2\n```', 'x^2'],
    ['indented code', '    a¦\n\n    b', '    a\n\n    b'],
    ['alert', '> [!NOTE]\n> te¦xt', '> [!NOTE]\n> text'],
    ['quote', '> a¦\n> b\nlazy', '> a\n> b\nlazy'],
    ['table', '| a | b |\n|---|---|\n| 1¦ | 2 |', '| a | b |\n|---|---|\n| 1 | 2 |'],
  ])('%s, then the document', (_name, block, first) => {
    expect(presses(around(block), 3)).toEqual([first, ALL, ALL]);
  });

  it.each(['pa¦ra', '# He¦ad', '- it¦em\n- b', '<div>\nx¦\n</div>'])('%j: the document', (b) => {
    expect(presses(around(b), 1)).toEqual([ALL]);
  });

  it('front matter: between the delimiters', () => {
    for (const d of ['---', '+++'])
      expect(presses(`${d}\na¦\nb\n${d}\ntext`, 2)).toEqual(['a\nb', ALL]);
    expect(presses('---¦\na: 1\n---\ntext', 1)).toEqual(['a: 1']);
    expect(presses('---\n¦---\ntext', 1)).toEqual([ALL]);
  });

  it('a cursor on a fence line, or in the indentation, is in the block', () => {
    for (const b of ['¦```js\nx\n```', '```j¦s\nx\n```', '```js\nx\n¦```', '```js\nx\n```¦'])
      expect(presses(around(b), 2)).toEqual(['x', ALL]);
    expect(presses(around('$$¦\nx\n$$'), 1)).toEqual(['x']);
    expect(presses(around('¦    a\n    b'), 1)).toEqual(['    a\n    b']);
    expect(presses(around('¦> a'), 1)).toEqual(['> a']);
  });

  it('nested blocks, innermost first', () => {
    const q = '> t\n>\n> ```js\n> a\n> b¦\n> ```';
    expect(presses(around(q), 3)).toEqual(['a\n> b', q.replace('¦', ''), ALL]);
    expect(presses(around('> a\n> > b¦'), 2)).toEqual(['> a\n> > b', ALL]);
    expect(presses(around('> a\n>\n> | x¦ |\n> |---|'), 2)).toEqual([
      '| x |\n> |---|',
      '> a\n>\n> | x |\n> |---|',
    ]);
    expect(presses(around('- a\n\n  ```sh\n  ls¦\n  ```'), 2)).toEqual(['ls', ALL]);
  });

  describe('<details>', () => {
    const D = '<details>\n<summary>S</summary>\n\ntext\n\n```js\na\n```\n\n</details>';

    it('from its text, summary or tags: the whole of it, then the document', () => {
      for (const at of ['te|xt', '<summ|ary>', 'S|</summary>', '|<details>', '</details>|'])
        expect(presses(around(D.replace(at.replace('|', ''), at.replace('|', '¦'))), 2)).toEqual([
          D,
          ALL,
        ]);
    });

    it('code in it: the code first', () => {
      expect(presses(around(D.replace('\na\n', '\na¦\n')), 3)).toEqual(['a', D, ALL]);
    });

    it('without blank lines, with attributes, in capitals', () => {
      const b = '<DETAILS open class="x">\n<summary>S</summary>\nte¦xt\n</DETAILS>';
      expect(presses(around(b), 2)).toEqual([b.replace('¦', ''), ALL]);
    });

    it('closed at the end of a paragraph', () => {
      expect(presses(around('<details>\n\nte¦xt</details>'), 1)).toEqual([
        '<details>\n\ntext</details>',
      ]);
    });

    it('nested: each one is a level', () => {
      const inner = '<details>\n\nb\n\n</details>';
      const outer = `<details>\n\na\n\n${inner}\n\nc\n\n</details>`;
      expect(presses(around(outer.replace('b', 'b¦')), 3)).toEqual([inner, outer, ALL]);
      expect(presses(around(outer.replace('\nc', '\nc¦')), 2)).toEqual([outer, ALL]);
    });

    it('in a quote, around a quote, in a list item', () => {
      const q = '> <details>\n>\n> x\n>\n> </details>\n>\n> end';
      expect(presses(around(q.replace('x', 'x¦')), 3)).toEqual([
        '<details>\n>\n> x\n>\n> </details>',
        q,
        ALL,
      ]);
      const d = '<details>\n\n> x\n\n</details>';
      expect(presses(around(d.replace('x', 'x¦')), 3)).toEqual(['> x', d, ALL]);
      expect(presses(around('- a\n\n  <details>\n\n  x¦\n\n  </details>'), 2)).toEqual([
        '  <details>\n\n  x\n\n  </details>',
        ALL,
      ]);
    });

    it('beside it, unclosed, or not a tag: the document', () => {
      expect(presses(`be¦fore\n\n${D}`, 1)).toEqual([ALL]);
      expect(presses(`${D}\n\naf¦ter\n\n${D}`, 1)).toEqual([ALL]);
      expect(presses('<details>\n\nx¦\n\nafter', 1)).toEqual([ALL]);
      expect(presses('> <details>\n\nx¦\n\n</details>', 1)).toEqual([ALL]);
      expect(presses('<!-- <details> -->\n\nx¦\n\n</details>', 1)).toEqual([ALL]);
      expect(presses('```html\n<details>\n```\n\nx¦\n\n</details>', 1)).toEqual([ALL]);
      expect(presses('`<details>`\n\nx¦\n\n</details>', 1)).toEqual([ALL]);
    });

    it('an end past the parsed part of the document', () => {
      const body = Array.from({ length: 5_000 }, (_, i) => `line ${i}\n`).join('\n');
      const d = `<details>\n\n${body}\n</details>`;
      let s = cutState(`${d}\n\nafter`, 14);
      selectAllScoped({ state: s, dispatch: (tr) => (s = tr.state) });
      expect(s.sliceDoc(s.selection.main.from, s.selection.main.to)).toBe(d);
    });
  });

  it('skips empty content', () => {
    expect(presses(around('```js¦\n```'), 1)).toEqual([ALL]);
    expect(presses(around('```\n¦\n```'), 1)).toEqual([ALL]);
    expect(presses(around('$$¦\n$$'), 1)).toEqual([ALL]);
    expect(presses(around('> ```¦\n> ```'), 2)).toEqual(['> ```\n> ```', ALL]);
  });

  it('an unclosed fence at the end of the document', () => {
    expect(presses('text\n\n```js\na\nb¦', 2)).toEqual(['a\nb', ALL]);
    expect(presses('text\n\n$$\na\nb¦', 2)).toEqual(['a\nb', ALL]);
  });

  it('a selection in the block, or reaching outside it', () => {
    expect(presses(around('```\n«a\nb» c\n```'), 2)).toEqual(['a\nb c', ALL]);
    expect(presses('be«fore\n\n```\na» b\n```', 1)).toEqual([ALL]);
    expect(presses('```\na «b\n```\n\naf»ter', 1)).toEqual([ALL]);
    // Fences included: past the content.
    expect(presses(around('«```\na\n```»'), 1)).toEqual([ALL]);
  });

  it('several cursors: the document', () => {
    expect(presses(around('```\na¦\nb¦\n```'), 1)).toEqual([ALL]);
  });

  it('blocks written in a fence are its text', () => {
    expect(presses(around('```md\n> a¦\n\nb\n```'), 2)).toEqual(['> a\n\nb', ALL]);
  });

  it('CRLF documents', () => {
    expect(presses('x\r\n\r\n```\r\na¦\r\nb\r\n```\r\n', 2)).toEqual(['a\nb', ALL]);
  });

  it('a block longer than the parsed part of the document', () => {
    const body = Array.from({ length: 20_000 }, (_, i) => `> line ${i}`).join('\n');
    const doc = `text\n\n${body}\n\nafter`;
    let s = cutState(doc, 10);
    selectAllScoped({ state: s, dispatch: (tr) => (s = tr.state) });
    expect(s.sliceDoc(s.selection.main.from, s.selection.main.to)).toBe(body);
    expect(show(state('a¦'))).toBe('a¦');
  });
});
