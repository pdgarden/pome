# 43 — Modified settings and reset

> Brief for one Claude Code session (half). Run with: *"Implement `dev/plan/43-modified-reset.md`"*.

## Goal

The user sees at a glance what they changed and can undo any of it: "Show Modified Settings" lists the settings that differ from their default and jumps to their line; "Reset Setting to Default…" removes one from the file; the Change Setting pick (41) gets the same reset action.

## Read first

- `dev/spec/EDITOR_SPEC.md` §11 (settings: modified, reset), §13.6 (Copy Diagnostics)
- Earlier decisions: **08** (`jsonc`), **P2** (`jsonc::remove_key`), steps **41**, **42**: `grep "· 08 ·\|· P2 ·" dev/notes/decisions/*.md`, and the current phase in `DECISIONS.md`
- Code: `src-tauri/src/diagnostics.rs` (`text`, the settings that differ from the defaults), `src-tauri/src/jsonc.rs` (`set_key`, `remove_key`), `src-tauri/src/app_commands.rs`, the Change Setting pick (41), `app/src/main.ts` (opening a file at a line)

## Scope

- In:
  - Rust: one function lists the modified settings (key, value, default, 1-based line of the key in the file); Copy Diagnostics uses it too (one definition of "modified").
  - Command `settings.showModified`, "Preferences: Show Modified Settings": quick pick of key, value, default; `Enter` opens `settings.json` at that key's line (the value selected); a reset action on the row (`Mod+Backspace`, shown in the row) resets it. Empty: a row "No settings changed".
  - Command `settings.reset`, "Preferences: Reset Setting to Default…": the same list, `Enter` resets.
  - Reset removes the key from the file (comments around it kept, no dangling comma), nested keys included; an invalid value counts as modified and can be reset.
  - In the Change Setting pick (41): the same reset action on a modified row.
  - Same dirty-file rule as 41.
- Out: toggles and docs (44).

## Acceptance criteria

- [ ] Three changed settings (one nested, one invalid): all listed with their lines; `Enter` lands on each; reset removes each, the file stays valid JSONC with its comments.
- [ ] Copy Diagnostics output unchanged for the same file.
- [ ] `npm run ci:local` green.

## Tests

- Rust: modified list with lines (root, nested, invalid, duplicates), `remove_key` on nested and last members, diagnostics unchanged.
- vitest: the picks' rows and actions on a fake backend.

## Owner check

- Show Modified Settings (palette or pome menu) on your own file: is the list what you expect? `Enter` on one: the line, its value selected.
- Reset one, then undo it with `Mod+Z` in the settings tab if it's open.
- `Cmd+Backspace` resets the selected row, also after typing a query: while a modified setting is selected it doesn't clear the query. Fine, or another key?
- Reset Setting to Default… stays open after `Enter`, to reset several. Fine?

## Finish

- Spec: E §11 if the wording changes; `DECISIONS.md` lines (reset key, what counts as modified).
- Update `dev/PROGRESS.md`: status, log, follow-ups, next step 44.
- Commit on `feat/settings`: `feat(settings): show modified settings, reset to default (step 43)`.
