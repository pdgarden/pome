/**
 * Table grid editing in Rich (RICH_SPEC §6, step 35). The table holding the
 * cursor is its own source lines styled as a grid (32): pipes, padding and
 * the delimiter row hidden, cells laid out as boxes; the main caret and
 * history edit the cell, so IME, undo and dirty state are the Editor's.
 *
 * - `gridAt` maps a table's source to cells (split as `md-table.ts` /
 *   comrak: every unescaped pipe); ragged rows keep their cells, a row that
 *   doesn't map makes the table source.
 * - The grid is active for one selection range inside one cell (a selection
 *   spanning cells, multi-cursor, "Edit table as source" → source).
 * - The caret is kept in a cell's content (a filter on selection moves);
 *   deletions never cross a pipe; `|` is written `\|`, pasted line breaks
 *   `<br>`.
 * - Keys: `Tab` / `Shift+Tab`, `Enter` / `Shift+Enter`, arrows at cell
 *   edges, `Esc`, `Mod+Enter` (completion and snippet fields first). `Esc`
 *   selects the whole cell ("picked": arrows move between cells, `Enter` /
 *   typing edits it, `Esc` again leaves); Select All takes the cell first.
 * - Clicks land in the cell box under the pointer (WebKit's hit test on a
 *   grid row can return the neighbour cell's start).
 * - Hover controls: `+` between rows / columns, row / column handle menus;
 *   structural operations are `md-table.ts`'s (formatted, one undo step).
 */
import {
  completionStatus,
  hasNextSnippetField,
  hasPrevSnippetField,
} from '@codemirror/autocomplete';
import {
  EditorSelection,
  EditorState,
  type Extension,
  Prec,
  type Range,
  StateEffect,
  StateField,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  type MouseSelectionStyle,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import {
  type Align,
  displayWidth,
  nextCell,
  parseAlign,
  splitRow,
  tableAsSource,
  tableBounds,
} from '../md-table';
import {
  deleteColumnAt,
  deleteRowAt,
  insertColumn,
  insertRow,
  setAlignment,
} from '../md-table-ops';
import { selectAllScope } from '../edit-commands';

// --- Model -------------------------------------------------------------------

export interface GridCell {
  /** After the opening pipe (or the row's first character) … before the closing one. */
  from: number;
  to: number;
  /** The content, trimmed; an empty cell's caret spot (after one space) for both. */
  a: number;
  b: number;
  empty: boolean;
}

export interface GridRow {
  /** The source line. */
  from: number;
  to: number;
  cells: GridCell[];
}

export interface Grid {
  /** The table's lines (first line start, last line end). */
  from: number;
  to: number;
  /** Columns: the header's cells. */
  cols: number;
  aligns: Align[];
  /** Header first, then the body rows (the delimiter row is `delim`). */
  rows: GridRow[];
  delim: { from: number; to: number };
}

const DELIM = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** Offsets of the unescaped pipes of a row's text. */
function pipesOf(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (c === '\\') i++;
    else if (c === '|') out.push(i);
  }
  return out;
}

/** The cells of a row line starting at `base`; `null` if it has none (blank). */
export function rowCells(text: string, base: number): GridCell[] | null {
  const lead = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  if (lead >= end) return null;
  const start = text.charAt(lead) === '|' ? lead + 1 : lead;
  const inner = pipesOf(text).filter((p) => p >= start && p < end);
  let stop = end;
  if (inner.length && inner[inner.length - 1] === end - 1) {
    stop = end - 1;
    inner.pop();
  }
  const edges = [start, ...inner.flatMap((p) => [p, p + 1]), stop];
  const cells: GridCell[] = [];
  for (let i = 0; i + 1 < edges.length; i += 2) {
    const s = edges[i] as number;
    const e = Math.max(s, edges[i + 1] as number);
    const seg = text.slice(s, e);
    const from = base + s;
    const to = base + e;
    const empty = !seg.trim();
    const a = empty ? Math.min(from + 1, to) : from + (seg.length - seg.trimStart().length);
    const b = empty ? a : to - (seg.length - seg.trimEnd().length);
    cells.push({ from, to, a, b, empty });
  }
  return cells;
}

/**
 * The grid of the top-level table holding `pos`, or `null` (no table, in a
 * list item or quote, or a row that can't be mapped to cells: source).
 */
export function gridAt(state: EditorState, pos: number, ensure = false): Grid | null {
  const bounds = tableBounds(state, pos, ensure);
  if (!bounds?.top) return null;
  const doc = state.doc;
  const first = doc.lineAt(bounds.from);
  const last = doc.lineAt(bounds.to);
  if (last.number < first.number + 1) return null;
  const delim = doc.line(first.number + 1);
  if (!DELIM.test(delim.text)) return null;
  const rows: GridRow[] = [];
  for (let n = first.number; n <= last.number; n++) {
    if (n === delim.number) continue;
    const line = doc.line(n);
    const cells = rowCells(line.text, line.from);
    if (!cells) return null;
    rows.push({ from: line.from, to: line.to, cells });
  }
  const cols = rows[0]?.cells.length ?? 0;
  if (!cols) return null;
  const aligns = splitRow(delim.text).map(parseAlign);
  return {
    from: first.from,
    to: last.to,
    cols,
    aligns: Array.from({ length: cols }, (_, i) => aligns[i] ?? 'none'),
    rows,
    delim: { from: delim.from, to: delim.to },
  };
}

