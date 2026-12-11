/**
 * GFM tables in the source (EDITOR_SPEC §5.3): "Format table" aligns the
 * pipes and pads cells by display width (East Asian wide / fullwidth and
 * emoji = 2, combining marks = 0), keeping the alignment row's colons and
 * escaped pipes; `Tab` / `Shift+Tab` walk the cells (formatting first, a new
 * row after the last cell), `Enter` at the end of the last row adds a row;
 * row / column insertion and deletion for the palette.
 *
 * Cells are split as the renderer does (GFM, comrak): on every pipe not
 * escaped with `\`, inside code spans too.
 */
import { isolateHistory } from '@codemirror/commands';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  type EditorState,
  type StateCommand,
  StateEffect,
} from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';

// --- Display width -----------------------------------------------------------

/** East Asian Wide / Fullwidth ranges (enough for CJK, Hangul, kana, fullwidth forms). */
const WIDE: [number, number][] = [
  [0x1100, 0x115f],
  [0x2e80, 0x303e],
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4cf],
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f300, 0x1f64f],
  [0x1f900, 0x1f9ff],
  [0x20000, 0x2fffd],
  [0x30000, 0x3fffd],
];

function isWide(cp: number): boolean {
  let lo = 0;
  let hi = WIDE.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = WIDE[mid] as [number, number];
    if (cp < r[0]) hi = mid - 1;
    else if (cp > r[1]) lo = mid + 1;
    else return true;
  }
  return false;
}

let segmenter: Intl.Segmenter | undefined;

function graphemes(s: string): string[] {
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  return Array.from(segmenter.segment(s), (x) => x.segment);
}

/** Columns a grapheme takes in a monospace font. */
function graphemeWidth(g: string): number {
  const cp = g.codePointAt(0) ?? 0;
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return 0;
  // Combining marks alone, zero-width spaces / joiners.
  if (/^[\p{M}\u200B-\u200F\u2060\uFEFF]+$/u.test(g)) return 0;
  if (/\p{Emoji_Presentation}|\uFE0F|\p{Regional_Indicator}/u.test(g)) return 2;
  return isWide(cp) ? 2 : 1;
}

/** Width of `s` in a monospace font (§5.3 table formatting). */
export function displayWidth(s: string): number {
  // ASCII fast path.
  if (/^[\x20-\x7e]*$/.test(s)) return s.length;
  let w = 0;
  for (const g of graphemes(s)) w += graphemeWidth(g);
  return w;
}

// --- Model -------------------------------------------------------------------

export type Align = 'none' | 'left' | 'center' | 'right';

export interface Table {
  /** Offsets of the table's first line start and last line end. */
  from: number;
  to: number;
  /** Quote markers / indentation in front of every line. */
  prefix: string;
  header: string[];
  aligns: Align[];
  body: string[][];
}

/** A table position: row 0 = header, 1 = alignment row, 2… = body. */
export interface Cell {
  row: number;
  col: number;
  /** Cursor offset in the cell's content (format keeps it). */
  inner?: number;
}

const PREFIX = /^(?:[ \t]*>[ \t]?)*[ \t]*/;

/** Cells of a row (pipes not escaped with `\` split, inside code spans too). */
export function splitRow(text: string): string[] {
  let s = text.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const out: string[] = [];
  let cell = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i);
    if (c === '\\' && i + 1 < s.length) {
      cell += c + s.charAt(i + 1);
      i++;
    } else if (c === '|') {
      out.push(cell.trim());
      cell = '';
    } else cell += c;
  }
  out.push(cell.trim());
  return out;
}

/**
 * The cell holding `offset` in a row's text (pipes before it), and the
 * offset within its trimmed content.
 */
function locate(text: string, offset: number): { col: number; inner: number } {
  const lead = /^\s*\|/.exec(text) ? 1 : 0;
  let pipes = 0;
  let start = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charAt(i) === '\\') i++;
    else if (text.charAt(i) === '|') {
      pipes++;
      start = i + 1;
    }
  }
  while (start < offset && /\s/.test(text.charAt(start))) start++;
  return { col: Math.max(0, pipes - lead), inner: Math.max(0, offset - start) };
}

