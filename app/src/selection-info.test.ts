import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { selectionInfo, selectionText } from './selection-info';

const st = (doc: string, ...ranges: [number, number][]): EditorState =>
  EditorState.create({
    doc,
    selection: EditorSelection.create(ranges.map(([a, b]) => EditorSelection.range(a, b))),
    extensions: EditorState.allowMultipleSelections.of(true),
  });

describe('selectionInfo (§10)', () => {
  it('nothing without a selection', () => {
    expect(selectionInfo(st('abc', [1, 1]))).toBeNull();
    expect(selectionInfo(st('abc', [0, 0], [2, 2]))).toBeNull();
  });

  it('characters and lines of one range', () => {
    expect(selectionInfo(st('hello world', [0, 5]))).toEqual({ chars: 5, lines: 1 });
    // A line break counts one character.
    expect(selectionInfo(st('ab\ncd\nef', [1, 7]))).toEqual({ chars: 6, lines: 3 });
  });

  it('a range ending at a line start does not count that line', () => {
    expect(selectionInfo(st('ab\ncd\nef', [0, 6]))).toEqual({ chars: 6, lines: 2 });
    // Backwards (anchor after head) alike.
    expect(selectionInfo(st('ab\ncd\nef', [6, 0]))).toEqual({ chars: 6, lines: 2 });
  });

  it('CRLF: one break per line ending', () => {
    const s = st('ab\r\ncd', [0, 5]);
    expect(s.doc.lines).toBe(2);
    expect(selectionInfo(s)).toEqual({ chars: 5, lines: 2 });
  });

  it('astral characters count once', () => {
    expect(selectionInfo(st('a😀b', [0, 4]))).toEqual({ chars: 3, lines: 1 });
  });

  it('several ranges: sums', () => {
    expect(selectionInfo(st('one\ntwo\nthree', [0, 3], [4, 7], [8, 9]))).toEqual({
      chars: 7,
      lines: 3,
    });
  });

  it('text', () => {
    expect(selectionText({ chars: 1, lines: 1 })).toBe('1 char, 1 line');
    expect(selectionText({ chars: 12, lines: 3 })).toBe('12 chars, 3 lines');
  });
});
