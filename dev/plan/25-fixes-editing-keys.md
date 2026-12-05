# 25 — Fixes & editing keys

> Brief for one Claude Code session. Run with: *"Implement `plan/25-fixes-editing-keys.md`"*.

## Goal

Fix the two bugs and add the editing keys from the owner's Phase 5 gate notes (`docs/FEEDBACK.md`, "Phase 5 gate"): inline colors inside list items, `Cmd+A` in Quick Open, block moves / selections with `Cmd+↑/↓`, `Cmd+L` that extends, `Cmd+Y` redo on macOS, upper / lower case chords. All small, all daily irritations: done first in the polish phase.

## Read first

- `EDITOR_SPEC.md` §5.1 (cursors and selection: the new rows and the block-move note), §5.2 (case chords, `Mod+Y`), §5.4 (highlighting), §12 (key principles, `Mod+Alt+K` chords), §4.3 (Quick Open field)
- Earlier decisions (`grep "· NN ·" docs/decisions/*.md`): **06** (dispatcher, app vs editor keys), **18** (editing keys built from the keymap's `editor: true` entries, `os` entries, `standardKeymap` kept), **21** (highlight style, list hanging indents), **24** (Quick Open, user keybindings reach CodeMirror)
- Code: `app/src/keymap.ts`, `editor-keys.ts`, `edit-commands.ts`, `text-transforms.ts`, `editor.ts` (highlight style), `editor-display.ts`, `quick-pick.ts`, `quick-open.ts`, `palette.ts`, `keybindings.ts`

## Scope

- In:
  - **Bug: inline styles lost in list items.** In the editor, `**bold**`, `_italic_`, `` `code` ``, links… inside a list item lose their style / color (the item text takes `--syn-list`). Reproduce, find the cause (likely the `t.list` rule styling the whole list node so inner rules don't show, or a list decoration from 20 / 21 overriding them), fix so a list item looks like a paragraph except its marker (`-`, `1.`, `[ ]` in `--syn-list`). Check quotes, tables and headings for the same problem.
  - **Bug: text keys in overlay fields.** `Cmd+A` in Quick Open selects the document instead of the field. Make every standard text key act on the focused field of an overlay (Quick Open, palette, quick picks, go to line, find / replace fields, preview find): `Mod+A`, `Mod+Z` / `Mod+Shift+Z`, `Mod+C/X/V`, `Mod+←/→`, `Alt+←/→`, `Mod+Backspace`, and the new `Mod+↑/↓` must not reach the editor. One rule in the dispatcher (an editable field outside the editor is focused → editor-only keys are not run), not a per-overlay patch.
  - **Block moves**: `selection.blockUp` / `selection.blockDown` (`Cmd+↑/↓`, Windows / Linux `Ctrl+↑/↓`) move each cursor to the previous / next blank line (empty or whitespace only; a run of blank lines is one stop; the document's start / end is the last stop); `selection.selectBlockUp` / `selection.selectBlockDown` (`+Shift`) extend the selection to it. Document start / end stay on `Mod+Home/End` (macOS `Cmd+Fn+←/→`) and get palette entries. Check that CodeMirror has no paragraph commands to reuse; the editor scrolls the cursor into view as for other moves; in a folded region the fold is one block.
  - **`Mod+L` again**: when every selection already covers whole lines (ends at a line start or the document end), `Mod+L` extends each by one more line (VS Code `expandLineSelection`); otherwise selects the line(s) as now. Multi-cursor aware.
  - **Redo `Mod+Y`**: add `Cmd+Y` on macOS (Windows / Linux already have `Ctrl+Y`); editor-only, so the preview / overlays keep theirs.
  - **Case chords**: `Mod+Alt+K U` → `edit.upperCase`, `Mod+Alt+K L` → `edit.lowerCase` (chords go through the dispatcher, `when: editorFocus`); title case stays palette-only. Check `F1` and the menus show them.
- Out (later steps / backlog, don't build): the separator lines and preview `Cmd+Click` (26), Zen and themes (26), the insert picker (27), a command to move Quick Open's root (backlog), select all occurrences (exists: `Mod+Shift+L`; the docs of 31 will show it).

## Acceptance criteria

- [ ] `- some **bold** and _it_ with `code` and [a](b)` shows bold, italic, code color and link color like in a paragraph; the marker keeps the list color. Same in a numbered list, a task item, a nested item, a quote.
- [ ] Quick Open open, text typed, `Cmd+A` then `Backspace` clears the field; the document is unchanged and its selection too. Same in the palette, go to line and find.
- [ ] `Cmd+↓` from the middle of a paragraph lands on the blank line after it; again: after the next paragraph; at the end: document end. `Cmd+Shift+↑` selects up to the previous blank line. Two cursors move independently.
- [ ] `Cmd+L` ×3 selects three lines; with two cursors, each grows.
- [ ] `Cmd+Z` then `Cmd+Y` restores the change.
- [ ] `Cmd+Alt+K U` / `L` change the case of the selection (and of the word at an empty cursor, as the palette commands do).
- [ ] `F1` lists the new keys; no new conflict; a user `keybindings.json` can rebind them.
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` / lint clean.

## Tests

vitest on `EditorState`: block move / select (paragraphs, runs of blank lines, whitespace-only lines, document ends, multiple cursors, folded range), `Mod+L` extension (single / multi cursor, last line), highlight of list item content (the classes of tokens inside a list item equal those in a paragraph: `highlightTree` on a parsed doc). Dispatcher: an editor-only key with a field focused outside the editor isn't run. Keymap: no conflict for the new entries, `os` variants.

## Owner check

- Write a list with bold / italic / code / links in its items: colors as in a paragraph.
- Quick Open, palette, find: `Cmd+A`, `Cmd+Z`, `Cmd+←`.
- Walk a long file with `Cmd+↑/↓`, select blocks with `Cmd+Shift+↑/↓`; `Cmd+Fn+←/→` for the document ends.
- `Cmd+L` repeatedly, `Cmd+Y`, `Cmd+Alt+K U` / `L`.

Not checked by Claude (the Mac was locked: no scripted UI test this session; unit tests only) — **passed by the owner 2026-12-02** (all of the owner check):
- **`Cmd+Z` / `Cmd+Shift+Z` in a field** (Quick Open, palette, find, preview find): done with `execCommand('undo')`, unverified in WKWebView. If it does nothing, say so.
- `Cmd+A` in the editor's find field and in the preview's find (Split and Preview views); `Cmd+L` / `Cmd+D` typed in Quick Open must not touch the document.
- Colors in light and dark: list items, a quote with code / links, a table header with code.
- `Cmd+↑/↓` scrolls the cursor into view in a long file; a folded section is skipped as one block.
- Menus: Edit → Redo shows `⇧⌘Z`; Selection → Select All clicked with Quick Open open selects the field.

## Notes and pitfalls

- `Cmd+↑/↓` is in CodeMirror's `standardKeymap` (document start / end on macOS): the keymap's `editor: true` entries come first (decision 18), check precedence and drop the shadowed entry rather than relying on order if possible.
- On Windows / Linux, `Ctrl+↑/↓` scrolls by a line in VS Code; pome takes it for block moves (record it). Real layout tests are in 29.
- The overlay fix must not break the preview's single-key shortcuts (`/`, `j`, `k`…) or `Esc` ordering (§7).
- Behavior changes are already written in the spec (§5.1, §5.2) at brief time; record in `docs/DECISIONS.md` only what the step decides itself (e.g. the cause of the list bug if it changes the highlight model).

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md` (why, link). Technical choice → `docs/DECISIONS.md` only.
- Complete the **Owner check** section above with what wasn't checked.
- Rebuild the release `.app` for the owner.
- Update `PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step (26).
- Commit: `step 25: fixes & editing keys`.
