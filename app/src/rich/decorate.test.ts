import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import type { Decoration } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { markdownSupport } from '../editor';
import { richDecorations, touches, LIST_EM } from './decorate';

/** `|` (or `cursor`) marks cursors (removed from the text); none = a cursor at the end. */
function stateOf(src: string, cursor = '|'): EditorState {
  const cursors: number[] = [];
  let doc = '';
  for (const ch of src) {
    if (ch === cursor) cursors.push(doc.length);
    else doc += ch;
  }
  const ranges = (cursors.length ? cursors : [doc.length]).map((c) => EditorSelection.cursor(c));
  const state = EditorState.create({
    doc,
    selection: EditorSelection.create(ranges),
    extensions: [markdownSupport(), EditorState.allowMultipleSelections.of(true)],
  });
  ensureSyntaxTree(state, doc.length, 5000);
  return state;
}

interface Summary {
  /** Hidden text (replaced without a widget). */
  hidden: string[];
  /** Widget replacements: `class:text` of the widget, over the replaced text. */
  widgets: string[];
  /** Marked text by class. */
  marks: Record<string, string[]>;
  /** Line classes by line number. */
  lines: Record<number, string>;
  styles: Record<number, string>;
}

function summarize(src: string, cursor = '|'): Summary {
  const state = stateOf(src, cursor);
  const decos = richDecorations(state, [{ from: 0, to: state.doc.length }], {
    emoji: (n) => ({ tada: '🎉', '+1': '👍', '-1': '👎', 't-rex': '🦖' })[n],
  }).sort((a, b) => a.from - b.from || a.to - b.to);
  const s: Summary = { hidden: [], widgets: [], marks: {}, lines: {}, styles: {} };
  for (const r of decos) {
    const d = r.value as Decoration & {
      spec: { class?: string; widget?: { toDOM(): HTMLElement }; attributes?: { style?: string } };
    };
    const text = state.sliceDoc(r.from, r.to);
    const spec = d.spec;
    if (r.from === r.to && !spec.widget && 'class' in spec) {
      const n = state.doc.lineAt(r.from).number;
      s.lines[n] = spec.class ?? '';
      if (spec.attributes?.style) s.styles[n] = spec.attributes.style;
    } else if (spec.widget) {
      s.widgets.push(`${spec.widget.constructor.name}:${text}`);
    } else if (spec.class) {
      (s.marks[spec.class] ??= []).push(text);
    } else {
      s.hidden.push(text);
    }
  }
  return s;
}

describe('touches', () => {
  it('counts a cursor at either edge', () => {
    const sel = [EditorSelection.cursor(5)];
    expect(touches(sel, 5, 9)).toBe(true);
    expect(touches(sel, 1, 5)).toBe(true);
    expect(touches(sel, 6, 9)).toBe(false);
  });
});

describe('inline reveal (RICH_SPEC §4)', () => {
  it('hides the markers of spans the cursor is away from', () => {
    const s = summarize('|x **bold** _it_ ~~del~~ `code`');
    expect(s.hidden).toEqual(['**', '**', '_', '_', '~~', '~~', '`', '`']);
    expect(s.marks['cm-rich-code-span']).toEqual(['`code`']);
  });

  it('reveals the span at the cursor, and every enclosing span', () => {
    const s = summarize('**bold _i|t_** _far_');
    expect(s.marks['cm-rich-mark']).toEqual(['**', '_', '_', '**']);
    expect(s.hidden).toEqual(['_', '_']);
    expect(summarize('**a** _b_ |').hidden).toEqual(['**', '**', '_', '_']);
  });

  it('reveals at a cursor right at a span edge', () => {
    expect(summarize('a |**b** c').marks['cm-rich-mark']).toEqual(['**', '**']);
    expect(summarize('a **b**| c').marks['cm-rich-mark']).toEqual(['**', '**']);
    expect(summarize('a| **b** c').hidden).toEqual(['**', '**']);
  });

  it('reveals at each cursor of a multi-cursor', () => {
    const s = summarize('**a|** **b** **c|**');
    expect(s.marks['cm-rich-mark']).toEqual(['**', '**', '**', '**']);
    expect(s.hidden).toEqual(['**', '**']);
  });

  it('reveals the spans a selection covers', () => {
    const state = stateOf('x **a** y **b**');
    const sel = state.update({ selection: EditorSelection.range(0, 7) }).state;
    const hidden = richDecorations(sel, [{ from: 0, to: sel.doc.length }])
      .filter((r) => !(r.value.spec as { class?: string }).class && r.from < r.to)
      .map((r) => sel.sliceDoc(r.from, r.to));
    expect(hidden).toEqual(['**', '**']);
  });

  it('draws links as their text, the URL in a tooltip', () => {
    const s = summarize('[text](http://x "t") and [ref][r]\n\n[r]: http://r\n|');
    expect(s.hidden).toEqual(['[', '](http://x "t")', '[', '][r]']);
    expect(s.marks['cm-rich-link']).toEqual(['text', 'ref']);
    const state = stateOf('|[text](http://x)');
    const link = richDecorations(state, [{ from: 0, to: state.doc.length }]).find(
      (r) => (r.value.spec as { class?: string }).class === 'cm-rich-link',
    );
    expect((link?.value.spec as { attributes: { title: string } }).attributes.title).toBe(
      'http://x',
    );
  });

  it('shows the whole link source at the cursor, the target dimmed', () => {
    const s = summarize('[te|xt](http://x)');
    expect(s.hidden).toEqual([]);
    expect(s.marks['cm-rich-mark']).toEqual(['[', '](http://x)']);
  });

  it('leaves `[text]` without a definition as text', () => {
    const s = summarize('|see [plain] here');
    expect(s.hidden).toEqual([]);
    expect(s.marks['cm-rich-link']).toBeUndefined();
  });

  it('autolinks, bare URLs, escapes, emoji, footnotes, hard breaks', () => {
    const s = summarize('<https://a.b> https://c.d \\* :tada: :nope: x[^n]  \nnext\\\nend\n\n|');
    expect(s.marks['cm-rich-link']).toEqual(['https://a.b', 'https://c.d']);
    expect(s.hidden).toEqual(['<', '>', '\\']);
    expect(s.widgets).toEqual([
      'TextWidget::tada:',
      'TextWidget:[^n]',
      'TextWidget:  ',
      'TextWidget:\\',
    ]);
  });

  it('emoji names with a sign: `:+1:` `:-1:` `:t-rex:`; `:-:` and `12:30` stay text', () => {
    const s = summarize(':+1: :-1: :t-rex: | :-: | 12:30 a:b+c\n\n|');
    expect(s.widgets).toEqual(['TextWidget::+1:', 'TextWidget::-1:', 'TextWidget::t-rex:']);
  });

  it('a footnote definition is small text, not a reference', () => {
    const s = summarize('x[^a]\n\n[^a]: Some note text.\n\n|');
    expect(s.widgets).toEqual(['TextWidget:[^a]']);
    expect(s.lines[3]).toBe('cm-rich-def');
  });

  it('dims inline HTML, never renders it', () => {
    expect(summarize('press <kbd>K</kbd> |').marks['cm-rich-mark']).toEqual(['<kbd>', '</kbd>']);
  });
});