/** The cells of a row the grid shows (extra cells past the header's are hidden). */
function shown(g: Grid, row: number): GridCell[] {
  return g.rows[row]?.cells.slice(0, g.cols) ?? [];
}

/** The cell holding `pos` (inside its pipes), or `null`. */
export function cellAt(g: Grid, pos: number): { row: number; col: number } | null {
  const row = g.rows.findIndex((r) => pos >= r.from && pos <= r.to);
  if (row < 0) return null;
  const col = shown(g, row).findIndex((c) => pos >= c.from && pos <= c.to);
  return col < 0 ? null : { row, col };
}

/**
 * Where a cursor at `pos` goes: inside a cell's content. `old` (keyboard
 * moves): a move out of a cell along its row stops at the cell's edge
 * first; from the delimiter row, the row in the move's direction.
 */
export function clampPos(g: Grid, pos: number, old?: number): number {
  const header = g.rows[0];
  if (!header) return pos;
  if (pos > header.to && pos <= g.delim.to) {
    const from = old === undefined ? null : cellAt(g, old);
    const down = old === undefined || old <= header.to;
    const row = down && g.rows.length > 1 ? 1 : 0;
    const cells = shown(g, row);
    const cell = cells[Math.min(from?.col ?? 0, cells.length - 1)];
    return cell ? cell.a : pos;
  }
  const row = g.rows.findIndex((r) => pos >= r.from && pos <= r.to);
  if (row < 0) return pos;
  const cells = shown(g, row);
  const first = cells[0];
  if (!first) return pos;
  let col = cells.findIndex((c) => pos >= c.from && pos <= c.to);
  if (old !== undefined) {
    const was = cellAt(g, old);
    const oc = was && was.row === row ? cells[was.col] : undefined;
    if (oc && was && was.col !== col) {
      if (pos < old && old > oc.a) return oc.a;
      if (pos > old && old < oc.b) return oc.b;
    }
  }
  if (col < 0) col = pos < first.from ? 0 : cells.length - 1;
  const cell = cells[col] as GridCell;
  return Math.min(Math.max(pos, cell.a), cell.b);
}

/** Every shown cell, row by row. */
function order(g: Grid): [number, number][] {
  const out: [number, number][] = [];
  g.rows.forEach((_, r) => shown(g, r).forEach((__, c) => out.push([r, c])));
  return out;
}

// --- The active grid -----------------------------------------------------------

export interface Active {
  grid: Grid;
  row: number;
  col: number;
}

interface GridValue {
  active: Active | null;
  /** "Edit table as source": that table's start, until the selection leaves it. */
  source: number | null;
  /** The whole cell is selected (`Esc`): arrows move between cells. */
  picked: boolean;
  deco: DecorationSet;
  key: string;
}

/** The grid the selection edits: one range inside one cell (a cursor anywhere in the table). */
function activeOf(state: EditorState, source: number | null): Active | null {
  const sel = state.selection;
  if (sel.ranges.length !== 1) return null;
  const r = sel.main;
  if (!state.doc.lineAt(r.head).text.includes('|')) return null;
  const grid = gridAt(state, r.head);
  if (!grid || grid.from === source || r.from < grid.from || r.to > grid.to) return null;
  const at = cellAt(grid, r.empty ? clampPos(grid, r.head) : r.head);
  if (!at) return null;
  if (!r.empty) {
    const other = cellAt(grid, r.anchor);
    if (!other || other.row !== at.row || other.col !== at.col) return null;
  }
  return { grid, ...at };
}

class EmptyCell extends WidgetType {
  constructor(readonly cls: string) {
    super();
  }
  override eq(o: EmptyCell): boolean {
    return o.cls === this.cls;
  }
  override toDOM(): HTMLElement {
    const s = document.createElement('span');
    s.className = this.cls;
    s.textContent = '​';
    return s;
  }
}

class BreakWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }
  override toDOM(): HTMLElement {
    return document.createElement('br');
  }
}

const hide = Decoration.replace({});
const selectionMark = Decoration.mark({ class: 'cm-rich-cell-selection' });
const lineBreak = Decoration.replace({ widget: new BreakWidget() });
const BR = /<br\s*\/?>/gi;

/** Column weights (content widths, in characters) for the rows' shared template. */
function columnStyle(state: EditorState, g: Grid): string {
  const widths = Array.from({ length: g.cols }, (_, c) =>
    Math.min(
      40,
      Math.max(
        3,
        ...g.rows.map((r) => {
          const cell = r.cells[c];
          // Two more: the box's padding, so short columns don't wrap at once.
          return cell ? displayWidth(state.sliceDoc(cell.a, cell.b)) + 2 : 0;
        }),
      ),
    ),
  );
  const template = widths.map((w) => `minmax(2.5em, ${w}fr)`).join(' ');
  const max = widths.reduce((s, w) => s + w * 0.75 + 0.6, 0.5);
  return `grid-template-columns: ${template}; max-width: ${max.toFixed(1)}em`;
}

