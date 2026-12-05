import { insertBracket } from '@codemirror/autocomplete';
import { copyLineDown, moveLineDown, redo, toggleComment, undo } from '@codemirror/commands';
import {
  EditorSelection,
  EditorState,
  Transaction,
  type StateCommand,
  type TransactionSpec,
} from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { codeFolding, foldEffect, foldedRanges, unfoldEffect } from '@codemirror/language';
import { describe, expect, it } from 'vitest';
import {
  addNextOccurrence,
  blockDown,
  blockUp,
  EDIT_COMMANDS,
  expandSelection,
  insertLineAbove,
  joinLines,
  selectAllOccurrences,
  selectBlockDown,
  selectBlockUp,
  selectLine,
  shrinkSelection,
  skipOccurrence,
  splitIntoLines,
  tab,
  wrapSelections,
} from './edit-commands';
import { onSaveChanges } from './on-save';
import { textChanges } from './text-diff';
import { show, st } from './test-state';

/** Runs a command; returns the new state (the same one if it did nothing). */
function run(cmd: StateCommand, state: EditorState): EditorState {
  let next = state;
  cmd({ state, dispatch: (tr: Transaction) => (next = tr.state) });
  return next;
}

describe('Mod+D: add next occurrence (§5.1)', () => {
  it('an empty cursor selects its word, then whole-word case-sensitive matches', () => {
    let s = st('fo¦o food foo Foo foo');
    s = run(addNextOccurrence, s);
    expect(show(s)).toBe('«foo» food foo Foo foo');
    s = run(addNextOccurrence, s);
    expect(show(s)).toBe('«foo» food «foo» Foo foo');
    s = run(addNextOccurrence, s);
    expect(show(s)).toBe('«foo» food «foo» Foo «foo»');
    // The added range is the main one (the last added).
    expect(s.selection.main.from).toBe(17);
    expect(run(addNextOccurrence, s)).toBe(s); // all found
  });

  it('from a selection: plain substring, wrapping around', () => {
    let s = st('foo f«oo» food');
    s = run(addNextOccurrence, s);
    expect(show(s)).toBe('foo f«oo» f«oo»d');
    s = run(addNextOccurrence, s);
    expect(show(s)).toBe('f«oo» f«oo» f«oo»d');
  });

  it('a selection change resets the whole-word mode', () => {
    let s = run(addNextOccurrence, st('fo¦o food'));
    // Re-select the same word by hand: substring mode now.
    s = s.update({ selection: EditorSelection.range(0, 3) }).state;
    s = run(addNextOccurrence, s);
    expect(show(s)).toBe('«foo» «foo»d');
  });

  it('skip occurrence moves the last added selection to the next one', () => {
    let s = st('¦ab ab ab ab');
    s = run(addNextOccurrence, s);
    s = run(addNextOccurrence, s);
    expect(show(s)).toBe('«ab» «ab» ab ab');
    s = run(skipOccurrence, s);
    expect(show(s)).toBe('«ab» ab «ab» ab');
    expect(s.selection.main.from).toBe(6);
    s = run(skipOccurrence, s);
    expect(show(s)).toBe('«ab» ab ab «ab»');
  });

  it('select all occurrences: of the word (whole) or of the selection (substring)', () => {
    expect(show(run(selectAllOccurrences, st('a¦b abc ab')))).toBe('«ab» abc «ab»');
    expect(show(run(selectAllOccurrences, st('«ab» abc ab')))).toBe('«ab» «ab»c «ab»');
    const s = run(selectAllOccurrences, st('ab abc «ab»'));
    expect(s.selection.main.from).toBe(7);
  });
});