export function parseAlign(cell: string): Align {
  const l = cell.startsWith(':');
  const r = cell.endsWith(':');
  return l && r ? 'center' : l ? 'left' : r ? 'right' : 'none';
}

function tableNode(state: EditorState, pos: number, ensure = true): SyntaxNode | null {
  const tree =
    (ensure && ensureSyntaxTree(state, Math.min(state.doc.length, pos + 5000), 100)) ||
    syntaxTree(state);
  for (const side of [-1, 1] as const)
    for (let n: SyntaxNode | null = tree.resolveInner(pos, side); n; n = n.parent)
      if (n.name === 'Table') return n;
  return null;
}

/**
 * The lines of the table holding `pos` (trailing blank lines left out), and
 * whether it is a top-level block (not in a list item or a quote).
 */
export function tableBounds(
  state: EditorState,
  pos: number,
  ensure = true,
): { from: number; to: number; top: boolean } | null {
  const node = tableNode(state, pos, ensure);
  if (!node) return null;
  const doc = state.doc;
  const first = doc.lineAt(node.from);
  let last = doc.lineAt(node.to);
  while (last.number > first.number && !last.text.trim()) last = doc.line(last.number - 1);
  return { from: first.from, to: last.to, top: node.parent?.name === 'Document' };
}

/** "Edit table as source" (Rich §6): the table starting at this offset shows its source. */
export const tableAsSource = StateEffect.define<number>({ map: (v, m) => m.mapPos(v) });

/** The table holding `pos`, parsed, with the cursor's cell; `null` outside a table. */
export function tableAt(state: EditorState, pos: number): { table: Table; cell: Cell } | null {
  const node = tableNode(state, pos);
  if (!node) return null;
  const doc = state.doc;
  const first = doc.lineAt(node.from);
  let last = doc.lineAt(node.to);
  while (last.number > first.number && !last.text.trim()) last = doc.line(last.number - 1);
  if (last.number < first.number + 1) return null;
  const prefix = PREFIX.exec(first.text)?.[0] ?? '';
  const rows: string[][] = [];
  let cell: Cell = { row: 0, col: 0 };
  for (let n = first.number; n <= last.number; n++) {
    const line = doc.line(n);
    const own = PREFIX.exec(line.text)?.[0].length ?? 0;
    const text = line.text.slice(own);
    rows.push(splitRow(text));
    if (pos >= line.from && pos <= line.to)
      cell = { row: n - first.number, ...locate(text, Math.max(0, pos - line.from - own)) };
  }
  const [header = [], delim = [], ...body] = rows;
  const aligns = header.map((_, i) => parseAlign(delim[i] ?? ''));
  return {
    table: { from: first.from, to: last.to, prefix, header, aligns, body },
    cell: { ...cell, col: Math.min(cell.col, Math.max(0, header.length - 1)) },
  };
}

// --- Formatting --------------------------------------------------------------

export interface Formatted {
  text: string;
  /** Content span of each cell, relative to the table start: `[row][col]`. */
  spans: [number, number][][];
}

function pad(text: string, width: number, align: Align): string {
  const gap = Math.max(0, width - displayWidth(text));
  if (align === 'right') return ' '.repeat(gap) + text;
  if (align === 'center') {
    const left = Math.floor(gap / 2);
    return ' '.repeat(left) + text + ' '.repeat(gap - left);
  }
  return text + ' '.repeat(gap);
}

function delimiter(width: number, align: Align): string {
  if (align === 'left') return `:${'-'.repeat(width - 1)}`;
  if (align === 'right') return `${'-'.repeat(width - 1)}:`;
  if (align === 'center') return `:${'-'.repeat(width - 2)}:`;
  return '-'.repeat(width);
}

