/**
 * Table grid editing (step 35, RICH_SPEC §6) on `EditorState`: cell ↔ source
 * mapping, the caret clamp, each key's target, structural operations
 * (formatted, one undo step each), `|` / `<br>` / paste escaping, undo
 * grouping, the source fallbacks.
 */
import { history, undo } from '@codemirror/commands';
import { EditorSelection, EditorState, type Transaction } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { markdownSupport } from '../editor';
import { selectAllScoped } from '../edit-commands';
import { editTableAsSource } from '../md-table';
import { parsed, show, st } from '../test-state';
import {
  activeGridFrom,
  cellAt,
  cellPosition,
  clampPos,
  escapeCell,
  gridAt,
  gridBreak,
  gridEnter,
  gridEscape,
  gridField,
  gridHorizontal,
  gridOp,
  gridShiftTab,
  gridSource,
  gridTab,
  gridVertical,
  pickedIn,
  posInCell,
  richGrid,
  rowCells,
  type Grid,
  type Target,
} from './grid';

class Host implements Target {
  constructor(public state: EditorState) {}
  dispatch = (tr: Transaction): void => {
    this.state = parsed(tr.state);
  };
  get text(): string {
    return show(this.state);
  }
  /** Types `text` at the selection, as the input handler would. */
  type(text: string): void {
    const { from, to } = this.state.selection.main;
    this.dispatch(
      this.state.update({
        changes: { from, to, insert: text },
        selection: EditorSelection.cursor(from + text.length),
        userEvent: 'input.type',
      }),
    );
  }
  select(anchor: number, head = anchor, userEvent = 'select'): void {
    this.dispatch(
      this.state.update({ selection: EditorSelection.single(anchor, head), userEvent }),
    );
  }
}

function host(marked: string): Host {
  const s = st(marked);
  const state = EditorState.create({
    doc: s.doc,
    selection: s.selection,
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      markdownSupport(),
      history(),
      richGrid(),
    ],
  });
  // The grid was looked for in the first, maybe partial, tree: look again
  // (`filter: false`: the caret stays where the test put it).
  return new Host(parsed(state).update({ selection: s.selection, filter: false }).state);
}

/** The grid at `pos` (fails the test if there is none). */
function grid(state: EditorState, pos: number): Grid {
  const g = gridAt(state, pos);
  if (!g) throw new Error('no grid');
  return g;
}

const T3 = ['| a | b | c |', '|---|---|---|', '| 1 | 2 | 3 |', '| 4 | 5 | 6 |'].join('\n');

/** `T3` with the cursor after `text` (its first occurrence). */
const at = (text: string, doc = T3): string => doc.replace(text, `${text}¦`);

describe('cell mapping', () => {
  it('splits on unescaped pipes, with or without outer pipes', () => {
    const cells = rowCells('| a | b |', 0) ?? [];
    expect(cells.map((c) => [c.from, c.to, c.a, c.b])).toEqual([
      [1, 4, 2, 3],
      [5, 8, 6, 7],
    ]);
    expect(rowCells('a | b', 10)?.map((c) => [c.a, c.b])).toEqual([
      [10, 11],
      [14, 15],
    ]);
    // Escaped pipes (also in code spans) stay in their cell.
    const code = '| `a\\|b` | x |';
    expect(rowCells(code, 0)?.map((c) => code.slice(c.a, c.b))).toEqual(['`a\\|b`', 'x']);
    // Empty cells: the caret spot after one space.
    expect(rowCells('|   | x |', 0)?.[0]).toEqual({ from: 1, to: 4, a: 2, b: 2, empty: true });
    expect(rowCells('   ', 0)).toBeNull();
  });

  it('maps a table: header, body rows, the delimiter row, alignments', () => {
    const doc = ['| a | b |', '|:--|--:|', '| 1 | 2 |'].join('\n');
    const h = host(`${doc}¦`);
    const g = grid(h.state, 0);
    expect(g.cols).toBe(2);
    expect(g.aligns).toEqual(['left', 'right']);
    expect(g.rows.length).toBe(2);
    expect(g.delim).toEqual({ from: 10, to: 19 });
    expect(cellAt(g, doc.indexOf('2'))).toEqual({ row: 1, col: 1 });
    expect(cellAt(g, 0)).toBeNull(); // the outer pipe
  });

  it('keeps ragged rows as they are (missing cells are drawn, not written)', () => {
    const doc = ['| a | b | c |', '|---|---|---|', '| 1 |', '| 4 | 5 | 6 | 7 |'].join('\n');
    const g = grid(host(doc).state, 0);
    expect(g.rows[1]?.cells.length).toBe(1);
    expect(g.rows[2]?.cells.length).toBe(4);
    expect(cellAt(g, doc.indexOf('7'))).toBeNull(); // past the header's columns
  });

  it('tables in a list item or a quote stay source', () => {
    const doc = ['- item', '', '  | a | b |', '  |---|---|', '  | 1 | 2 |'].join('\n');
    expect(gridAt(host(doc).state, doc.indexOf('1'))).toBeNull();
    const quoted = ['> | a | b |', '> |---|---|', '> | 1 | 2 |'].join('\n');
    expect(gridAt(host(quoted).state, quoted.indexOf('1'))).toBeNull();
  });
});

