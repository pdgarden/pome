# 18 — Palette & core editing

> Brief for one Claude Code session (size L: may need two; if so, do the palette + F1 first, then editing). Run with: *"Implement `plan/18-palette-core-editing.md`"*.

## Goal

Make every command reachable from the keyboard without knowing its key, and make the editor behave like VS Code for cursors, selections and line operations. At the end: `Mod+Shift+P` opens a fuzzy command palette (shortcuts shown, recently used first) that also serves as the generic **quick pick** used by later steps; `F1` opens a searchable shortcut reference; the §5.1 selection table and §5.2 line operations work on all cursors, as registered commands, with auto-pairs / wrap and bracket matching. Phase 4 starts here because 19–21 all add commands that need the palette.

## Read first

- `EDITOR_SPEC.md` §5.1, §5.2, §10 (palette, help), §12 (macOS `Option` rule, chord prefix), §13.1 "Frontend" (palette loaded on first use), §13.5 (keyboard, labelled dialogs)
- Earlier decisions (`grep "· NN ·" docs/decisions/*.md`): **06** (dispatcher at capture, editing keys stay in CodeMirror's keymap with `editor: true`, key matching, chords, `when` clauses, focus), **07** (reload is an undoable minimal diff, `picker.ts` waits for the palette's quick picks), **08** (state file merging on write, macOS menu runs commands, main bundle note on `@codemirror/autocomplete`), **11** and **14** (preview commands, help overlay built from `previewBindings(keymap)`, `PREVIEW_KEYS`), **17** (`Mod+Click` in the preview = jump; editor `Mod+Click` is "follow link" in step 19)
- Code: `app/src/commands.ts`, `app/src/keymap.ts`, `app/src/keybindings.ts`, `app/src/editor.ts`, `app/src/main.ts` (command registrations, `r(…)`), `app/src/picker.ts`, `app/src/statusbar.ts`, `app/preview/help.ts`, `src-tauri/src/state.rs` (or wherever `state.json` lives)

## Scope