/** The table's text with aligned pipes, and where each cell's content is. */
export function formatTable(t: Table): Formatted {
  const cols = t.header.length;
  const rows = [t.header, ...t.body];
  const widths: number[] = [];
  for (const row of rows)
    row.forEach((c, i) => (widths[i] = Math.max(widths[i] ?? 3, displayWidth(c))));
  const lines: string[] = [];
  const spans: [number, number][][] = [];
  let offset = 0;
  const emit = (cells: string[], aligns: (i: number) => Align, plain: boolean): void => {
    let line = `${t.prefix}|`;
    const span: [number, number][] = [];
    cells.forEach((c, i) => {
      const w = widths[i] ?? 3;
      const padded = plain ? c : pad(c, w, aligns(i));
      const lead = plain ? 0 : padded.length - padded.trimStart().length;
      const start = offset + line.length + 1 + (c ? lead : 0);
      span.push([start, start + c.length]);
      line += ` ${padded} |`;
    });
    lines.push(line);
    spans.push(span);
    offset += line.length + 1;
  };
  const fill = (row: string[]): string[] =>
    row.length >= cols ? row : [...row, ...Array<string>(cols - row.length).fill('')];
  emit(fill(t.header), (i) => t.aligns[i] ?? 'none', false);
  emit(
    t.aligns.map((a, i) => delimiter(widths[i] ?? 3, a)),
    () => 'none',
    true,
  );
  for (const row of t.body) emit(fill(row), (i) => t.aligns[i] ?? 'none', false);
  return { text: lines.join('\n'), spans };
}

/** Replaces the table with its formatted text and selects `target`'s content. */
function apply(
  state: EditorState,
  dispatch: (tr: ReturnType<EditorState['update']>) => void,
  t: Table,
  target: Cell | null,
): boolean {
  const f = formatTable(t);
  // Offsets count a line break as one character, whatever the file uses.
  const span = target ? f.spans[target.row]?.[target.col] : undefined;
  const changes =
    state.doc.sliceString(t.from, t.to) === f.text
      ? []
      : [{ from: t.from, to: t.to, insert: f.text }];
  dispatch(
    state.update({
      changes,
      selection: !span
        ? undefined
        : target?.inner !== undefined
          ? EditorSelection.cursor(t.from + Math.min(span[0] + target.inner, span[1]))
          : EditorSelection.range(t.from + span[0], t.from + span[1]),
      scrollIntoView: true,
      userEvent: 'input.format',
      // Its own undo step: typing right after it doesn't join it.
      annotations: isolateHistory.of('full'),
    }),
  );
  return true;
}

/** The table and cell at `at` (default: the single cursor's). */
function single(state: EditorState, at?: number): { table: Table; cell: Cell } | null {
  if (state.readOnly || (at === undefined && state.selection.ranges.length > 1)) return null;
  return tableAt(state, at ?? state.selection.main.head);
}

/** Palette "Format Table" (§5.3); the cursor stays in its cell. */
export const formatTableCommand: StateCommand = ({ state, dispatch }) => {
  const at = single(state);
  if (!at) return false;
  if (state.doc.sliceString(at.table.from, at.table.to) === formatTable(at.table).text) return true;
  const { row, col, inner } = at.cell;
  return apply(
    state,
    dispatch,
    at.table,
    row === 1 ? { row: 0, col, inner: 0 } : { row, col, inner },
  );
};

const emptyRow = (t: Table): string[] => t.header.map(() => '');

/** `Tab` in a table: format, then the next cell (a new row after the last one). */
export const nextCell: StateCommand = ({ state, dispatch }) => {
  const at = single(state);
  if (!at) return false;
  const { table: t, cell } = at;
  const cols = t.header.length;
  let row = cell.row === 1 ? 2 : cell.row;
  let col = cell.row === 1 ? 0 : cell.col + 1;
  if (col >= cols) {
    col = 0;
    row = row === 0 ? 2 : row + 1;
  }
  if (row - 2 >= t.body.length) t.body.push(emptyRow(t));
  return apply(state, dispatch, t, { row, col });
};

/** `Shift+Tab` in a table: format, then the previous cell. */
export const previousCell: StateCommand = ({ state, dispatch }) => {
  const at = single(state);
  if (!at) return false;
  const { table: t, cell } = at;
  let row = cell.row;
  let col = cell.col - 1;
  if (row === 1) {
    row = 0;
    col = t.header.length - 1;
  } else if (col < 0) {
    row = row === 2 ? 0 : row === 0 ? 0 : row - 1;
    col = row === 0 && cell.row === 0 ? 0 : t.header.length - 1;
  }
  return apply(state, dispatch, t, { row, col });
};