describe('cursors (§5.1)', () => {
  it('split into lines: a cursor at each line end, the last at the selection end', () => {
    expect(show(run(splitIntoLines, st('«one\ntwo\nth»ree')))).toBe('one¦\ntwo¦\nth¦ree');
    // Whole lines selected (ending at the next line's start).
    expect(show(run(splitIntoLines, st('«a\nb\n»c')))).toBe('a¦\nb¦\nc');
    const one = st('a¦b');
    expect(run(splitIntoLines, one)).toBe(one);
  });

  it('expand: word → inline span → line → block → section, shrink pops back', () => {
    const doc = [
      '# Top',
      '',
      '## Sub',
      '',
      '- item with [a lin¦k](http://x.y) here',
      '  continued',
      '',
      'para',
      '',
      '## Other',
    ].join('\n');
    const levels: string[] = [];
    let s = st(doc);
    for (let i = 0; i < 8; i++) {
      const next = run(expandSelection, s);
      if (next === s) break;
      s = next;
      levels.push(s.sliceDoc(s.selection.main.from, s.selection.main.to));
    }
    expect(levels[0]).toBe('link');
    expect(levels).toContain('[a link](http://x.y)');
    expect(levels).toContain('- item with [a link](http://x.y) here');
    expect(levels).toContain('- item with [a link](http://x.y) here\n  continued');
    expect(levels).toContain(
      '## Sub\n\n- item with [a link](http://x.y) here\n  continued\n\npara',
    );
    expect(levels.at(-1)).toBe(doc.replace('¦', ''));
    // Sizes grow strictly.
    for (let i = 1; i < levels.length; i++)
      expect((levels[i] ?? '').length).toBeGreaterThan((levels[i - 1] ?? '').length);
    // Shrink walks back to the cursor, then does nothing.
    for (let i = levels.length - 2; i >= 0; i--) {
      s = run(shrinkSelection, s);
      expect(s.sliceDoc(s.selection.main.from, s.selection.main.to)).toBe(levels[i]);
    }
    s = run(shrinkSelection, s);
    expect(show(s)).toBe(doc);
    expect(run(shrinkSelection, s)).toBe(s);
  });

  it('shrink stack is reset by another selection change', () => {
    let s = run(expandSelection, st('one tw¦o'));
    s = s.update({ selection: EditorSelection.cursor(1) }).state;
    expect(run(shrinkSelection, s)).toBe(s);
  });
});

describe('line operations with several cursors (§5.2)', () => {
  // `deleteLine` needs a view (it measures the cursor's column): checked in the app.
  it('move, duplicate', () => {
    expect(show(run(moveLineDown, st('a¦\nb\nc¦\nd')))).toBe('b\na¦\nd\nc¦');
    expect(show(run(copyLineDown, st('a¦\nb\nc¦')))).toBe('a\na¦\nb\nc\nc¦');
  });

  it('insert line above keeps the indentation', () => {
    expect(show(run(insertLineAbove, st('  a¦b\nc¦')))).toBe('  ¦\n  ab\n¦\nc');
  });

  it('join lines: one space, no space next to an empty line, multi-line selections', () => {
    expect(show(run(joinLines, st('a¦  \n   b\nc')))).toBe('a¦ b\nc');
    expect(show(run(joinLines, st('a¦\n\nb')))).toBe('a¦\nb');
    expect(show(run(joinLines, st('«a\nb\nc»\nd')))).toBe('«a b c»\nd');
    expect(show(run(joinLines, st('a¦\nb\nc¦\nd')))).toBe('a¦ b\nc¦ d');
    const last = st('last¦');
    expect(run(joinLines, last)).toBe(last);
  });

  it('Tab: indentation at empty cursors, indent lines with a selection', () => {
    expect(show(run(tab, st('a¦b\n¦c')))).toBe('a ¦b\n  ¦c');
    expect(show(run(tab, st('«a\nb»')))).toBe('  «a\n  b»');
  });

  it('toggle comment wraps the lines in <!-- -->', () => {
    const on = run(toggleComment, st('a¦\nb'));
    expect(on.doc.toString()).toBe('<!-- a -->\nb');
    expect(run(toggleComment, on).doc.toString()).toBe('a\nb');
  });
});