describe('the active grid and the caret', () => {
  it('a cursor in a cell makes the table a grid; multi-cursor or a selection across cells, source', () => {
    const h = host(at('| 1'));
    expect(activeGridFrom(h.state)).toBe(0);
    h.select(T3.indexOf('1'), T3.indexOf('3'));
    expect(activeGridFrom(h.state)).toBeUndefined();
    h.select(T3.indexOf('1'), T3.indexOf('1') + 1);
    expect(activeGridFrom(h.state)).toBe(0);
    h.dispatch(
      h.state.update({
        selection: EditorSelection.create([
          EditorSelection.cursor(T3.indexOf('1')),
          EditorSelection.cursor(T3.indexOf('5')),
        ]),
      }),
    );
    expect(activeGridFrom(h.state)).toBeUndefined();
  });

  it('clamps the caret into cell content: outer pipes, padding, the delimiter row', () => {
    const h = host(at('| 1'));
    const g = grid(h.state, 0);
    // The line start (before the outer pipe) → the first cell's content.
    expect(clampPos(g, 0)).toBe(2);
    // Padding after the content → its end.
    expect(clampPos(g, 4)).toBe(3);
    // Past the last pipe → the last cell.
    expect(clampPos(g, 13)).toBe(11);
    // The delimiter row: down from the header → the first body row.
    expect(clampPos(g, 20, 6)).toBe(T3.indexOf('2'));
    // Up from the body → the header.
    expect(clampPos(g, 20, T3.indexOf('2'))).toBe(T3.indexOf('b'));
    // A keyboard move out of a cell along the row stops at its edge first.
    expect(clampPos(g, T3.indexOf('2') + 2, T3.indexOf('1'))).toBe(T3.indexOf('1') + 1);
  });

  it('selection moves are clamped by the filter, clicks into the cell they hit', () => {
    const h = host(at('| 1'));
    h.select(T3.indexOf('| 4'));
    expect(h.state.selection.main.head).toBe(T3.indexOf('4'));
    h.select(T3.indexOf('6') + 2, undefined, 'select.pointer');
    expect(h.state.selection.main.head).toBe(T3.indexOf('6') + 1);
    // At a cell's end (content up to the pipe) the caret is drawn before the pipe (assoc -1).
    const tight = host('|a|b|\n|-|-|\n|1|2|¦');
    expect(tight.state.selection.main.head).toBe(17);
    tight.select(16, undefined, 'select.pointer');
    expect(tight.state.selection.main.assoc).toBe(-1);
  });

  it('a click is kept in the cell box under the pointer', () => {
    const g = grid(host(at('| 1')).state, 0);
    // WebKit's hit test past the left cell's text: the middle cell's start.
    expect(posInCell(g, 0, 0, T3.indexOf('b'))).toBe(T3.indexOf('a') + 1);
    expect(posInCell(g, 0, 2, T3.indexOf('b'))).toBe(T3.indexOf('c'));
    expect(posInCell(g, 2, 1, T3.indexOf('5'))).toBe(T3.indexOf('5'));
    expect(posInCell(g, 1, 0, null)).toBe(T3.indexOf('1') + 1);
  });

  it('a click on a drawn table cell: the end of that cell', () => {
    const h = host('x\n\n' + T3);
    expect(cellPosition(h.state, 3, 2, 1)).toBe(3 + T3.indexOf('5') + 1);
    expect(cellPosition(h.state, 3, 0, 2)).toBe(3 + T3.indexOf('c') + 1);
  });
});