/** `Enter` at the end of the table's last row: a new row, cursor in its first cell. */
export const tableEnter: StateCommand = ({ state, dispatch }) => {
  const at = single(state);
  if (!at) return false;
  const { table: t } = at;
  const head = state.selection.main;
  if (!head.empty || head.head !== t.to) return false;
  if (state.doc.lineAt(t.to).number < state.doc.lineAt(t.from).number + 1) return false;
  t.body.push(emptyRow(t));
  return apply(state, dispatch, t, { row: t.body.length + 1, col: 0 });
};

// --- Rows and columns (palette) ---------------------------------------------

/** Palette: a row above / below the cursor's (never above the header). */
export function insertRow(where: 'above' | 'below', pos?: number): StateCommand {
  return ({ state, dispatch }) => {
    const at = single(state, pos);
    if (!at) return false;
    const { table: t, cell } = at;
    let index = cell.row <= 1 ? 0 : cell.row - 2 + (where === 'below' ? 1 : 0);
    if (cell.row <= 1 && where === 'above') index = 0;
    t.body.splice(index, 0, emptyRow(t));
    return apply(state, dispatch, t, { row: index + 2, col: cell.col });
  };
}

/** Palette: a column left / right of the cursor's. */
export function insertColumn(where: 'left' | 'right', pos?: number): StateCommand {
  return ({ state, dispatch }) => {
    const at = single(state, pos);
    if (!at) return false;
    const { table: t, cell } = at;
    const i = cell.col + (where === 'right' ? 1 : 0);
    t.header.splice(i, 0, '');
    t.aligns.splice(i, 0, 'none');
    for (const row of t.body) if (row.length >= i) row.splice(i, 0, '');
    return apply(state, dispatch, t, { row: cell.row === 1 ? 0 : cell.row, col: i });
  };
}

/** Palette: deletes the cursor's (or `pos`'s) body row (the header stays). */
export function deleteRowAt(pos?: number): StateCommand {
  return ({ state, dispatch }) => {
    const at = single(state, pos);
    if (!at || at.cell.row < 2) return false;
    const { table: t, cell } = at;
    t.body.splice(cell.row - 2, 1);
    const row = Math.min(cell.row, t.body.length + 1);
    return apply(state, dispatch, t, { row: row < 2 ? 0 : row, col: cell.col });
  };
}

export const deleteRow: StateCommand = deleteRowAt();

/** Palette: deletes the cursor's (or `pos`'s) column (a table keeps one). */
export function deleteColumnAt(pos?: number): StateCommand {
  return ({ state, dispatch }) => {
    const at = single(state, pos);
    if (!at || at.table.header.length < 2) return false;
    const { table: t, cell } = at;
    t.header.splice(cell.col, 1);
    t.aligns.splice(cell.col, 1);
    for (const row of t.body) row.splice(cell.col, 1);
    const col = Math.min(cell.col, t.header.length - 1);
    return apply(state, dispatch, t, { row: cell.row === 1 ? 0 : cell.row, col });
  };
}

export const deleteColumn: StateCommand = deleteColumnAt();

/** Palette: the cursor's (or `pos`'s) column aligned left / center / right / none (Rich §6). */
export function setAlignment(align: Align, pos?: number): StateCommand {
  return ({ state, dispatch }) => {
    const at = single(state, pos);
    if (!at) return false;
    const { table: t, cell } = at;
    t.aligns[cell.col] = align;
    return apply(state, dispatch, t, {
      row: cell.row === 1 ? 0 : cell.row,
      col: cell.col,
      inner: cell.row === 1 ? 0 : cell.inner,
    });
  };
}

/** Palette "Table: Edit as Source" (Rich §6): the whole table as markdown in Rich. */
export const editTableAsSource: StateCommand = ({ state, dispatch }) => {
  const b = tableBounds(state, state.selection.main.head);
  if (!b) return false;
  dispatch(state.update({ effects: tableAsSource.of(b.from) }));
  return true;
};

/** The cursor is in a table (Tab's precedence, palette `when`). */
export function inTable(state: EditorState): boolean {
  return tableNode(state, state.selection.main.head) !== null;
}