describe('line prefixes (RICH_SPEC §5)', () => {
  it('headings: size class, `##` hidden, in the margin with a cursor on the line', () => {
    const away = summarize('## Title ##\n\n|x');
    expect(away.lines[1]).toBe('cm-rich-h cm-rich-h2');
    expect(away.hidden).toEqual(['## ', ' ##']);
    const on = summarize('## Ti|tle');
    expect(on.marks['cm-rich-mark cm-rich-margin']).toEqual(['## ']);
    expect(on.hidden).toEqual([]);
  });

  it("reveals a heading's `#` at the start of the document", () => {
    expect(summarize('|# Title').marks['cm-rich-mark cm-rich-margin']).toEqual(['# ']);
  });

  it('setext headings keep their underline, small', () => {
    const s = summarize('Title\n===\n\n|x');
    expect(s.lines[1]).toBe('cm-rich-h cm-rich-h1');
    expect(s.lines[2]).toBe('cm-rich-setext');
  });

  it('text then a lone `-` under the cursor: a list item in progress, no heading (G2)', () => {
    for (const src of ['Hello\n-|', 'Hello\n- |', 'Hello\n|-', '> Hello\n> - |']) {
      const s = summarize(src);
      expect(s.lines[1]).toMatch(/cm-rich-plain/);
      expect(s.lines[1]).not.toMatch(/cm-rich-h/);
      expect(s.lines[2]).toMatch(/cm-rich-item/);
      expect(s.lines[2]).not.toMatch(/cm-rich-setext/);
      expect(s.marks['cm-rich-mark cm-rich-prefix']?.[0]?.trim()).toBe('-');
    }
    expect(summarize('Hello\n- |').styles[2]).toBe(
      `padding-left: ${LIST_EM}em; text-indent: -${LIST_EM}em`,
    );
    // Cursor elsewhere, or a longer underline: still a setext heading.
    const away = summarize('Hello\n-\n\n|x');
    expect(away.lines[1]).toBe('cm-rich-h cm-rich-h2');
    expect(away.lines[2]).toBe('cm-rich-setext');
    expect(summarize('Hello\n--|').lines[1]).toBe('cm-rich-h cm-rich-h2');
    expect(summarize('Hello\n=|').lines[1]).toBe('cm-rich-h cm-rich-h1');
  });

  it('bullets per level, hanging indents, source at the cursor', () => {
    const s = summarize('- a\n  - b\n\n|x');
    expect(s.widgets).toEqual(['BulletWidget:- ', 'BulletWidget:  - ']);
    expect(s.lines[1]).toBe('cm-rich-item');
    expect(s.styles[1]).toBe(`padding-left: ${LIST_EM}em; text-indent: -${LIST_EM}em`);
    expect(s.styles[2]).toBe(`padding-left: ${2 * LIST_EM}em; text-indent: -${LIST_EM}em`);
    const on = summarize('- |a');
    expect(on.marks['cm-rich-mark cm-rich-prefix']).toEqual(['- ']);
    expect(on.widgets).toEqual([]);
    // Elsewhere on the line: the bullet stays.
    expect(summarize('- ab|c').widgets).toEqual(['BulletWidget:- ']);
  });

  it('ordered lists keep their number', () => {
    const s = summarize('1. one\n   2. two\n\n|x');
    expect(s.marks['cm-rich-number']).toEqual(['1.', '2.']);
    expect(s.hidden).toEqual(['   ']);
  });

  it('tasks: a checkbox for the marker and box', () => {
    const s = summarize('- [ ] todo\n- [x] done\n\n|x');
    expect(s.widgets).toEqual(['TaskWidget:- [ ] ', 'TaskWidget:- [x] ']);
    const box = (summarize('- [x] done\n\n|x') && stateOf('- [x] done\n\n|x')) as EditorState;
    const w = richDecorations(box, [{ from: 0, to: box.doc.length }]).find(
      (r) => (r.value.spec as { widget?: unknown }).widget,
    );
    expect((w?.value.spec as { widget: { checked: boolean } }).widget.checked).toBe(true);
  });

  it('quotes: a bar per level, `>` hidden or in the margin', () => {
    const s = summarize('> a\n> > b\nlazy\n\n|x');
    expect(s.lines[1]).toBe('cm-rich-quote');
    expect(s.styles[1]).toBe('--rich-quotes: 1.25em; padding-left: 1.25em');
    expect(s.styles[2]).toBe('--rich-quotes: 2.5em; padding-left: 2.5em');
    expect(s.lines[3]).toBe('cm-rich-quote');
    expect(s.hidden).toEqual(['> ', '> > ']);
    expect(summarize('> |a').marks['cm-rich-mark cm-rich-margin']).toEqual(['> ']);
  });

  it('alerts: a title for the `[!NOTE]` line', () => {
    const s = summarize('> [!NOTE]\n> text\n\n|x');
    expect(s.widgets).toEqual(['AlertTitleWidget:> [!NOTE]']);
    expect(s.lines[2]).toBe('cm-rich-alert cm-rich-alert-note cm-rich-quote');
    expect(s.hidden).toEqual(['> ']);
    expect(summarize('> [!NOTE]|\n> text').widgets).toEqual([]);
  });

  it('a list inside a quote: both prefixes', () => {
    const s = summarize('> - a\n\n|x');
    expect(s.hidden).toEqual(['> ']);
    expect(s.widgets).toEqual(['BulletWidget:- ']);
    expect(s.styles[1]).toBe(
      `--rich-quotes: 1.25em; padding-left: ${1.25 + LIST_EM}em; text-indent: -${LIST_EM}em`,
    );
  });

  it('rules: a line, the source at the cursor', () => {
    expect(summarize('---\n\n|x').widgets).toEqual(['TextWidget:---']);
    expect(summarize('--|-').widgets).toEqual([]);
  });

  it('fenced code: a box, fences small with the language label', () => {
    const s = summarize('```js\nlet a = `x`;\n```\n\n|x');
    expect(s.lines[1]).toBe('cm-rich-code cm-rich-fence cm-rich-code-first');
    expect(s.lines[2]).toBe('cm-rich-code');
    expect(s.lines[3]).toBe('cm-rich-code cm-rich-fence cm-rich-code-last');
    expect(s.hidden).toEqual(['```', '```']);
    expect(s.marks['cm-rich-lang']).toEqual(['js']);
    // No inline work inside code (the backticks stay).
    expect(s.marks['cm-rich-code-span']).toBeUndefined();
    const on = summarize('```js|\nx\n```');
    expect(on.lines[1]).toBe('cm-rich-code cm-rich-fence-src cm-rich-code-first');
    expect(on.hidden).toEqual(['```']);
  });

  it('complex blocks stay styled source (34)', () => {
    const s = summarize('| a | b |\n|---|---|\n| **1** | 2 |\n\n<div>\nx\n</div>\n\n‸x', '‸');
    expect(s.lines[1]).toBe('cm-rich-src');
    expect(s.lines[5]).toBe('cm-rich-src cm-rich-html');
    expect(s.hidden).toEqual([]);
  });

  it('blank lines are short, except in code', () => {
    const s = summarize('a\n\nb\n\n```\n\n```\n|');
    expect(s.lines[2]).toBe('cm-rich-blank');
    expect(s.lines[6]).toBe('cm-rich-code');
  });

  it('a blank line with a cursor keeps its full height', () => {
    const s = summarize('a\n\n|\n\nb');
    expect(s.lines[2]).toBe('cm-rich-blank');
    expect(s.lines[3]).toBeUndefined();
    expect(s.lines[4]).toBe('cm-rich-blank');
  });

  it('only decorates the given ranges', () => {
    const state = stateOf('**a**\n\n**b**\n|');
    const decos = richDecorations(state, [{ from: 7, to: 12 }]);
    expect(decos.every((r) => r.from >= 7)).toBe(true);
    expect(decos.length).toBe(2);
  });
});
