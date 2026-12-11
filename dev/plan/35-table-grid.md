# 35 — Table grid editing

> Brief for one Claude Code session (may need two). Run with: *"Implement `dev/plan/35-table-grid.md`"*. Spike (32): go, with cells edited through the main selection (Rich §6).

## Goal

In Rich, a table is edited as a grid: click or arrow into a cell and edit that cell in place, move between cells with `Tab` / `Enter` / arrows, add and remove rows and columns from the grid. Every edit is a normal transaction on the markdown source, so undo, dirty state and autosave work unchanged. Stage 2 of Rich §6.

## Read first

- `dev/spec/RICH_SPEC.md` §6 (all), §4 (reveal rule, used inside a cell), §10 (accessibility: a real `table` with header cells)
- `dev/spec/EDITOR_SPEC.md` §5.3 (table commands, format table, `Tab` precedence)
- Earlier decisions: **32** (cells edited through the main selection: the source styled as a grid; nested `contenteditable` rejected), **34** (table widget, block matching), **20** (cells split like comrak, every unescaped `|`; format table, alignment, widths; `Tab` command precedence), **18** (undo depth, grouping)
- Code: `app/src/md-table.ts` (parse / format / row and column ops), `edit-commands.ts` (`Tab` / `Shift+Tab`), the Rich table widget from 34, `palette.ts`

## Scope

- In:
  - **Cell editing** as decided in 32: the table's source lines styled as a grid (pipes and delimiter row hidden, cells as boxes), the main caret and history edit the cell; the caret is clamped inside cells (never on a hidden `|`, drawn inside the cell box); the edited cell shows its markdown (inline reveal rule inside the cell), other cells stay rendered; single caret (a multi-cursor selection spanning cells or the table's edges shows the table as source).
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
- [ ] Accented input (dead keys) in a cell works (Japanese: owner check).
- [ ] A table with a code span holding `\|`, and a ragged table, edit as grids without rewriting untouched cells; an unmappable row shows source.
- [ ] `npm run ci:local` green.

## Tests

vitest on `EditorState`: cell ↔ source range mapping (escaped pipes, code spans, ragged rows, alignment row), each key's target cell, row / column insert / delete / alignment output (formatted), `|` escaping, `<br>` insertion, undo grouping (one step per typing burst, one per structural op), fallback to source for unmappable rows, multi-cursor → source.

## Owner check

- Build a table from the insert picker in Rich and fill it in with `Tab` / `Enter` only.
- Add and remove a column from the handle; change alignment; undo each.
- Edit a table with `|` and `<br>` content; check the source in the Editor (`Mod+2`) stays aligned (cell edits don't reformat: only `Tab` past the last cell, `Enter` in the last row and the handle / palette operations do).

Checked by Claude in the release app (scripted keys): grid layout (header, alignments, zebra rows, `<br>` as a line break, inline rendering in cells), `Tab` selecting the next cell, `Enter` adding a formatted row, `↑` / `↓`, `|` → `\|`, `Shift+Enter` → `<br>`, a selection inside a cell; the hover controls drawn at the right places. **Not checked by Claude** (synthetic mouse events didn't reach the window in this session):
- Click a cell of a drawn table: the cursor lands at the end of that cell.
- Hover the edited table: `+` between rows / columns and the `⋮` / `⋯` handles fade in; a handle opens its menu (`Esc` closes it); each item works and is one `Mod+Z`.
- Click in a cell's text (middle of a word): the caret lands there; a drag across two cells shows the table as source until the selection is back in one cell.
- Accented input (dead keys, e.g. `^` then `e`) and Japanese IME in a cell.
- `Mod+Enter` in a cell shows the table source; moving out and back brings the grid.
- Large tables: scroll with the cursor in a cell (column widths stay aligned between rows).

## Notes and pitfalls

- The `Tab` command chain (20): in a Rich grid cell, cell navigation comes first, before completion accept? Decide and record (completion inside a cell is rare; keep completion first if it is open, as in the Editor).
- Formatting the whole table on each keystroke would move other cells' source and break undo grouping: only structural operations format.
- Spike (32), prototype on `spike/rich` (`Rich Spike: Grid Source Cells`): typing, dead keys and undo were free with the main caret; but `Tab` moved focus **out of the editor** (keys lost): the `Tab` / `Shift+Tab` handler is required, ahead of the editor's `Tab` chain when the caret is in a cell (completion first if open). `↓` skipped the hidden delimiter row (good); the gutter flickered while it collapsed (no gutter in Rich).
- Rejected in 32: nested `contenteditable` cells (a focused cell kept stale text after `Mod+Z` and wrote it back on the next key).

## Finish

- Behavior changed vs the spec → edit Rich §6 + one line in `dev/notes/DECISIONS.md`. Technical choice → `dev/notes/DECISIONS.md` only.
- Complete the **Owner check** section above with what wasn't checked; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log 1–2 lines, open follow-ups, next step (36).
- `npm run ci:local`, then commit on `feat/rich-view`: `feat(editor): table grid editing in rich (step 35)`. Don't push.