function cellClass(g: Grid, col: number, active: boolean, picked = false): string {
  const align = g.aligns[col] ?? 'none';
  return `cm-rich-cell${align === 'none' ? '' : ` cm-rich-align-${align}`}${active ? ' cm-rich-cell-active' : ''}${active && picked ? ' cm-rich-cell-picked' : ''}`;
}

function gridDecorations(state: EditorState, act: Active, picked: boolean): DecorationSet {
  const g = act.grid;
  const out: Range<Decoration>[] = [];
  const style = columnStyle(state, g);
  g.rows.forEach((row, r) => {
    const classes = ['cm-rich-grow'];
    if (r === 0) classes.push('cm-rich-ghead');
    else if (r % 2 === 0) classes.push('cm-rich-geven');
    if (r === g.rows.length - 1) classes.push('cm-rich-glast');
    out.push(Decoration.line({ class: classes.join(' '), attributes: { style } }).range(row.from));
    const cells = shown(g, r);
    let prev = row.from;
    cells.forEach((c, i) => {
      const active = r === act.row && i === act.col;
      if (c.from > prev) out.push(hide.range(prev, c.from));
      // One leading space stays (part of the box's padding): typing the first
      // character of an empty cell never changes what is hidden (IME).
      const lead = c.empty ? c.from : Math.max(c.from, c.a - 1);
      if (lead > c.from) out.push(hide.range(c.from, lead));
      // The edited cell shows its trailing spaces (typed ones too).
      const end = active ? c.to : c.empty ? Math.min(c.from + 1, c.to) : c.b;
      if (end < c.to) out.push(hide.range(end, c.to));
      const cls = cellClass(g, i, active, picked);
      if (lead < end) {
        const attributes: Record<string, string> = {};
        if (active) attributes['aria-label'] = `Table cell, row ${r + 1}, column ${i + 1}`;
        // Inclusive: a widget replacing the cell's first / last characters
        // (an emoji `:+1:`) stays inside the box, not out of the grid's flow.
        out.push(Decoration.mark({ class: cls, attributes, inclusive: true }).range(lead, end));
      } else out.push(Decoration.widget({ widget: new EmptyCell(cls), side: 1 }).range(c.from));
      if (!active && !c.empty) {
        const text = state.sliceDoc(c.a, c.b);
        for (const m of text.matchAll(BR))
          out.push(lineBreak.range(c.a + m.index, c.a + m.index + m[0].length));
      }
      prev = c.to;
    });
    if (row.to > prev) out.push(hide.range(prev, row.to));
    // A ragged row: the missing cells as empty boxes.
    for (let i = cells.length; i < g.cols; i++)
      out.push(
        Decoration.widget({
          widget: new EmptyCell(`${cellClass(g, i, false)} cm-rich-cell-missing`),
          side: 1,
        }).range(row.to),
      );
    // The delimiter row, with the line break before it.
    if (r === 0) out.push(hide.range(row.to, g.delim.to));
  });
  // A selection in the cell: drawn as a mark (the selection layer assumes
  // flowing lines and is hidden over a grid, `cm-rich-grid-on`). A picked
  // cell is drawn selected as a whole instead.
  const sel = state.selection.main;
  if (!sel.empty && !picked) out.push(selectionMark.range(sel.from, sel.to));
  return Decoration.set(out, true);
}

function build(
  state: EditorState,
  source: number | null,
  pick: boolean,
  prev: GridValue | null,
  docChanged: boolean,
): GridValue {
  const active = activeOf(state, source);
  const picked = pick && active !== null;
  const { from, to } = state.selection.main;
  const key = active
    ? `${active.grid.from}:${active.row}:${active.col}:${from}-${to}${picked ? ':p' : ''}`
    : '';
  if (prev && !docChanged && prev.key === key) return { ...prev, active, source, picked };
  return {
    active,
    source,
    picked,
    key,
    deco: active ? gridDecorations(state, active, picked) : Decoration.none,
  };
}

/** Picks (`true`) the active cell, or drops the pick; any other selection move or edit drops it. */
export const pickCell = StateEffect.define<boolean>();

/** The active grid of a state and its decorations (lowest precedence: cells wrap inline marks). */
export const gridField = StateField.define<GridValue>({
  create: (state) => build(state, null, false, null, true),
  update(value, tr) {
    let source = value.source === null ? null : tr.changes.mapPos(value.source);
    let picked = tr.docChanged || tr.selection ? false : value.picked;
    for (const e of tr.effects) {
      if (e.is(tableAsSource)) source = e.value;
      if (e.is(pickCell)) picked = e.value;
    }
    if (source !== null) {
      const b = tableBounds(tr.state, source, false);
      const head = tr.state.selection.main.head;
      if (!b || b.from !== source || head < b.from || head > b.to) source = null;
    }
    if (!tr.docChanged && !tr.selection && source === value.source && picked === value.picked)
      return value;
    return build(tr.state, source, picked, value, tr.docChanged);
  },
  provide: (f) => Prec.lowest(EditorView.decorations.from(f, (v) => v.deco)),
});

/** The active grid's table start (`decorate.ts` renders its cells inline), or `undefined`. */
export function activeGridFrom(state: EditorState): number | undefined {
  return state.field(gridField, false)?.active?.grid.from;
}

