import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { highlightTree, tagHighlighter, tags as t } from '@lezer/highlight';
import { describe, expect, it } from 'vitest';
import { markdownSupport } from './editor';

const classes = tagHighlighter([
  { tag: t.list, class: 'list' },
  { tag: t.quote, class: 'quote' },
  { tag: t.strong, class: 'strong' },
  { tag: t.emphasis, class: 'em' },
  { tag: t.monospace, class: 'code' },
  { tag: [t.link, t.url], class: 'link' },
  { tag: t.processingInstruction, class: 'mark' },
  { tag: t.atom, class: 'atom' },
]);

/** The highlight classes of each character of `doc`. */
function classesOf(doc: string): string[] {
  const state = EditorState.create({ doc, extensions: [markdownSupport()] });
  const tree = ensureSyntaxTree(state, doc.length, 5000);
  if (!tree) throw new Error('no tree');
  const out: string[] = Array.from(doc, () => '');
  highlightTree(tree, classes, (from, to, cls) => {
    for (let i = from; i < to; i++) out[i] = cls;
  });
  return out;
}

const INLINE = 'some **bold** and _it_ with `code` and [a](b)';

/** Classes of the inline text after `prefix`, in a document of the item alone. */
function inline(prefix: string): string[] {
  return classesOf(`${prefix}${INLINE}\n`).slice(prefix.length, prefix.length + INLINE.length);
}

describe('editor highlight (§5.4)', () => {
  const paragraph = inline('');

  it('a list item reads like a paragraph (bullet, numbered, task, nested)', () => {
    expect(paragraph.some((c) => c.includes('strong'))).toBe(true);
    for (const prefix of ['- ', '* ', '1. ', '- [ ] ', '- [x] ', '- a\n  - ', '1. a\n   - '])
      expect(inline(prefix), JSON.stringify(prefix)).toEqual(paragraph);
  });

  it('the markers keep the list color', () => {
    expect(classesOf('- a\n')[0]).toBe('list');
    expect(classesOf('12. a\n').slice(0, 3)).toEqual(['list', 'list', 'list']);
    expect(classesOf('- [ ] a\n').slice(2, 5)).toEqual(['list', 'list', 'list']);
  });

  it('inline spans inside a quote keep their class (on top of the quote)', () => {
    const q = inline('> ');
    q.forEach((c, i) => expect(c, `${i}`).toBe(['quote', paragraph[i]].filter(Boolean).join(' ')));
  });
});