describe('keys in a cell', () => {
  it('Tab / Shift+Tab walk the cells, selecting their content (no formatting)', () => {
    const h = host(at('| a'));
    expect(gridTab(h)).toBe(true);
    expect(h.text).toBe(T3.replace('b', '«b»'));
    gridTab(h);
    gridTab(h);
    expect(h.text).toBe(T3.replace('1', '«1»'));
    expect(gridShiftTab(h)).toBe(true);
    expect(h.text).toBe(T3.replace('c', '«c»'));
  });

  it('Tab in the last cell adds a row (formatted), the cursor in its first cell', () => {
    const doc = ['| a | b |', '|-|-|', '| 1 | 2¦ |'].join('\n');
    const h = host(doc);
    expect(gridTab(h)).toBe(true);
    expect(h.text).toBe(
      ['| a   | b   |', '| --- | --- |', '| 1   | 2   |', '| ¦    |     |'].join('\n'),
    );
    expect(activeGridFrom(h.state)).toBe(0);
  });

  it('Enter: the cell below; in the last row, a new row in the same column', () => {
    const h = host(at('| b'));
    expect(gridEnter(h)).toBe(true);
    expect(h.state.selection.main.head).toBe(T3.indexOf('2') + 1);
    gridEnter(h);
    gridEnter(h);
    expect(h.state.doc.lines).toBe(5);
    expect(h.state.doc.line(5).text).toBe('|     |     |     |');
    expect(h.state.selection.main.head).toBe(h.state.doc.line(5).from + 8);
  });

  it('↑ / ↓: the cell above / below, out of the table past the first / last row', () => {
    const doc = `before\n\n${T3}\n\nafter`;
    const h = host(doc.replace('| 2', '| 2¦'));
    gridVertical(h, true);
    expect(h.state.selection.main.head).toBe(doc.indexOf('5') + 1);
    gridVertical(h, true);
    expect(h.state.selection.main.head).toBe(doc.indexOf('after') - 1);
    expect(activeGridFrom(h.state)).toBeUndefined();
    h.select(doc.indexOf('| b') + 3);
    gridVertical(h, false);
    expect(h.state.selection.main.head).toBe('before'.length + 1);
  });

  it('← / → at a cell edge: the neighbour cell, out past the first / last cell', () => {
    const doc = `before\n\n${T3}\n\nafter`;
    const h = host(doc.replace('| 2', '| 2¦'));
    expect(gridHorizontal(h, true)).toBe(true);
    expect(h.state.selection.main.head).toBe(doc.indexOf('3'));
    h.select(doc.indexOf('| b') + 3);
    expect(gridHorizontal(h, false)).toBe(false); // inside the content: CodeMirror moves
    h.select(doc.indexOf('3'));
    gridHorizontal(h, false);
    expect(h.state.selection.main.head).toBe(doc.indexOf('2') + 1);
    // Row ends wrap to the next / previous row.
    h.select(doc.indexOf('3') + 1);
    gridHorizontal(h, true);
    expect(h.state.selection.main.head).toBe(doc.indexOf('4'));
    h.select(doc.indexOf('| a') + 2);
    gridHorizontal(h, false);
    expect(h.state.selection.main.head).toBe('before'.length + 1);
    h.select(doc.indexOf('6') + 1);
    gridHorizontal(h, true);
    expect(h.state.selection.main.head).toBe(doc.indexOf('after') - 1);
  });

  it('Esc picks the cell; Esc again leaves after the table (a new line at the end of the document)', () => {
    const h = host(at('| 5'));
    expect(gridEscape(h)).toBe(true);
    expect(h.text).toBe(T3.replace('5', '«5»'));
    expect(pickedIn(h.state)).toBe(true);
    expect(gridEscape(h)).toBe(true);
    expect(h.state.doc.toString()).toBe(`${T3}\n`);
    expect(h.state.selection.main.head).toBe(T3.length + 1);
    expect(activeGridFrom(h.state)).toBeUndefined();
  });

  it('a picked cell: arrows pick the neighbour cell, Enter edits, typing replaces', () => {
    const doc = `before\n\n${T3}\n\nafter`;
    const h = host(doc.replace('| 2', '| 2¦'));
    gridEscape(h);
    gridHorizontal(h, true);
    expect(h.text).toBe(doc.replace('3', '«3»'));
    expect(pickedIn(h.state)).toBe(true);
    // Rows' ends stop.
    gridHorizontal(h, true);
    expect(h.text).toBe(doc.replace('3', '«3»'));
    gridVertical(h, true);
    expect(h.text).toBe(doc.replace('6', '«6»'));
    gridHorizontal(h, false);
    gridVertical(h, false);
    gridVertical(h, false);
    expect(h.text).toBe(doc.replace('| b', '| «b»'));
    // Tab keeps the pick.
    gridTab(h);
    expect(h.text).toBe(doc.replace('c', '«c»'));
    expect(pickedIn(h.state)).toBe(true);
    // Enter: edit it, the caret at its end.
    gridEnter(h);
    expect(h.text).toBe(doc.replace('c', 'c¦'));
    expect(pickedIn(h.state)).toBe(false);
    // Typing replaces a picked cell's content.
    gridEscape(h);
    h.type('xy');
    expect(h.state.doc.toString()).toBe(doc.replace('c', 'xy'));
    expect(pickedIn(h.state)).toBe(false);
    // Past the last row: out of the table.
    h.select(doc.indexOf('5'));
    gridEscape(h);
    gridVertical(h, true);
    expect(h.state.selection.main.head).toBe(h.state.doc.toString().indexOf('after') - 1);
    expect(pickedIn(h.state)).toBe(false);
  });

  it('Select All in a cell: its content, the table, then the document', () => {
    const doc = `x\n\n${T3}\n\ny`;
    const h = host(at('| 5', doc));
    expect(selectAllScoped(h)).toBe(true);
    expect(h.text).toBe(doc.replace('5', '«5»'));
    selectAllScoped(h);
    expect(h.text).toBe(`x\n\n«${T3}»\n\ny`);
    expect(activeGridFrom(h.state)).toBeUndefined();
    selectAllScoped(h);
    expect(h.text).toBe(`«${doc}»`);
    // An empty cell has nothing to select: the table at once.
    const empty = host(`x\n\n${T3.replace('5', '¦')}`);
    selectAllScoped(empty);
    expect(empty.text).toBe(`x\n\n«${T3.replace('5', '')}»`);
    const plain = host('a¦b');
    selectAllScoped(plain);
    expect(plain.text).toBe('«ab»');
  });

  it('Shift+Enter writes <br>; a typed or pasted | is escaped, pasted lines joined by <br>', () => {
    const h = host(at('| 1'));
    gridBreak(h);
    expect(h.state.doc.line(3).text).toBe('| 1<br> | 2 | 3 |');
    h.dispatch(
      h.state.update({
        changes: { from: h.state.selection.main.head, insert: 'x|y\nz' },
        userEvent: 'input.paste',
      }),
    );
    expect(h.state.doc.line(3).text).toBe('| 1<br>x\\|y<br>z | 2 | 3 |');
    expect(escapeCell('a\\|b|c\r\nd')).toBe('a\\|b\\|c<br>d');
  });

  it('deletions never cross a pipe', () => {
    const h = host(at('| 2'));
    const pos = h.state.selection.main.head;
    // A word deletion reaching into the previous cell: only this cell's part.
    h.dispatch(
      h.state.update({ changes: { from: pos - 6, to: pos }, userEvent: 'delete.group.backward' }),
    );
    expect(h.state.doc.line(3).text).toBe('| 1 | | 3 |');
  });

  it('Mod+Enter / "Edit table as source": source until the selection leaves', () => {
    const doc = `${T3}\n\nafter`;
    const h = host(doc.replace('| 1', '| 1¦'));
    expect(gridSource(h)).toBe(true);
    expect(activeGridFrom(h.state)).toBeUndefined();
    h.select(0); // no clamp in source
    expect(h.state.selection.main.head).toBe(0);
    h.select(doc.length);
    h.select(doc.indexOf('5'));
    expect(activeGridFrom(h.state)).toBe(0);
    // The palette command does the same.
    expect(editTableAsSource(h)).toBe(true);
    expect(h.state.field(gridField).source).toBe(0);
  });

  it('keys do nothing outside a grid (the Editor chain runs)', () => {
    const h = host('plain¦ text');
    expect(gridTab(h)).toBe(false);
    expect(gridEnter(h)).toBe(false);
    expect(gridEscape(h)).toBe(false);
  });
});