function activeIn(state: EditorState): Active | null {
  return state.field(gridField, false)?.active ?? null;
}

/** The active cell is picked (selected as a whole, `Esc`). */
export function pickedIn(state: EditorState): boolean {
  return state.field(gridField, false)?.picked ?? false;
}

// --- Filters -------------------------------------------------------------------

/** Escapes a cell's text: unescaped pipes → `\|`, line breaks → `<br>`. */
export function escapeCell(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (c === '\\' && i + 1 < text.length) {
      out += c + text.charAt(i + 1);
      i++;
    } else if (c === '|') out += '\\|';
    else if (c === '\r' && text.charAt(i + 1) === '\n') continue;
    else if (c === '\n' || c === '\r') out += '<br>';
    else out += c;
  }
  return out;
}

/** Selection moves: the caret into a cell's content; at a cell's end, drawn there (not past the pipe). */
const clamp = EditorState.transactionFilter.of((tr) => {
  if (tr.docChanged || !tr.selection) return tr;
  const sel = tr.selection;
  if (sel.ranges.length !== 1 || !sel.main.empty) return tr;
  const v = tr.startState.field(gridField, false);
  if (!v) return tr;
  let source = v.source;
  for (const e of tr.effects) if (e.is(tableAsSource)) source = e.value;
  const pos = sel.main.head;
  if (!tr.startState.doc.lineAt(pos).text.includes('|') && !v.active) return tr;
  const g = gridAt(tr.startState, pos);
  if (!g || g.from === source) return tr;
  const old = tr.startState.selection.main;
  const next = clampPos(
    g,
    pos,
    tr.isUserEvent('select.pointer') || !old.empty ? undefined : old.head,
  );
  const at = cellAt(g, next);
  const end = at ? shown(g, at.row)[at.col]?.to === next : false;
  if (next === pos && (!end || sel.main.assoc < 0)) return tr;
  return [
    tr,
    {
      // A range alone would be read as `{ anchor, head }`, losing its side.
      selection: EditorSelection.create([EditorSelection.cursor(next, end ? -1 : 1)]),
      scrollIntoView: tr.scrollIntoView,
      sequential: true,
    },
  ];
});

/** Edits in a cell: deletions stay inside it, pasted text is escaped. */
const cellEdits = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged) return tr;
  const act = activeIn(tr.startState);
  if (!act) return tr;
  const cell = shown(act.grid, act.row)[act.col];
  if (!cell) return tr;
  if (tr.isUserEvent('delete')) {
    let from = Infinity;
    let to = -1;
    tr.changes.iterChangedRanges((fa, ta) => {
      from = Math.min(from, fa);
      to = Math.max(to, ta);
    });
    if (from >= cell.from && to <= cell.to) return tr;
    const f = Math.max(from, cell.from);
    const t = Math.min(to, cell.to);
    if (f >= t) return [];
    return {
      changes: { from: f, to: t },
      selection: EditorSelection.cursor(f),
      userEvent: 'delete',
      scrollIntoView: true,
    };
  }
  if (tr.isUserEvent('input.paste')) {
    const changes: { from: number; to: number; insert: string }[] = [];
    let changed = false;
    let end = 0;
    tr.changes.iterChanges((fa, ta, fb, _tb, ins) => {
      const text = ins.toString();
      const insert = escapeCell(text);
      if (insert !== text) changed = true;
      changes.push({ from: fa, to: ta, insert });
      end = fb + insert.length;
    });
    if (!changed) return tr;
    return {
      changes,
      selection: EditorSelection.cursor(end),
      userEvent: 'input.paste',
      scrollIntoView: true,
    };
  }
  return tr;
});

/** `|` typed in a cell is written `\|` (it would split the cell). */
const pipeInput = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== '|' || view.composing || !activeIn(view.state)) return false;
  view.dispatch({
    changes: { from, to, insert: '\\|' },
    selection: EditorSelection.cursor(from + 2),
    userEvent: 'input.type',
    scrollIntoView: true,
  });
  return true;
});

// --- Keys ------------------------------------------------------------------------

