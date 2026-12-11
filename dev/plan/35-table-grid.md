# 35 — Table grid editing

> Brief for one Claude Code session (may need two). Run with: *"Implement `dev/plan/35-table-grid.md`"*. **Skipped** (grid → Rich §11) if the spike (32) said cell editing can't be made reliable.

## Goal

In Rich, a table is edited as a grid: click or arrow into a cell and edit that cell in place, move between cells with `Tab` / `Enter` / arrows, add and remove rows and columns from the grid. Every edit is a normal transaction on the markdown source, so undo, dirty state and autosave work unchanged. Stage 2 of Rich §6.

## Read first

- `dev/spec/RICH_SPEC.md` §6 (all), §4 (reveal rule, used inside a cell), §10 (accessibility: a real `table` with header cells)
- `dev/spec/EDITOR_SPEC.md` §5.3 (table commands, format table, `Tab` precedence)
- Earlier decisions: **32** (cell editing approach chosen: nested field or "cursor in the hidden source, grid redrawn"), **34** (table widget, block matching), **20** (cells split like comrak, every unescaped `|`; format table, alignment, widths; `Tab` command precedence), **18** (undo depth, grouping)
- Code: `app/src/md-table.ts` (parse / format / row and column ops), `edit-commands.ts` (`Tab` / `Shift+Tab`), the Rich table widget from 34, `palette.ts`

## Scope

- In:
  - **Cell editing** with the approach decided in 32: the clicked / entered cell edits in place showing its markdown (inline reveal rule inside the cell), other cells stay rendered; single caret (a multi-cursor selection spanning cells or the table's edges shows the table as source).
  - **Keys in a cell**: `Tab` / `Shift+Tab` (next / previous, `Tab` in the last cell adds a row), `Enter` (cell below, adds a row in the last row), `↑` / `↓` (cell above / below, leave past the first / last row), `←` / `→` at cell edges (neighbour cell, leave past the first / last cell), `Esc` (leave, cursor after the table). `|` typed → `\|`; `Shift+Enter` → `<br>` (shown as a line break in the grid).
  - **Structure**: hover `+` between rows / columns inserts one; a row / column handle menu (insert before / after, delete, alignment left / center / right / none). Same operations as palette commands (existing table commands where they exist).
  - **Transactions**: cell edits change only that cell's text (typing grouped like normal typing in the undo history); structural operations also run "Format table".
  - **"Edit table as source"**: palette command and `Mod+Enter` in a cell reveal the whole table; leaving its lines brings the grid back.
  - **Unfaithful tables**: escaped pipes in code spans, ragged rows → still a grid, only changed cells written; a row that can't map to cells → the table falls back to source.
  - **Accessibility**: the grid is a real `<table>` with `<th>` header cells; the editing cell is labelled (row, column).
- Out: slash menu, visual baselines, docs (36); drag to reorder rows / columns, column resizing, sorting (not in Rich's first version).

## Acceptance criteria

- [ ] Click a cell in a 3 × 3 table, type: only that cell's source changes; `Mod+Z` undoes the typing burst in one step.
- [ ] `Tab` through all cells and past the last adds a row (source formatted); `Enter` in the last row adds a row; `Esc` leaves after the table.
- [ ] `|` in a cell writes `\|` and renders `|`; `Shift+Enter` writes `<br>`.
- [ ] Insert / delete row and column, change alignment from the handle menu and from the palette; each is one undo step and leaves the table formatted.
- [ ] `Mod+Enter` shows the table source; arrowing out brings the grid back.
- [ ] Japanese / accented input in a cell works (or the spike's fallback is in place and documented).
- [ ] A table with a code span holding `\|`, and a ragged table, edit as grids without rewriting untouched cells; an unmappable row shows source.
- [ ] `npm run ci:local` green.

## Tests

vitest on `EditorState`: cell ↔ source range mapping (escaped pipes, code spans, ragged rows, alignment row), each key's target cell, row / column insert / delete / alignment output (formatted), `|` escaping, `<br>` insertion, undo grouping (one step per typing burst, one per structural op), fallback to source for unmappable rows, multi-cursor → source.

## Owner check

- Build a table from the insert picker in Rich and fill it in with `Tab` / `Enter` only.
- Add and remove a column from the handle; change alignment; undo each.
- Edit a table with `|` and `<br>` content; check the source in the Editor (`Mod+2`) stays aligned.

## Notes and pitfalls

- The `Tab` command chain (20): in a Rich grid cell, cell navigation comes first, before completion accept? Decide and record (completion inside a cell is rare; keep completion first if it is open, as in the Editor).
- Formatting the whole table on each keystroke would move other cells' source and break undo grouping: only structural operations format.
- Keep cell edits inside the main `EditorState` history; a nested `EditorView` needs its transactions forwarded, not its own history.
- WebKit focus: a nested `contenteditable` inside a CodeMirror widget needs `ignoreEvent` returning true for its events, and the editor's selection must not steal focus back.

## Finish

- Behavior changed vs the spec → edit Rich §6 + one line in `dev/notes/DECISIONS.md`. Technical choice → `dev/notes/DECISIONS.md` only.
- Complete the **Owner check** section above with what wasn't checked; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log 1–2 lines, open follow-ups, next step (36).
- `npm run ci:local`, then commit on `feat/rich-view`: `feat(editor): table grid editing in rich (step 35)`. Don't push.