describe('auto-pairs and wrap (§5.2)', () => {
  const pairs = EditorState.languageData.of(() => [
    { closeBrackets: { brackets: ['(', '[', '{', '"', '`'] } },
  ]);
  const withPairs = (s: EditorState): EditorState =>
    EditorState.create({
      doc: s.doc,
      selection: s.selection,
      extensions: [EditorState.allowMultipleSelections.of(true), pairs],
    });

  it('a pair character over selections wraps each one', () => {
    for (const ch of ['(', '[', '{', '"', '`']) {
      const s = withPairs(st('«a» b «c»'));
      const tr = insertBracket(s, ch);
      expect(tr, ch).not.toBeNull();
      const close = { '(': ')', '[': ']', '{': '}' }[ch] ?? ch;
      expect(show((tr as Transaction).state)).toBe(`${ch}«a»${close} b ${ch}«c»${close}`);
    }
  });

  it("brackets and quotes auto-close at an empty cursor, `'` does not", () => {
    const s = withPairs(st('¦'));
    expect((insertBracket(s, '(') as Transaction).state.doc.toString()).toBe('()');
    expect((insertBracket(s, '"') as Transaction).state.doc.toString()).toBe('""');
    expect(insertBracket(s, "'")).toBeNull();
  });

  it('*, _, ~ wrap selections without auto-closing on a cursor', () => {
    for (const ch of ['*', '_', '~']) {
      const s = st('«a» ¦ «b»');
      const spec = wrapSelections(s, ch) as TransactionSpec;
      expect(show(s.update(spec).state)).toBe(`${ch}«a»${ch} ${ch}¦ ${ch}«b»${ch}`);
      expect(wrapSelections(st('a¦'), ch)).toBeNull();
    }
  });
});

describe('undo (§5.2)', () => {
  it('goes back past an on-save edit (one step) and restores the selection', () => {
    let s = st('ab¦');
    s = s.update({
      changes: { from: 2, insert: 'c ' },
      selection: { anchor: 4 },
      userEvent: 'input.type',
    }).state;
    const fix = onSaveChanges(s.doc, { ensureFinalNewline: true, trimTrailingWhitespace: true });
    s = s.update({ changes: fix, userEvent: 'input.save' }).state;
    expect(s.doc.toString()).toBe('abc\n');
    s = run(undo, s);
    expect(s.doc.toString()).toBe('abc ');
    s = run(undo, s);
    expect(show(s)).toBe('ab¦');
    expect(run(redo, s).doc.toString()).toBe('abc ');
  });

  it('goes back past a reload from disk (text diff)', () => {
    let s = st('one\ntwo¦\nthree');
    s = s.update({ changes: { from: 7, insert: '!' }, userEvent: 'input.type' }).state;
    const changes = textChanges(s.doc.toString(), 'one\ntwo!\nthree\nfour');
    s = s.update({
      changes,
      annotations: [Transaction.addToHistory.of(true), Transaction.userEvent.of('reload')],
    }).state;
    expect(s.doc.toString()).toBe('one\ntwo!\nthree\nfour');
    s = run(undo, s);
    expect(s.doc.toString()).toBe('one\ntwo!\nthree');
    s = run(undo, s);
    expect(show(s)).toBe('one\ntwo¦\nthree');
  });
});

describe('command table', () => {
  it('ids are unique and titled', () => {
    const ids = EDIT_COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of EDIT_COMMANDS) expect(c.title).toBeTruthy();
  });
});

