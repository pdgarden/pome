// @vitest-environment happy-dom
import { codeFolding, ensureSyntaxTree, foldable, foldedRanges } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { markdownSupport } from './editor';
import {
  allFoldRanges,
  foldEverything,
  foldToLevel,
  headingFoldRanges,
  unfoldEverything,
} from './folding';

function state(text: string): EditorState {
  const s = EditorState.create({ doc: text, extensions: [markdownSupport(), codeFolding()] });
  ensureSyntaxTree(s, s.doc.length, 5000);
  // `syntaxTree(state)` (the heading fold service) reads the state's own
  // tree: derive a state that holds the finished parse.
  return s.update({}).state;
}

/** The fold range starting on line `n`, as `[first line, last line]`. */
function foldAt(s: EditorState, n: number): [number, number] | null {
  const line = s.doc.line(n);
  const r = foldable(s, line.from, line.to);
  return r ? [s.doc.lineAt(r.from).number, s.doc.lineAt(r.to).number] : null;
}

const DOC = [
  '# One', // 1
  '', // 2
  'Intro paragraph', // 3
  'on two lines.', // 4
  '', // 5
  '## Two', // 6
  '', // 7
  '- item', // 8
  '  - nested', // 9
  '  - nested 2', // 10
  '- single', // 11
  '', // 12
  '```js', // 13
  'let a = 1;', // 14
  '```', // 15
  '', // 16
  '### Three', // 17
  '', // 18
  '<div>', // 19
  'html', // 20
  '</div>', // 21
  '', // 22
  '## Four', // 23
  'text', // 24
].join('\n');

describe('fold ranges', () => {
  it('heading sections end before the next heading of the same or higher level', () => {
    const s = state(DOC);
    expect(foldAt(s, 1)).toEqual([1, 24]);
    expect(foldAt(s, 6)).toEqual([6, 21]);
    expect(foldAt(s, 17)).toEqual([17, 21]);
    expect(foldAt(s, 23)).toEqual([23, 24]);
  });

  it('list items with children, fences, HTML blocks; not paragraphs or one-line items', () => {
    const s = state(DOC);
    expect(foldAt(s, 8)).toEqual([8, 10]);
    expect(foldAt(s, 9)).toBeNull();
    expect(foldAt(s, 11)).toBeNull();
    expect(foldAt(s, 13)).toEqual([13, 15]);
    expect(foldAt(s, 19)).toEqual([19, 21]);
    expect(foldAt(s, 3)).toBeNull();
  });

  it('front matter, YAML and TOML', () => {
    const yaml = state('---\ntitle: x\ntags: [a]\n---\n\n# H\n');
    expect(foldAt(yaml, 1)).toEqual([1, 4]);
    const toml = state('+++\ntitle = "x"\n+++\ntext\n');
    expect(foldAt(toml, 1)).toEqual([1, 3]);
    // Not closed: a thematic break, nothing folds.
    expect(foldAt(state('---\ntext\n'), 1)).toBeNull();
  });

  it('every range, nested ones included', () => {
    const lines = allFoldRanges(state(DOC)).map((r) => r.from);
    expect(lines.length).toBe(7);
  });

  it('heading ranges by level', () => {
    const s = state(DOC);
    const first = (rs: { from: number }[]): number[] => rs.map((r) => s.doc.lineAt(r.from).number);
    expect(first(headingFoldRanges(s, 1))).toEqual([1, 6, 17, 23]);
    expect(first(headingFoldRanges(s, 2))).toEqual([6, 17, 23]);
    expect(first(headingFoldRanges(s, 3))).toEqual([17]);
    expect(headingFoldRanges(s, 4)).toEqual([]);
  });
});

describe('fold commands', () => {
  const folded = (v: EditorView): number[] => {
    const out: number[] = [];
    foldedRanges(v.state).between(0, v.state.doc.length, (from) => {
      out.push(v.state.doc.lineAt(from).number);
    });
    return out.sort((a, b) => a - b);
  };

  it('fold to level 2, fold all, unfold all', () => {
    const view = new EditorView({ state: state(DOC) });
    expect(foldToLevel(2)(view)).toBe(true);
    // Nested sections fold too: unfolding `## Two` shows `### Three` folded.
    expect(folded(view)).toEqual([6, 17, 23]);
    // Already folded: nothing to do.
    expect(foldToLevel(2)(view)).toBe(false);
    expect(unfoldEverything(view)).toBe(true);
    expect(folded(view)).toEqual([]);
    expect(foldEverything(view)).toBe(true);
    expect(folded(view)).toEqual([1, 6, 8, 13, 17, 19, 23]);
    expect(unfoldEverything(view)).toBe(true);
    expect(unfoldEverything(view)).toBe(false);
    view.destroy();
  });
});
