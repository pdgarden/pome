import { describe, expect, it } from 'vitest';
import { show, st } from './test-state';
import {
  lowerCase,
  reverseLines,
  sortAscending,
  sortCaseInsensitive,
  sortDescending,
  titleCase,
  toTitleCase,
  uniqueLines,
  upperCase,
} from './text-transforms';
import type { EditorState, StateCommand, Transaction } from '@codemirror/state';

function run(cmd: StateCommand, state: EditorState): EditorState {
  let next = state;
  cmd({ state, dispatch: (tr: Transaction) => (next = tr.state) });
  return next;
}

describe('case transforms (§5.2)', () => {
  it('apply to every selection, an empty cursor taking its word', () => {
    expect(show(run(upperCase, st('«ab» cd e¦f')))).toBe('«AB» cd E¦F');
    expect(show(run(lowerCase, st('«AB» CD')))).toBe('«ab» CD');
    expect(show(run(toTitleCase, st('«hello wORLD it’s» x')))).toBe('«Hello World It’s» x');
  });

  it('title case: word starts after spaces and punctuation', () => {
    expect(titleCase('l’été-ci, (deux) mots')).toBe('L’été-Ci, (Deux) Mots');
  });
});

describe('line transforms (§5.2)', () => {
  it('sort the lines of the selection, the selection covering the result', () => {
    expect(show(run(sortAscending, st('z\n«b\na\nc»\ny')))).toBe('z\n«a\nb\nc»\ny');
    expect(show(run(sortDescending, st('«b\na\nc»')))).toBe('«c\nb\na»');
  });

  it('numeric aware; case-insensitive keeps the order of equal lines', () => {
    expect(run(sortAscending, st('«a10\na9»')).doc.toString()).toBe('a9\na10');
    expect(run(sortCaseInsensitive, st('«b\nB\na\nA»')).doc.toString()).toBe('a\nA\nb\nB');
  });

  it('no selection: the whole document', () => {
    expect(run(reverseLines, st('a¦\nb\nc')).doc.toString()).toBe('c\nb\na');
    expect(run(uniqueLines, st('a\nb\na\n¦b\nc')).doc.toString()).toBe('a\nb\nc');
  });

  it('several selections: each block on its own; a whole-line selection excludes the next line', () => {
    const s = run(reverseLines, st('«a\nb\n»x\n«c\nd»'));
    expect(s.doc.toString()).toBe('b\na\nx\nd\nc');
  });

  it('nothing to change: no transaction', () => {
    const s = st('«a\nb»');
    expect(run(sortAscending, s)).toBe(s);
  });
});