describe('typing and structure', () => {
  it('typing changes only that cell; one undo step per burst', () => {
    const h = host(at('| 5'));
    h.type('x');
    h.type('y');
    expect(h.state.doc.toString()).toBe(T3.replace('5', '5xy'));
    // Another cell, another burst.
    gridTab(h);
    h.type('z');
    expect(h.state.doc.toString()).toBe(T3.replace('5', '5xy').replace('6', 'z'));
    undo(h);
    expect(h.state.doc.toString()).toBe(T3.replace('5', '5xy'));
    undo(h);
    expect(h.state.doc.toString()).toBe(T3);
  });

  it('row / column insert and delete, alignment: formatted, one undo step each', () => {
    const h = host(at('| 5'));
    const steps: string[] = [];
    const run = (op: Parameters<typeof gridOp>[1]): void => {
      expect(gridOp(h, op)).toBe(true);
      steps.push(h.state.doc.toString());
    };
    run({ kind: 'col', where: 'right', col: 1 });
    expect(h.state.doc.toString()).toBe(
      [
        '| a   | b   |     | c   |',
        '| --- | --- | --- | --- |',
        '| 1   | 2   |     | 3   |',
        '| 4   | 5   |     | 6   |',
      ].join('\n'),
    );
    run({ kind: 'align', col: 0, align: 'center' });
    expect(h.state.doc.line(2).text).toBe('| :-: | --- | --- | --- |');
    run({ kind: 'row', where: 'above', row: 1 });
    expect(h.state.doc.line(3).text).toBe('|     |     |     |     |');
    run({ kind: 'deleteRow', row: 2 });
    expect(h.state.doc.lines).toBe(4);
    run({ kind: 'deleteCol', col: 2 });
    expect(h.state.doc.line(1).text).toBe('|  a  | b   | c   |');
    for (let i = steps.length - 2; i >= 0; i--) {
      undo(h);
      expect(h.state.doc.toString()).toBe(steps[i]);
    }
    undo(h);
    expect(h.state.doc.toString()).toBe(T3);
  });

  it('a structural op right after typing is its own undo step', () => {
    const h = host(at('| 5'));
    h.type('x');
    gridOp(h, { kind: 'row', where: 'below', row: 2 });
    undo(h);
    expect(h.state.doc.toString()).toBe(T3.replace('5', '5x'));
  });

  it('a ragged table and an escaped pipe in a code span: only the edited cell is written', () => {
    const doc = ['| a | `x\\|y` | c |', '|---|---|---|', '| 1 |', '| 4 | 5 | 6 |'].join('\n');
    const h = host(doc.replace('| 1', '| 1¦'));
    expect(activeGridFrom(h.state)).toBe(0);
    h.type('!');
    expect(h.state.doc.toString()).toBe(doc.replace('| 1', '| 1!'));
    // Tab skips the missing cells.
    gridTab(h);
    expect(h.text).toContain('| «4» |');
    h.select(doc.indexOf('x'));
    expect(h.state.field(gridField).active?.col).toBe(1);
  });
});
