import type { EditorState, StateCommand, Transaction } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  displayWidth,
  formatTableCommand,
  nextCell,
  previousCell,
  splitRow,
  tableEnter,
} from './md-table';
import { deleteColumn, deleteRow, insertColumn, insertRow } from './md-table-ops';
import { show, st } from './test-state';

function run(cmd: StateCommand, state: EditorState): EditorState {
  let next = state;
  cmd({ state, dispatch: (tr: Transaction) => (next = tr.state) });
  return next;
}
const go = (cmd: StateCommand, s: string): string => show(run(cmd, st(s)));

describe('display width', () => {
  it('ASCII, accents, CJK, fullwidth, emoji, combining marks', () => {
    expect(displayWidth('abc')).toBe(3);
    expect(displayWidth('été')).toBe(3);
    expect(displayWidth('été')).toBe(3);
    expect(displayWidth('中文')).toBe(4);
    expect(displayWidth('ｶﾀ')).toBe(2); // halfwidth katakana
    expect(displayWidth('ＡＢ')).toBe(4); // fullwidth
    expect(displayWidth('한국')).toBe(4);
    expect(displayWidth('🎉')).toBe(2);
    expect(displayWidth('👍🏽')).toBe(2);
    expect(displayWidth('👨‍👩‍👧')).toBe(2);
    expect(displayWidth('🇫🇷')).toBe(2);
    expect(displayWidth('©')).toBe(1);
  });
});

describe('row splitting (as the renderer)', () => {
  it('escaped pipes stay, code spans split like GFM', () => {
    expect(splitRow('| a | b |')).toEqual(['a', 'b']);
    expect(splitRow('a | b')).toEqual(['a', 'b']);
    expect(splitRow('| a \\| b | c |')).toEqual(['a \\| b', 'c']);
    expect(splitRow('| `x\\|y` | z |')).toEqual(['`x\\|y`', 'z']);
    expect(splitRow('| a | b \\|')).toEqual(['a', 'b \\|']);
    expect(splitRow('|  |')).toEqual(['']);
  });
});

describe('format table (§5.3)', () => {
  it('keeps the cursor at its place in its cell', () => {
    expect(go(formatTableCommand, '|ab¦c|d|\n|-|-|')).toBe('| ab¦c | d   |\n| --- | --- |');
  });

  it('aligns pipes by display width, keeps alignment colons', () => {
    const src = '|a|b|c|\n|:-|:-:|-:|\n|中文字|🎉|x|\n|été| `p\\|q` |1|¦';
    expect(go(formatTableCommand, src).replace('¦', '')).toBe(
      [
        '| a      |   b    |   c |',
        '| :----- | :----: | --: |',
        '| 中文字 |   🎉   |   x |',
        '| été    | `p\\|q` |   1 |',
      ].join('\n'),
    );
  });

  it('short rows are filled, in a blockquote the prefix stays', () => {
    expect(go(formatTableCommand, '> |a|b|\n> |-|-|\n> |x|¦').replace('¦', '')).toBe(
      '> | a   | b   |\n> | --- | --- |\n> | x   |     |',
    );
  });

  it('outside a table: not handled', () => {
    const s = st('text¦');
    expect(run(formatTableCommand, s)).toBe(s);
  });
});

describe('cell navigation (§5.3)', () => {
  const table = '| a | b |\n|---|---|\n| c | d |';

  it('Tab selects the next cell, formatting first', () => {
    expect(go(nextCell, '|a¦|bb|\n|-|-|\n|c|d|')).toBe(
      '| a   | «bb»  |\n| --- | --- |\n| c   | d   |',
    );
    expect(go(nextCell, '| a | b¦ |\n|---|---|\n| c | d |')).toBe(
      '| a   | b   |\n| --- | --- |\n| «c»   | d   |',
    );
  });

  it('Tab in the last cell adds a row', () => {
    expect(go(nextCell, table.replace('d |', 'd¦ |'))).toBe(
      '| a   | b   |\n| --- | --- |\n| c   | d   |\n| ¦    |     |',
    );
  });

  it('Shift+Tab goes back, across rows', () => {
    expect(go(previousCell, table.replace('c |', 'c¦ |'))).toBe(
      '| a   | «b»   |\n| --- | --- |\n| c   | d   |',
    );
    expect(go(previousCell, table.replace('d |', 'd¦ |'))).toBe(
      '| a   | b   |\n| --- | --- |\n| «c»   | d   |',
    );
  });

  it('Enter at the end of the last row adds a row', () => {
    expect(go(tableEnter, `${table}¦\n\nafter`)).toBe(
      '| a   | b   |\n| --- | --- |\n| c   | d   |\n| ¦    |     |\n\nafter',
    );
    const mid = st(table.replace('c |', 'c ¦|'));
    expect(run(tableEnter, mid)).toBe(mid);
  });
});

describe('rows and columns (palette)', () => {
  const at = (s: string): string => '| a | b |\n|---|---|\n| c | d |'.replace(s, `${s}¦`);
  it('insert row above / below, delete row', () => {
    expect(go(insertRow('below'), at('c')).replace('¦', '')).toBe(
      '| a   | b   |\n| --- | --- |\n| c   | d   |\n|     |     |',
    );
    expect(go(insertRow('above'), at('c')).replace('¦', '')).toBe(
      '| a   | b   |\n| --- | --- |\n|     |     |\n| c   | d   |',
    );
    expect(go(deleteRow, at('c'))).toBe('| «a»   | b   |\n| --- | --- |');
  });

  it('insert column left / right, delete column', () => {
    expect(go(insertColumn('right'), at('a')).replace('¦', '')).toBe(
      '| a   |     | b   |\n| --- | --- | --- |\n| c   |     | d   |',
    );
    expect(go(insertColumn('left'), at('a')).replace('¦', '')).toBe(
      '|     | a   | b   |\n| --- | --- | --- |\n|     | c   | d   |',
    );
    expect(go(deleteColumn, at('a')).replace(/[«»¦]/g, '')).toBe('| b   |\n| --- |\n| d   |');
  });
});
