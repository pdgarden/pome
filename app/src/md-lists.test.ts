import { EditorState, type StateCommand, type Transaction } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import { describe, expect, it } from 'vitest';
import {
  continueList,
  deleteListMarkup,
  nestListItem,
  renumberAfterLineEdits,
  renumbering,
  unnestListItem,
  withRenumbering,
} from './md-lists';
import { show, st, stopClock } from './test-state';

stopClock();

function run(cmd: StateCommand, state: EditorState): EditorState {
  let next = state;
  cmd({ state, dispatch: (tr: Transaction) => (next = tr.state) });
  return next;
}

const enter = (s: string): string => show(run(continueList, st(s)));

describe('Enter continues the list (§5.3)', () => {
  it('bullets keep their marker', () => {
    expect(enter('- a¦')).toBe('- a\n- ¦');
    expect(enter('* a¦')).toBe('* a\n* ¦');
    expect(enter('+ a¦')).toBe('+ a\n+ ¦');
  });

  it('numbers + 1 with the same delimiter', () => {
    expect(enter('1. a¦')).toBe('1. a\n2. ¦');
    expect(enter('3) a¦')).toBe('3) a\n4) ¦');
  });

  it('task items continue unchecked', () => {
    expect(enter('- [x] a¦')).toBe('- [x] a\n- [ ] ¦');
  });

  it('nested and quoted lists', () => {
    expect(enter('- a\n  - b¦')).toBe('- a\n  - b\n  - ¦');
    expect(enter('> - a¦')).toBe('> - a\n> - ¦');
    expect(enter('> 1. a¦')).toBe('> 1. a\n> 2. ¦');
  });

  it('an empty item ends the list; a nested one moves up a level', () => {
    expect(enter('- a\n- ¦')).toBe('- a\n¦');
    expect(enter('- a\n- b\n- ¦')).toBe('- a\n- b\n¦');
    expect(enter('1. a\n2. ¦')).toBe('1. a\n¦');
    expect(enter('- a\n  - ¦')).toBe('- a\n- ¦');
    expect(enter('> - a\n> - ¦')).toBe('> - a\n> ¦');
  });

  it('renumbers the items after the new one', () => {
    expect(enter('1. a¦\n2. b\n3. c')).toBe('1. a\n2. ¦\n3. b\n4. c');
    expect(enter('5. a¦\n6. b')).toBe('5. a\n6. ¦\n7. b');
  });

  it('`1.` everywhere lists stay as they are', () => {
    expect(enter('1. a¦\n1. b\n1. c')).toBe('1. a\n1. ¦\n1. b\n1. c');
  });

  it('works at every cursor', () => {
    expect(enter('- a¦\n\ntext\n\n1. b¦')).toBe('- a\n- ¦\n\ntext\n\n1. b\n2. ¦');
  });

  it('plain text: not handled', () => {
    expect(run(continueList, st('text¦')).doc.toString()).toBe('text');
  });
});

describe('Backspace after a bare marker', () => {
  it('removes the marker, then its indentation', () => {
    expect(show(run(deleteListMarkup, st('- a\n- ¦')))).toBe('- a\n  ¦');
    expect(show(run(deleteListMarkup, st('text¦')))).toBe('text¦');
  });
});

describe('renumbering (§5.3)', () => {
  /** Deletes line `n` (1-based), as `Mod+Shift+K` does. */
  const del = (n: number) => (s: EditorState) => {
    const line = s.doc.line(n);
    return withRenumbering(s.update({ changes: { from: line.from, to: line.to + 1 } })).state;
  };
  /** Swaps lines `n` and `n + 1`, as `Alt+↓` does. */
  const swap = (n: number) => (s: EditorState) => {
    const a = s.doc.line(n);
    const b = s.doc.line(n + 1);
    return withRenumbering(
      s.update({ changes: { from: a.from, to: b.to, insert: `${b.text}\n${a.text}` } }),
    ).state;
  };
  const rn = (f: (s: EditorState) => EditorState, s: string): string => f(st(s)).doc.toString();
  const plain = (s: string): string => s.replaceAll('¦', '');

  it('after deleting an item', () => {
    expect(rn(del(2), '1. a\n2. b\n3. c\n4. d')).toBe('1. a\n2. c\n3. d');
  });

  it('after moving an item (Alt+↑/↓), the start number kept', () => {
    expect(rn(swap(1), '1. a\n2. b\n3. c')).toBe('1. b\n2. a\n3. c');
    expect(rn(swap(2), '4. a\n5. b\n6. c')).toBe('4. a\n5. c\n6. b');
  });

  it('nested lists are numbered independently', () => {
    expect(rn(del(2), '1. a\n   1. x\n   2. y\n   3. z\n2. b')).toBe(
      plain('1. a\n   1. y\n   2. z\n2. b'),
    );
  });

  it('`1.` everywhere lists untouched', () => {
    expect(rn(del(2), '1. a\n1. b\n1. c\n1. d')).toBe('1. a\n1. c\n1. d');
    // A list without an earlier version keeps its first number.
    expect(rn(del(1), 'x\n\n3. a\n5. b')).toBe('\n3. a\n4. b');
  });
});

