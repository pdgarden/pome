import { describe, expect, it } from 'vitest';
import { findWord, jumpPosition, tableCell, type JumpRequest } from './jump';

describe('findWord (jump to source, EDITOR_SPEC §9)', () => {
  it('exact whole word', () => {
    expect(findWord('a quick fox', 'quick', 0.5)).toBe(2);
    expect(findWord('quickly quick', 'quick', 0)).toBe(8);
  });

  it('case-insensitive when not found as is', () => {
    expect(findWord('# The Title', 'title', 0.5)).toBe(6);
    expect(findWord('The title and Title', 'Title', 0)).toBe(14);
  });

  it('a word with markdown markers around it', () => {
    expect(findWord('some **bold** and _em_ and `code`', 'bold', 0.2)).toBe(7);
    expect(findWord('some **bold** and _em_ and `code`', 'em', 0.5)).toBe(19);
    expect(findWord('see [the link](http://x.org/the)', 'link', 0.5)).toBe(9);
    expect(findWord('snake_case', 'snake', 0)).toBe(0);
  });

  it('a repeated word: the occurrence nearest the clicked offset', () => {
    const text = 'go to go to go';
    expect(findWord(text, 'go', 0)).toBe(0);
    expect(findWord(text, 'go', 0.5)).toBe(6);
    expect(findWord(text, 'go', 0.95)).toBe(12);
  });

  it('not found', () => {
    expect(findWord('déjà vu', 'deja', 0)).toBeNull();
    expect(findWord('abc', '', 0)).toBeNull();
    expect(findWord('foobar', 'foo', 0)).toBeNull();
  });
});

describe('tableCell', () => {
  it('with and without outer pipes', () => {
    const row = '| foo | bar |';
    const [a, b] = tableCell(row, 1) ?? [0, 0];
    expect(row.slice(a, b)).toBe(' bar ');
    const bare = 'foo | bar';
    const r = tableCell(bare, 0) ?? [0, 0];
    expect(bare.slice(r[0], r[1])).toBe('foo ');
  });

  it('escaped pipes stay in the cell; out of range is null', () => {
    const row = '| a \\| b | c |';
    const r = tableCell(row, 0) ?? [0, 0];
    expect(row.slice(r[0], r[1])).toBe(' a \\| b ');
    expect(tableCell(row, 5)).toBeNull();
  });
});

describe('jumpPosition', () => {
  const doc = ['# Title', '', 'one two', 'three two', '', '| x | y |', '|---|---|', '| y | x |'];
  const at = (req: Partial<JumpRequest>) =>
    jumpPosition((n) => doc[n - 1] ?? '', doc.length, {
      line: 1,
      end: 1,
      word: null,
      fraction: 0,
      ...req,
    });

  it('the word in a multi-line block', () => {
    expect(at({ line: 3, end: 4, word: 'three', fraction: 0.6 })).toEqual({
      line: 4,
      col: 0,
      found: true,
    });
    expect(at({ line: 3, end: 4, word: 'two', fraction: 0.9 })).toMatchObject({ line: 4, col: 6 });
    expect(at({ line: 3, end: 4, word: 'two', fraction: 0.2 })).toMatchObject({ line: 3, col: 4 });
  });

  it('not found or no word: start of the first line', () => {
    expect(at({ line: 3, end: 4, word: 'zebra' })).toEqual({ line: 3, col: 0, found: false });
    expect(at({ line: 1, end: 1 })).toMatchObject({ line: 1, col: 0 });
  });

  it('a table cell searches its own cell', () => {
    expect(at({ line: 8, end: 8, word: 'x', fraction: 0.5, cell: 1 })).toMatchObject({
      line: 8,
      col: 6,
    });
    expect(at({ line: 8, end: 8, word: 'y', fraction: 0.5, cell: 0 })).toMatchObject({
      line: 8,
      col: 2,
    });
  });

  it('lines clamped to the document', () => {
    expect(at({ line: 99, end: 120 })).toMatchObject({ line: 8, col: 0 });
    expect(at({ line: 0, end: 0 })).toMatchObject({ line: 1, col: 0 });
  });
});
