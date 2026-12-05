import { undo } from '@codemirror/commands';
import {
  EditorSelection,
  type EditorState,
  StateEffect,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { EMPTY_QUERY, type FindQuery } from './find-engine';
import {
  currentIndex,
  findField,
  findValue,
  refreshFind,
  replaceAllSpec,
  replaceOneSpec,
  scopeOf,
  seedText,
  selectAllMatchesSpec,
  setFind,
} from './find-panel';
import { show, st } from './test-state';

/** A state with the find field, searching `query` (scope = the selection). */
function withQuery(marked: string, query: Partial<FindQuery>, scope = false): EditorState {
  const s = st(marked, [{ effects: StateEffect.appendConfig.of(findField) }]);
  return s.update({
    effects: setFind.of({
      open: true,
      query: { ...EMPTY_QUERY, ...query },
      scope: scope ? scopeOf(s) : null,
    }),
  }).state;
}

function undoState(s: EditorState): EditorState {
  let out = s;
  undo({ state: s, dispatch: (tr: Transaction) => (out = tr.state) });
  return out;
}

describe('find state (§5.5)', () => {
  it('counts matches and knows the current one from the selection', () => {
    let s = withQuery('foo ¦bar foo', { search: 'foo' });
    expect(findValue(s).matches).toHaveLength(2);
    expect(currentIndex(s)).toBe(-1);
    s = s.update({ selection: EditorSelection.range(8, 11) }).state;
    expect(currentIndex(s)).toBe(1);
  });

  it('matches follow edits, then a refresh searches again', () => {
    let s = withQuery('¦foo foo', { search: 'foo' });
    s = s.update({ changes: { from: 0, insert: 'xx ' } }).state;
    expect(findValue(s).matches[0]).toEqual({ from: 3, to: 6 });
    expect(findValue(s).stale).toBe(true);
    s = s.update({ changes: { from: 0, insert: 'foo ' }, effects: refreshFind.of(null) }).state;
    expect(findValue(s).matches).toHaveLength(3);
    expect(findValue(s).stale).toBe(false);
  });

  it('in selection: scope from the selections, mapped through edits', () => {
    let s = withQuery('foo «foo foo» foo', { search: 'foo' }, true);
    expect(findValue(s).matches).toEqual([
      { from: 4, to: 7 },
      { from: 8, to: 11 },
    ]);
    s = s.update({ changes: { from: 0, insert: 'ab ' }, effects: refreshFind.of(null) }).state;
    expect(findValue(s).scope).toEqual([{ from: 7, to: 14 }]);
    expect(findValue(s).matches).toHaveLength(2);
    // Empty cursors: their lines.
    expect(scopeOf(st('a\nb¦c\nd'))).toEqual([{ from: 2, to: 4 }]);
  });

  it('Alt+Enter: every match selected, main one at / after the cursor', () => {
    const s = withQuery('foo x¦ foo foo', { search: 'foo' });
    const spec = selectAllMatchesSpec(s);
    const out = s.update(spec ?? {}).state;
    expect(show(out)).toBe('«foo» x «foo» «foo»');
    expect(out.selection.mainIndex).toBe(1);
  });

  it('replace all is one transaction, one undo step, with groups and preserve case', () => {
    const s = withQuery('¦Foo foo FOO', { search: 'f(o+)', regex: true, replace: 'b$1r' });
    const spec = replaceAllSpec(s);
    expect(spec?.count).toBe(3);
    const out = s.update({ ...spec, count: undefined } as TransactionSpec).state;
    expect(out.doc.toString()).toBe('boor boor bOOr');
    expect(undoState(out).doc.toString()).toBe('Foo foo FOO');

    const p = withQuery('¦Foo foo FOO', { search: 'foo', replace: 'bar', preserveCase: true });
    expect(p.update(replaceAllSpec(p) ?? {}).state.doc.toString()).toBe('Bar bar BAR');
  });

  it('replace one: only when the selection is a match', () => {
    let s = withQuery('¦foo foo', { search: 'foo', replace: 'x' });
    expect(replaceOneSpec(s)).toBeNull();
    s = s.update({ selection: EditorSelection.range(4, 7) }).state;
    s = s.update(replaceOneSpec(s) ?? {}).state;
    expect(show(s)).toBe('foo x¦');
    expect(findValue(s).matches).toHaveLength(1);
  });

  it('seed: a one-line selection, else the word under the cursor', () => {
    expect(seedText(st('a «b c» d'))).toBe('b c');
    expect(seedText(st('a «b\nc» d'))).toBeNull();
    expect(seedText(st('hel¦lo world'))).toBe('hello');
    expect(seedText(st('a  ¦  b'))).toBeNull();
  });
});
