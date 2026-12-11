/**
 * Table rows, columns and alignment (EDITOR_SPEC §5.3, RICH_SPEC §6): the
 * palette's table commands (loaded on first use, `md-commands.ts`) and the
 * Rich grid's menus (its own chunk). Formatting, `Tab` / `Enter` and the
 * parser stay in `md-table.ts` (main chunk).
 */
import type { StateCommand } from '@codemirror/state';
import { type Align, applyTable, emptyRow, tableAtCursor } from './md-table';

/** Palette: a row above / below the cursor's (never above the header). */
export function insertRow(where: 'above' | 'below', pos?: number): StateCommand {
  return ({ state, dispatch }) => {
    const at = tableAtCursor(state, pos);
    if (!at) return false;
    const { table: t, cell } = at;
    let index = cell.row <= 1 ? 0 : cell.row - 2 + (where === 'below' ? 1 : 0);
    if (cell.row <= 1 && where === 'above') index = 0;
    t.body.splice(index, 0, emptyRow(t));
    return applyTable(state, dispatch, t, { row: index + 2, col: cell.col });
  };
}

/** Palette: a column left / right of the cursor's. */
export function insertColumn(where: 'left' | 'right', pos?: number): StateCommand {
  return ({ state, dispatch }) => {
    const at = tableAtCursor(state, pos);
    if (!at) return false;
    const { table: t, cell } = at;
    const i = cell.col + (where === 'right' ? 1 : 0);
    t.header.splice(i, 0, '');
    t.aligns.splice(i, 0, 'none');
    for (const row of t.body) if (row.length >= i) row.splice(i, 0, '');
    return applyTable(state, dispatch, t, { row: cell.row === 1 ? 0 : cell.row, col: i });
  };
}

/** Palette: deletes the cursor's (or `pos`'s) body row (the header stays). */
export function deleteRowAt(pos?: number): StateCommand {
  return ({ state, dispatch }) => {
    const at = tableAtCursor(state, pos);
    if (!at || at.cell.row < 2) return false;
    const { table: t, cell } = at;
    t.body.splice(cell.row - 2, 1);
    const row = Math.min(cell.row, t.body.length + 1);
    return applyTable(state, dispatch, t, { row: row < 2 ? 0 : row, col: cell.col });
  };
}

export const deleteRow: StateCommand = deleteRowAt();

/** Palette: deletes the cursor's (or `pos`'s) column (a table keeps one). */
export function deleteColumnAt(pos?: number): StateCommand {
  return ({ state, dispatch }) => {
    const at = tableAtCursor(state, pos);
    if (!at || at.table.header.length < 2) return false;
    const { table: t, cell } = at;
    t.header.splice(cell.col, 1);
    t.aligns.splice(cell.col, 1);
    for (const row of t.body) row.splice(cell.col, 1);
    const col = Math.min(cell.col, t.header.length - 1);
    return applyTable(state, dispatch, t, { row: cell.row === 1 ? 0 : cell.row, col });
  };
}

export const deleteColumn: StateCommand = deleteColumnAt();

/** Palette: the cursor's (or `pos`'s) column aligned left / center / right / none (Rich §6). */
export function setAlignment(align: Align, pos?: number): StateCommand {
  return ({ state, dispatch }) => {
    const at = tableAtCursor(state, pos);
    if (!at) return false;
    const { table: t, cell } = at;
    t.aligns[cell.col] = align;
    return applyTable(state, dispatch, t, {
      row: cell.row === 1 ? 0 : cell.row,
      col: cell.col,
      inner: cell.row === 1 ? 0 : cell.inner,
    });
  };
}