describe('Mod+L: select line, again extends (§5.1)', () => {
  it('a cursor selects its line, then each press adds the next one', () => {
    let s = st('a¦a\nbb\ncc\ndd');
    s = run(selectLine, s);
    expect(show(s)).toBe('«aa\n»bb\ncc\ndd');
    s = run(selectLine, s);
    expect(show(s)).toBe('«aa\nbb\n»cc\ndd');
    s = run(selectLine, s);
    expect(show(s)).toBe('«aa\nbb\ncc\n»dd');
    s = run(selectLine, s);
    expect(show(s)).toBe('«aa\nbb\ncc\ndd»');
    expect(show(run(selectLine, s))).toBe('«aa\nbb\ncc\ndd»');
  });

  it('a partial selection selects its lines first', () => {
    expect(show(run(selectLine, st('a«a\nb»b\ncc')))).toBe('«aa\nbb\n»cc');
    // Ending at a line start but not starting at one: that line isn't taken.
    expect(show(run(selectLine, st('a«a\n»bb\ncc')))).toBe('«aa\n»bb\ncc');
  });

  it('every cursor grows', () => {
    let s = st('¦a\nb\nc\n¦d\ne\nf');
    s = run(selectLine, s);
    expect(show(s)).toBe('«a\n»b\nc\n«d\n»e\nf');
    s = run(selectLine, s);
    expect(show(s)).toBe('«a\nb\n»c\n«d\ne\n»f');
    expect(s.selection.ranges).toHaveLength(2);
  });
});

describe('Mod+↑/↓: blocks (§5.1)', () => {
  const doc = 'p1\np1¦b\n\np2\n  \n\t\n\np3\nend';
  it('down: the next blank line, a run of blank lines is one stop, then the end', () => {
    let s = st(doc);
    s = run(blockDown, s);
    expect(show(s)).toBe('p1\np1b\n¦\np2\n  \n\t\n\np3\nend');
    s = run(blockDown, s);
    expect(show(s)).toBe('p1\np1b\n\np2\n¦  \n\t\n\np3\nend');
    s = run(blockDown, s);
    expect(show(s)).toBe('p1\np1b\n\np2\n  \n\t\n\np3\nend¦');
    expect(show(run(blockDown, s))).toBe('p1\np1b\n\np2\n  \n\t\n\np3\nend¦');
  });

  it('up: the previous blank line (nearest of a run), then the start', () => {
    let s = st('p1\n\np2\n  \n\t\np3\np¦3');
    s = run(blockUp, s);
    expect(show(s)).toBe('p1\n\np2\n  \n¦\t\np3\np3');
    s = run(blockUp, s);
    expect(show(s)).toBe('p1\n¦\np2\n  \n\t\np3\np3');
    s = run(blockUp, s);
    expect(show(s)).toBe('¦p1\n\np2\n  \n\t\np3\np3');
  });

  it('with Shift: extends from the anchor', () => {
    expect(show(run(selectBlockUp, st('a\n\nb\nb¦b')))).toBe('a\n»\nb\nb«b');
    expect(show(run(selectBlockDown, st('a«a»\nb\n\nc')))).toBe('a«a\nb\n»\nc');
  });

  it('each cursor moves on its own', () => {
    expect(show(run(blockDown, st('¦a\n\nb¦\nb\n\nc')))).toBe('a\n¦\nb\nb\n¦\nc');
  });

  it('a folded range is one block', () => {
    const text = '# A\nx\n\ny\n# B\nz';
    let s = EditorState.create({
      doc: text,
      selection: EditorSelection.cursor(0),
      extensions: [codeFolding(), markdown({ base: markdownLanguage })],
    });
    // Fold the section of `# A` (end of its line to the end of `y`).
    s = s.update({ effects: foldEffect.of({ from: 3, to: text.indexOf('y') + 1 }) }).state;
    s = run(blockDown, s);
    expect(s.selection.main.head).toBe(text.length);
    const unfold: ReturnType<typeof unfoldEffect.of>[] = [];
    foldedRanges(s).between(0, s.doc.length, (from, to) => {
      unfold.push(unfoldEffect.of({ from, to }));
    });
    s = s.update({ effects: unfold }).state;
    s = run(blockDown, s.update({ selection: EditorSelection.cursor(0) }).state);
    expect(s.selection.main.head).toBe(text.indexOf('\n\n') + 1);
  });
});