export interface Target {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

/** The active grid when a grid key applies (completion and snippet fields come first). */
function keyGrid(t: Target): Active | null {
  if (completionStatus(t.state) === 'active') return null;
  return activeIn(t.state);
}

function go(t: Target, spec: TransactionSpec): true {
  t.dispatch(t.state.update({ scrollIntoView: true, userEvent: 'select', ...spec }));
  return true;
}

function cellOf(act: Active, row = act.row, col = act.col): GridCell | undefined {
  const cells = shown(act.grid, row);
  return cells[Math.min(col, cells.length - 1)];
}

/** Out of the table: the end of the line above. */
function leaveBefore(t: Target, g: Grid): boolean {
  if (g.from === 0) return true;
  return go(t, { selection: EditorSelection.cursor(g.from - 1) });
}

/** Out of the table: the start of the line below (a new line at the document's end). */
function leaveAfter(t: Target, g: Grid): boolean {
  if (g.to < t.state.doc.length) return go(t, { selection: EditorSelection.cursor(g.to + 1) });
  if (t.state.readOnly) return true;
  t.dispatch(
    t.state.update({
      changes: { from: g.to, insert: t.state.lineBreak },
      selection: EditorSelection.cursor(g.to + 1),
      scrollIntoView: true,
      userEvent: 'input',
    }),
  );
  return true;
}

/** The content of cell (`row`, `col`) selected; picked if the current one is. */
function selectCell(t: Target, act: Active, row: number, col: number): true {
  const cell = cellOf(act, row, col) as GridCell;
  const pick = pickedIn(t.state);
  return go(t, {
    selection: EditorSelection.range(cell.a, cell.b),
    effects: pick ? pickCell.of(true) : [],
  });
}

/** `Tab`: the next cell's content selected; after the last cell, a new row (formatted). */
export function gridTab(t: Target): boolean {
  const act = keyGrid(t);
  if (!act || hasNextSnippetField(t.state)) return false;
  const cells = order(act.grid);
  const i = cells.findIndex(([r, c]) => r === act.row && c === act.col);
  const next = cells[i + 1];
  if (!next) return !t.state.readOnly && nextCell(t);
  return selectCell(t, act, ...next);
}

/** `Shift+Tab`: the previous cell's content selected (stays in the first cell). */
export function gridShiftTab(t: Target): boolean {
  const act = keyGrid(t);
  if (!act || hasPrevSnippetField(t.state)) return false;
  const cells = order(act.grid);
  const i = cells.findIndex(([r, c]) => r === act.row && c === act.col);
  const prev = cells[i - 1];
  if (!prev) return true;
  return selectCell(t, act, ...prev);
}

/** Arrows on a picked cell: the neighbour cell picked; out past the first / last row, rows' ends stop. */
function pickedMove(t: Target, act: Active, dRow: number, dCol: number): boolean {
  const g = act.grid;
  const row = act.row + dRow;
  if (row < 0) return leaveBefore(t, g);
  if (row >= g.rows.length) return leaveAfter(t, g);
  const col = act.col + dCol;
  if (col < 0 || col >= shown(g, row).length) return true;
  return selectCell(t, act, row, col);
}

/** `Enter`: the cell below; in the last row, a new row (formatted). On a picked cell: edit it. */
export function gridEnter(t: Target): boolean {
  const act = keyGrid(t);
  if (!act) return false;
  if (pickedIn(t.state)) return go(t, { selection: EditorSelection.cursor(cellOf(act)?.b ?? 0) });
  const g = act.grid;
  if (act.row === g.rows.length - 1) {
    if (t.state.readOnly) return true;
    return insertRow('below', cellOf(act)?.a)(t);
  }
  const cell = cellOf(act, act.row + 1) as GridCell;
  return go(t, { selection: EditorSelection.cursor(cell.b) });
}

/** `Shift+Enter`: a `<br>` (a line break in the cell). */
export function gridBreak(t: Target): boolean {
  const act = keyGrid(t);
  if (!act || t.state.readOnly) return false;
  const { from, to } = t.state.selection.main;
  t.dispatch(
    t.state.update({
      changes: { from, to, insert: '<br>' },
      selection: EditorSelection.cursor(from + 4),
      scrollIntoView: true,
      userEvent: 'input.type',
    }),
  );
  return true;
}

/** `↑` / `↓`: the cell above / below (same offset in its content), out past the first / last row. */
export function gridVertical(t: Target, down: boolean): boolean {
  const act = keyGrid(t);
  if (!act) return false;
  if (pickedIn(t.state)) return pickedMove(t, act, down ? 1 : -1, 0);
  const g = act.grid;
  const range = t.state.selection.main;
  const here = cellOf(act) as GridCell;
  // Wrapped text in the cell: move inside it first.
  if (t instanceof EditorView && range.empty) {
    const moved = t.moveVertically(range, down);
    if (moved.head !== range.head && moved.head >= here.from && moved.head <= here.to) return false;
  }
  const row = act.row + (down ? 1 : -1);
  if (row < 0) return leaveBefore(t, g);
  if (row >= g.rows.length) return leaveAfter(t, g);
  const cell = cellOf(act, row) as GridCell;
  const offset = Math.max(0, range.head - here.a);
  return go(t, { selection: EditorSelection.cursor(Math.min(cell.a + offset, cell.b)) });
}

/** `←` / `→` at a cell's edge: the neighbouring cell, out past the first / last one. */
export function gridHorizontal(t: Target, forward: boolean): boolean {
  const act = keyGrid(t);
  if (!act) return false;
  if (pickedIn(t.state)) return pickedMove(t, act, 0, forward ? 1 : -1);
  const range = t.state.selection.main;
  if (!range.empty) return false;
  const here = cellOf(act) as GridCell;
  if (forward ? range.head < here.b : range.head > here.a) return false;
  const cells = order(act.grid);
  const i = cells.findIndex(([r, c]) => r === act.row && c === act.col);
  const to = cells[i + (forward ? 1 : -1)];
  if (!to) return forward ? leaveAfter(t, act.grid) : leaveBefore(t, act.grid);
  const cell = cellOf(act, ...to) as GridCell;
  return go(t, { selection: EditorSelection.cursor(forward ? cell.a : cell.b) });
}

/** `Esc`: the whole cell picked; on a picked cell, out of the table (the cursor after it). */
export function gridEscape(t: Target): boolean {
  const act = keyGrid(t);
  if (!act) return false;
  if (pickedIn(t.state)) return leaveAfter(t, act.grid);
  const cell = cellOf(act) as GridCell;
  return go(t, { selection: EditorSelection.range(cell.a, cell.b), effects: pickCell.of(true) });
}

/** Select All in a cell: its content first, then (already selected) the document. */
export function cellScope(state: EditorState): { from: number; to: number } | null {
  const act = activeIn(state);
  const cell = act && cellOf(act);
  if (!cell) return null;
  const { from, to } = state.selection.main;
  return from === cell.a && to === cell.b ? null : { from: cell.a, to: cell.b };
}

/** `Mod+Enter`: the whole table as source until the selection leaves it. */
export function gridSource(t: Target): boolean {
  const act = keyGrid(t);
  if (!act) return false;
  t.dispatch(t.state.update({ effects: tableAsSource.of(act.grid.from) }));
  return true;
}

/** `Backspace` / `Delete` at a cell's edge: nothing (they would delete a pipe). */
function edgeDelete(t: Target, forward: boolean): boolean {
  const act = keyGrid(t);
  if (!act) return false;
  const range = t.state.selection.main;
  if (!range.empty) return false;
  const here = cellOf(act) as GridCell;
  return forward ? range.head >= here.b : range.head <= here.a;
}

const gridKeys = Prec.highest(
  keymap.of([
    { key: 'Tab', run: gridTab },
    { key: 'Shift-Tab', run: gridShiftTab },
    { key: 'Enter', run: gridEnter },
    { key: 'Shift-Enter', run: gridBreak },
    { key: 'Mod-Enter', run: gridSource },
    { key: 'ArrowUp', run: (v) => gridVertical(v, false) },
    { key: 'ArrowDown', run: (v) => gridVertical(v, true) },
    { key: 'ArrowLeft', run: (v) => gridHorizontal(v, false) },
    { key: 'ArrowRight', run: (v) => gridHorizontal(v, true) },
    { key: 'Escape', run: gridEscape },
    { key: 'Backspace', run: (v) => edgeDelete(v, false) },
    { key: 'Delete', run: (v) => edgeDelete(v, true) },
  ]),
);

// --- Pointer ---------------------------------------------------------------------

/** `pos` kept in cell (`row`, `col`): its content's nearest end when it fell outside. */
export function posInCell(g: Grid, row: number, col: number, pos: number | null): number | null {
  const cells = shown(g, row);
  const cell = cells[Math.min(col, cells.length - 1)];
  if (!cell) return pos;
  if (pos === null) return cell.b;
  return Math.min(Math.max(pos, cell.a), cell.b);
}

/** The browser's caret hit test at (`x`, `y`) when it falls inside `box`, as a document position. */
function caretIn(view: EditorView, box: Element, x: number, y: number): number | null {
  const doc = view.dom.ownerDocument;
  let node: Node | null = null;
  let offset = 0;
  if ('caretPositionFromPoint' in doc) {
    const c = doc.caretPositionFromPoint(x, y);
    if (c) ({ offsetNode: node, offset } = c);
  } else {
    const r = (doc as Document).caretRangeFromPoint(x, y);
    if (r) ({ startContainer: node, startOffset: offset } = r);
  }
  if (!node || !box.contains(node)) return null;
  try {
    return view.posAtDOM(node, offset);
  } catch {
    return null;
  }
}

/**
 * The document position for a pointer event. Over the drawn active grid,
 * CodeMirror's own hit test doesn't follow the cells' layout (it returned
 * the next cell's start, or the document's end): the browser's caret hit
 * test inside the cell box under the pointer, kept in that cell.
 */
function pointerPos(view: EditorView, e: MouseEvent): number | null {
  const act = activeIn(view.state);
  const hit = act ? view.dom.ownerDocument.elementFromPoint(e.clientX, e.clientY) : null;
  const box = hit?.closest('.cm-rich-cell');
  const line = box?.parentElement;
  if (!act || !box || !line?.classList.contains('cm-rich-grow'))
    return view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
  const at = view.state.doc.lineAt(view.posAtDOM(line)).from;
  const row = act.grid.rows.findIndex((r) => r.from === at);
  const col = [...line.querySelectorAll(':scope > .cm-rich-cell')].indexOf(box);
  const pos = caretIn(view, box, e.clientX, e.clientY);
  if (row < 0 || col < 0) return pos ?? view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
  return posInCell(act.grid, row, col, pos);
}

/** Plain clicks and drags over the active grid go through `pointerPos`. */
const gridMouse = EditorView.mouseSelectionStyle.of((view, start) => {
  if (start.button !== 0 || start.detail > 1 || !activeIn(view.state)) return null;
  if (!(start.target instanceof Element) || !start.target.closest('.cm-rich-grow')) return null;
  let anchor = pointerPos(view, start);
  if (anchor === null) return null;
  let first = view.state.selection;
  const style: MouseSelectionStyle = {
    get(cur, extend, multiple) {
      const head = pointerPos(view, cur) ?? anchor ?? 0;
      if (multiple) return first.addRange(EditorSelection.range(anchor ?? head, head));
      return EditorSelection.single(extend ? first.main.anchor : (anchor ?? head), head);
    },
    update(u) {
      if (!u.docChanged) return;
      first = first.map(u.changes);
      if (anchor !== null) anchor = u.changes.mapPos(anchor);
    },
  };
  return style;
});

// --- Structure (hover controls) ------------------------------------------------

/** A position in the cell (`row`, `col`) of the active grid, for `md-table.ts`'s operations. */
function posOf(state: EditorState, row: number, col: number): number | null {
  const act = activeIn(state);
  if (!act) return null;
  const cells = shown(act.grid, row);
  return cells[Math.min(col, cells.length - 1)]?.a ?? null;
}

type Op =
  | { kind: 'row'; where: 'above' | 'below'; row: number }
  | { kind: 'col'; where: 'left' | 'right'; col: number }
  | { kind: 'deleteRow'; row: number }
  | { kind: 'deleteCol'; col: number }
  | { kind: 'align'; col: number; align: Align };

/** Runs a structural operation on the active grid (formatted, one undo step). */
export function gridOp(t: Target, op: Op): boolean {
  if (t.state.readOnly) return false;
  const row = 'row' in op ? op.row : 0;
  const col = 'col' in op ? op.col : 0;
  const at = posOf(t.state, row, col);
  if (at === null) return false;
  switch (op.kind) {
    case 'row':
      return insertRow(op.where, at)(t);
    case 'col':
      return insertColumn(op.where, at)(t);
    case 'deleteRow':
      return deleteRowAt(at)(t);
    case 'deleteCol':
      return deleteColumnAt(at)(t);
    case 'align':
      return setAlignment(op.align, at)(t);
  }
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Layout {
  rows: (Box & { row: number })[];
  cols: Box[];
  cols0: number;
  bodyRows: number;
  aligns: Align[];
}

function button(label: string, text: string, cls: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = text;
  b.setAttribute('aria-label', label);
  b.title = label;
  b.tabIndex = -1;
  // Focus and the cursor stay in the editor.
  b.addEventListener('mousedown', (e) => e.preventDefault());
  return b;
}

/** The `+` and handle controls over the active grid, and their menus. */
const gridUi = ViewPlugin.fromClass(
  class {
    readonly dom: HTMLElement;
    menu: HTMLElement | null = null;
    private readonly onScroll = (): void => this.place();
    private readonly onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || !this.menu) return;
      e.preventDefault();
      e.stopPropagation();
      this.closeMenu();
    };
    private readonly onDown = (e: MouseEvent): void => {
      if (this.menu && !(e.target instanceof Node && this.menu.contains(e.target)))
        this.closeMenu();
    };

    constructor(readonly view: EditorView) {
      this.dom = document.createElement('div');
      this.dom.className = 'cm-rich-grid-ui';
      view.dom.append(this.dom);
      view.scrollDOM.addEventListener('scroll', this.onScroll);
      window.addEventListener('keydown', this.onKey, true);
      window.addEventListener('mousedown', this.onDown, true);
      this.place();
    }

    update(u: ViewUpdate): void {
      const before = u.startState.field(gridField, false);
      const after = u.state.field(gridField, false);
      if (before?.key !== after?.key) this.closeMenu();
      if (u.docChanged || u.geometryChanged || u.viewportChanged || before !== after) this.place();
    }

    place(): void {
      this.view.requestMeasure({
        key: this,
        read: (view) => this.measure(view),
        write: (layout) => this.draw(layout),
      });
    }

    measure(view: EditorView): Layout | null {
      const act = activeIn(view.state);
      if (!act || !view.hasFocus) return null;
      const base = view.dom.getBoundingClientRect();
      const rel = (r: DOMRect): Box => ({
        left: r.left - base.left,
        top: r.top - base.top,
        right: r.right - base.left,
        bottom: r.bottom - base.top,
      });
      const rows: (Box & { row: number })[] = [];
      let cols: Box[] = [];
      // The drawn row lines (a row's start is hidden: `domAtPos` can't find its line).
      for (const line of view.contentDOM.querySelectorAll<HTMLElement>('.cm-line.cm-rich-grow')) {
        const at = view.state.doc.lineAt(view.posAtDOM(line)).from;
        const r = act.grid.rows.findIndex((row) => row.from === at);
        if (r < 0) continue;
        rows.push({ ...rel(line.getBoundingClientRect()), row: r });
        if (!cols.length)
          cols = [...line.querySelectorAll(':scope > .cm-rich-cell')].map((c) =>
            rel(c.getBoundingClientRect()),
          );
      }
      if (!rows.length || !cols.length) return null;
      return {
        rows,
        cols,
        cols0: act.grid.cols,
        bodyRows: act.grid.rows.length - 1,
        aligns: act.grid.aligns,
      };
    }

    draw(l: Layout | null): void {
      this.dom.replaceChildren();
      if (this.menu) this.dom.append(this.menu);
      if (!l) {
        this.closeMenu();
        return;
      }
      const at = (el: HTMLElement, x: number, y: number): void => {
        el.style.left = `${Math.max(0, x)}px`;
        el.style.top = `${y}px`;
        this.dom.append(el);
      };
      const first = l.rows[0] as Box;
      const left = Math.min(first.left, l.cols[0]?.left ?? first.left);
      const top = Math.min(...l.rows.map((r) => r.top));
      // Rows: a handle in the left margin, a `+` on the line under each row.
      for (const r of l.rows) {
        const handle = button(`Row ${r.row + 1} actions`, '⋮', 'cm-rich-grid-handle');
        handle.addEventListener('click', () => this.rowMenu(handle, r.row, l));
        at(handle, left - 18, (r.top + r.bottom) / 2 - 9);
        const plus = button(
          r.row === 0 ? 'Insert row below the header' : `Insert row below row ${r.row + 1}`,
          '+',
          'cm-rich-grid-plus',
        );
        plus.addEventListener('click', () => this.run({ kind: 'row', where: 'below', row: r.row }));
        at(plus, left - 9, r.bottom - 7);
      }
      // Columns: a handle above each, a `+` on each border.
      l.cols.forEach((c, i) => {
        const handle = button(
          `Column ${i + 1} actions`,
          '⋯',
          'cm-rich-grid-handle cm-rich-grid-col',
        );
        handle.addEventListener('click', () => this.colMenu(handle, i, l));
        at(handle, (c.left + c.right) / 2 - 9, top - 16);
        const plus = button(`Insert column after column ${i + 1}`, '+', 'cm-rich-grid-plus');
        plus.addEventListener('click', () => this.run({ kind: 'col', where: 'right', col: i }));
        at(plus, c.right - 7, top - 7);
      });
      const before = button('Insert column before column 1', '+', 'cm-rich-grid-plus');
      before.addEventListener('click', () => this.run({ kind: 'col', where: 'left', col: 0 }));
      at(before, (l.cols[0]?.left ?? left) - 7, top - 7);
    }

    run(op: Op): void {
      this.closeMenu();
      gridOp(this.view, op);
      this.view.focus();
    }

    openMenu(anchor: HTMLElement, items: [string, Op | null, boolean?][]): void {
      this.closeMenu();
      const menu = document.createElement('div');
      menu.className = 'cm-rich-grid-menu';
      menu.setAttribute('role', 'menu');
      for (const [label, op, checked] of items) {
        if (!op) {
          const sep = document.createElement('div');
          sep.className = 'cm-rich-grid-sep';
          menu.append(sep);
          continue;
        }
        const b = button(label, `${checked ? '✓ ' : ''}${label}`, 'cm-rich-grid-item');
        b.setAttribute('role', 'menuitem');
        b.addEventListener('click', () => this.run(op));
        menu.append(b);
      }
      menu.style.left = anchor.style.left;
      menu.style.top = `${parseFloat(anchor.style.top) + 20}px`;
      this.menu = menu;
      this.dom.append(menu);
    }

    rowMenu(anchor: HTMLElement, row: number, l: Layout): void {
      const items: [string, Op | null][] = [];
      if (row > 0) items.push(['Insert row above', { kind: 'row', where: 'above', row }]);
      items.push(['Insert row below', { kind: 'row', where: 'below', row }]);
      if (row > 0 && l.bodyRows > 0) {
        items.push(['', null]);
        items.push(['Delete row', { kind: 'deleteRow', row }]);
      }
      this.openMenu(anchor, items);
    }

    colMenu(anchor: HTMLElement, col: number, l: Layout): void {
      const current = l.aligns[col] ?? 'none';
      const items: [string, Op | null, boolean?][] = [
        ['Insert column left', { kind: 'col', where: 'left', col }],
        ['Insert column right', { kind: 'col', where: 'right', col }],
      ];
      if (l.cols0 > 1) items.push(['Delete column', { kind: 'deleteCol', col }]);
      items.push(['', null]);
      for (const a of ['left', 'center', 'right', 'none'] as const)
        items.push([
          a === 'none' ? 'No alignment' : `Align ${a}`,
          { kind: 'align', col, align: a },
          current === a,
        ]);
      this.openMenu(anchor, items);
    }

    closeMenu(): void {
      this.menu?.remove();
      this.menu = null;
    }

    destroy(): void {
      this.view.scrollDOM.removeEventListener('scroll', this.onScroll);
      window.removeEventListener('keydown', this.onKey, true);
      window.removeEventListener('mousedown', this.onDown, true);
      this.dom.remove();
    }
  },
);

/** The cursor position for a click on the drawn table's cell (`row`: 0 = header). */
export function cellPosition(
  state: EditorState,
  tableAt: number,
  row: number,
  col: number,
): number | null {
  const g = gridAt(state, tableAt, true);
  const cells = g ? shown(g, row) : [];
  const cell = cells[Math.min(col, cells.length - 1)];
  return cell ? cell.b : null;
}

/** The grid extension of the Rich view. */
export function richGrid(): Extension {
  return [
    gridField,
    EditorView.editorAttributes.compute([gridField], (state) =>
      activeIn(state)
        ? { class: pickedIn(state) ? 'cm-rich-grid-on cm-rich-grid-picked' : 'cm-rich-grid-on' }
        : ({} as Record<string, string>),
    ),
    selectAllScope.of(cellScope),
    gridMouse,
    clamp,
    cellEdits,
    pipeInput,
    gridKeys,
    gridUi,
  ];
}