- In:
  - **Command palette** `Mod+Shift+P` (command `palette.open`, also in the macOS View menu): an overlay at the top center of the window, lazy chunk. Lists the registered commands whose `when` holds **in the context captured before the palette took focus**; fuzzy match on the title (subsequence with a score favoring word starts and contiguous runs; matched characters highlighted); each row shows the command's key (first binding, chords written `⌘⌥K V` on macOS, `Ctrl+Alt+K V` elsewhere). Empty query: recently used first (most recent on top, up to 20, persisted in `state.json`), then the rest alphabetically. `↑` / `↓` / `PageUp/Down` / `Enter` / `Esc`, mouse click; `Esc` or a click outside restores focus to the pane that had it, then runs nothing. Running a command restores that focus **first**, then runs it.
  - **Quick pick API** reused by later steps (go to heading 19, completion pickers…): `quickPick<T>(items, { placeholder, onActive?, matchOn })` → the chosen item or `undefined`. `onActive` lets a caller preview the highlighted item (go to heading scrolls along in 19). Replace `picker.ts` (Reopen with Encoding) with it.
  - **Shortcut reference** `F1` (command `help.shortcuts`): searchable overlay in the shell listing every binding of the keymap grouped by area (File, Edit, Selection, View, Preview, Go…), the preview single keys included, conflicts flagged (same key + overlapping `when`; full conflict reporting with `keybindings.json` in 24). Letter keys shown uppercase (fixes the open follow-up on the preview help overlay too: it shares the key-formatting function). Rows run their command, as the preview help does.
  - **Status bar**: "`n` selections" instead of `Ln, Col` when several ranges.
  - **Cursors and selection (§5.1)**, every row of the table: `Alt+Click` adds a cursor (CodeMirror's default is `Mod+Click`: change `clickAddsSelectionRange`; `Mod+Click` is left free for step 19), `Alt+Shift+Drag` / middle-drag column selection (`rectangularSelection` + `crosshairCursor` filters), add cursor above / below, `Mod+D` with the §5.1 case / whole-word rule, skip occurrence `Mod+Alt+K D`, select all occurrences `Mod+Shift+L`, split into lines `Alt+Shift+I`, undo cursor operation `Mod+U`, `Esc` back to one cursor, expand / shrink selection (word → inline span → line → block → section, via the markdown syntax tree; shrink pops a stack reset by any other selection change), select line `Mod+L`. Distinct drawing of multiple selections (each range and cursor visible).
  - **Line and text operations (§5.2)**, all cursors: move / duplicate / delete lines, insert line below / above, join lines (`Ctrl+J` on macOS, `Mod+J` elsewhere), indent / outdent (`Tab` / `Shift+Tab` **with a selection**, `Mod+]` / `Mod+[`; `Tab` on an empty cursor inserts indentation; list-item nesting is step 20), toggle comment `Mod+/` (`<!-- … -->`), palette-only: upper / lower / title case, sort lines (ascending, descending, case-insensitive), reverse, unique. Pasting N lines into N cursors: one per cursor (check CodeMirror's behavior, test it).
  - **Undo / redo** (`Mod+Z`, `Mod+Shift+Z`, and `Ctrl+Y` on Windows / Linux): grouped typing, selections restored, unlimited for the session (`history({ minDepth })` high, not infinite memory: record the value). Undo survives save (on-save edits stay one step) and reload from disk (already a diff, decision 07): add tests.
  - **Auto-pairs and wrap**: `()`, `[]`, `{}`, `""`, `` ` `` auto-close (and type-over, and delete the pair on `Backspace`); typing a pair character, `*`, `_`, `~` or `` ` `` over a non-empty selection wraps it (all selections), without auto-closing on an empty cursor for `*`, `_`, `~`.
  - **Bracket matching** (already on) + jump to matching bracket `Mod+Shift+\`.
  - **Every action above is a registered command** (`edit.*`, `selection.*`, `help.*`, `palette.*`), with a title, listed in the keymap. **One source for editing keys**: the CodeMirror keymap is built from the keymap's `editor: true` entries (pome key syntax → CodeMirror's), so rebinding in 24 works for them too and the palette, reference and keys can't disagree. Keys that are CodeMirror's own defaults not listed (word / line navigation, emacs keys on macOS) stay as they are.
- Out (later steps / backlog, don't build): find / replace panel, go to line / heading, follow link, back / forward (19); list continuation, `Tab` in list items, formatting toggles, completion (20); folding keys, whitespace, Zen, UI zoom (21); native Edit / Selection / Go menus (23); `keybindings.json` and its conflict report (24); Vim mode, outline panel (backlog).

## Acceptance criteria

- [x] `Mod+Shift+P` from the editor, the preview and a Split with either focused: fuzzy search finds every registered command, shows its key, runs it on `Enter` with focus back where it was; recently used commands come first after a restart.
- [x] A command disabled in the current context (`when`) is not listed (e.g. preview commands from Editor view).
- [x] "Reopen with Encoding…" uses the quick pick; `picker.ts` is gone.
- [x] `F1` lists all bindings (editor, app, chords, preview single keys) with uppercase letters, filters as you type, runs a row on click / `Enter`.
- [x] Each row of the §5.1 and §5.2 tables works with several cursors; the status bar shows "`n` selections".
- [x] Wrapping a selection with `*` / `_` / `~` / `` ` `` / brackets / quotes; auto-close and type-over on `(`, `[`, `{`, `"`, `` ` ``; no auto-close for `*`, `_`, `~`.
- [x] Undo goes back past a save and past a reload from disk, restoring selections.
- [x] No `Option+key` default on macOS except `Alt+Z` / `Alt+↑/↓` / `Alt+Click` (§12): `Alt+Shift+I` is VS Code's exception, keep it and note it in DECISIONS if it types a character on some layout.
- [~] Main bundle not bigger by more than ~10 KB (palette, reference, sort / case commands in lazy chunks); startup still < 500 ms. *(+12.4 KB; startup A/B shows no regression vs step 17 but the machine was loaded: see `MEASUREMENTS.md`)*
- [x] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` / lint clean.

## Tests

vitest: fuzzy scorer (word starts, contiguous runs, ties alphabetical, recent first on empty query); `when` filtering with a captured context; key formatting per platform (uppercase letters, chords); pome key → CodeMirror key conversion for every `editor: true` entry; on `EditorState` (no view): `Mod+D` rules (empty cursor → whole-word case-sensitive; from a selection → substring), skip occurrence, select all occurrences, split into lines, expand / shrink levels on a sample doc, join lines, move / duplicate / delete with several cursors, comment toggle, case transforms, sort / reverse / unique, wrap with each character on several selections, pasting N lines into N cursors, undo past an `on-save` edit and past a `text-diff` reload. Keymap: no duplicate key without distinct `when`.

## Owner check

Checked by Claude (release build, keys sent through System Events, scratch file): `Mod+D` twice then typing edits both occurrences; the palette sorts the selected lines ("sort lines asc" + `Enter`) and opens Split ("view split"); `*` wraps a selection; saved file as expected; `recent_commands` written to `state.json`. Unit tests cover the rest on `EditorState` (and paste into N cursors on a real view). Not checked by Claude (needs eyes / a mouse) — **passed by the owner 2026-11-30**:

- `Mod+Shift+P`: type a few letters of commands you know; check the shortcut column and that recent commands come first after a restart.
- `F1`: search a key or a word; click a row.
- Multi-cursor session: `Mod+D` a few times, `Mod+Alt+K D`, `Mod+Shift+L`, `Alt+Click`, `Alt+Shift+Drag`, `Alt+Shift+I` on a selected paragraph, type; `Mod+U`, `Esc`.
- Expand / shrink selection inside a link in a list item in a section (`Ctrl+Shift+→ / ←`).
- Line ops on a few lines: move, duplicate, delete, join, comment; sort a list from the palette.
- Select a word and type `*`, `` ` ``, `(`, `"`.
- Edit, save, edit, change the file outside pome, then undo all the way back.
- The palette from the preview (Split and Preview view): focus goes back to the preview, `j` / `k` don't fire while typing in the palette; a click in the preview closes it.
- `Ctrl+Shift+→ / ←` on macOS: not taken by the OS (Mission Control / Spaces) on your setup.
- Look: the palette and `F1` overlays in both themes; the preview's `?` help now shows uppercase letters.

## Notes and pitfalls

- CodeMirror ships most of this: `@codemirror/commands` (`selectLine`, `moveLineUp`, `copyLineDown`, `deleteLine`, `insertBlankLine`, `indentMore`, `toggleComment`, `undoSelection`, `simplifySelection`, `cursorMatchingBracket`, `addCursorAbove`…), `@codemirror/search` (`selectNextOccurrence`, `selectSelectionMatches`) and `closeBrackets` from `@codemirror/autocomplete`. Write only what's missing (skip occurrence, split into lines, insert line above, join, expand / shrink levels, case / sort, wrap for `*` `_` `~`). Check `@codemirror/search` stays out of the main chunk if only `selectNextOccurrence` is needed (decision 14 made it lazy), or accept it and record the size.
- `selectNextOccurrence`'s whole-word / case rules already match §5.1 in recent versions: verify, don't reimplement.
- macOS: `Cmd+Alt+↑/↓` is free in WebKit; `Ctrl+Shift+→/←` may be taken by the OS for "Mission Control" only without Shift — check in the running app.
- The palette must capture the `when` context (`editorFocus`, `previewFocus`, `view`…) **before** it takes focus, and give focus back before running, or focus-dependent commands (`preview.find`, `edit.find`) misfire.
- `Tab` in CodeMirror is a focus trap issue for accessibility: keep CodeMirror's `Esc` then `Tab` escape (`indentWithTab` doc) working.
- Typing `"` auto-closes in prose too (spec): if it feels wrong in use, that's feedback for the gate, not a change now.
- Recent commands: a top-level key in `state.json` written through the existing merge-on-write path; never command arguments.

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md` (why, link). Technical choice → `docs/DECISIONS.md` only.
- Numbers → the `docs/MEASUREMENTS.md` table (in place) + raw rows in `docs/archive/measurements-history.md` (bundle size, startup).
- Complete the **Owner check** section above with what wasn't checked.
- Update `PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups (remove the help-overlay lowercase one), next step.
- Commit: `step 18: palette & core editing`.