describe('renumbering after user deletions (§5.3)', () => {
  /** Deletes `[from, to)` of `doc` as a user edit with `userEvent`. */
  const cut = (doc: string, from: number, to: number, userEvent = 'delete.backward'): string => {
    const s = EditorState.create({ doc, extensions: [markdown(), renumberAfterLineEdits] });
    return s.update({ changes: { from, to }, userEvent }).state.doc.toString();
  };
  const list = '1. a\n2. b\n3. c\n4. d\n5. e';
  const line3 = list.indexOf('3.');
  const line4 = list.indexOf('4.');

  it('a selected line deleted (Backspace, Delete, cut)', () => {
    for (const ev of ['delete.backward', 'delete.forward', 'delete.cut', 'delete.selection'])
      expect(cut(list, line3, line4, ev), ev).toBe('1. a\n2. b\n3. d\n4. e');
  });

  it('the last item deleted with its preceding line break', () => {
    const doc = '1. a\n2. b\n3. c';
    expect(cut(doc, doc.indexOf('\n3.'), doc.length)).toBe('1. a\n2. b');
  });

  it('a deletion within a line leaves the numbers alone', () => {
    expect(cut(list, line3 + 3, line3 + 4)).toBe('1. a\n2. b\n3. \n4. d\n5. e');
  });

  it('typing is not a deletion', () => {
    const s = EditorState.create({ doc: list, extensions: [markdown(), renumberAfterLineEdits] });
    const tr = s.update({ changes: { from: line3, to: line4 }, userEvent: 'input.type' });
    expect(tr.state.doc.toString()).toBe('1. a\n2. b\n4. d\n5. e');
  });
});

describe('Tab / Shift+Tab nest list items (§5.3)', () => {
  it('nests under the previous item, at its content offset', () => {
    expect(show(run(nestListItem, st('- a\n- b¦')))).toBe('- a\n  - b¦');
    expect(show(run(nestListItem, st('1. a\n2. b¦\n3. c')))).toBe('1. a\n   1. b¦\n2. c');
    expect(show(run(nestListItem, st('10. a\n11. b¦')))).toBe('10. a\n    1. b¦');
  });

  it('children move with the item', () => {
    expect(show(run(nestListItem, st('- a\n- b¦\n  - c\n- d')))).toBe('- a\n  - b¦\n    - c\n- d');
  });

  it('a selection nests every item it touches by the same amount', () => {
    expect(show(run(nestListItem, st('- a\n- «b\n- c»\n- d')))).toBe('- a\n  - «b\n  - c»\n- d');
  });

  it('the first item of a list can’t be nested', () => {
    const s = st('- a¦\n- b');
    expect(run(nestListItem, s)).toBe(s);
  });

  it('un-nests to the parent item, renumbering both lists', () => {
    expect(show(run(unnestListItem, st('- a\n  - b¦')))).toBe('- a\n- b¦');
    expect(show(run(unnestListItem, st('1. a\n   1. b¦\n2. c')))).toBe('1. a\n2. b¦\n3. c');
    const s = st('- a¦');
    expect(run(unnestListItem, s)).toBe(s);
    expect(show(run(renumbering(unnestListItem), st('1. a\n   1. b¦')))).toBe('1. a\n2. b¦');
  });

  it('in a blockquote', () => {
    expect(show(run(nestListItem, st('> - a\n> - b¦')))).toBe('> - a\n>   - b¦');
  });
});

describe('Tab precedence (§5.3)', () => {
  it('table → next cell; list → nest; selection → indent; else indentation', async () => {
    const { tab, shiftTab } = await import('./edit-commands');
    expect(show(run(tab, st('| a¦ | b |\n|---|---|')))).toBe('| a   | «b»   |\n| --- | --- |');
    expect(show(run(tab, st('- a\n- b¦')))).toBe('- a\n  - b¦');
    expect(show(run(tab, st('«a»')))).toBe('  «a»');
    expect(show(run(tab, st('a¦')))).toBe('a ¦');
    expect(show(run(shiftTab, st('- a\n  - b¦')))).toBe('- a\n- b¦');
    expect(show(run(shiftTab, st('| a | b¦ |\n|---|---|')))).toBe('| «a»   | b   |\n| --- | --- |');
  });
});
