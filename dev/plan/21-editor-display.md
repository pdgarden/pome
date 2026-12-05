# 21 — Editor display

> Brief for one Claude Code session. Run with: *"Implement `plan/21-editor-display.md`"*.

## Goal

Finish how the source editor looks and folds: fenced code highlighted in its own language (grammars loaded lazily), front matter highlighted, folding with gutter markers / keys / persistence, soft wrap that keeps list items indented, the whitespace modes, per-file indentation detection with `.editorconfig`, rulers, indentation guides, scroll past end, cursor style, Zen mode and whole-window UI zoom. Closes Phase 4.

## Read first

- `EDITOR_SPEC.md` §5.4 (all except minimap and spell check), §4.1 last bullet (Zen mode), §13.5 (UI zoom, reduced motion), §12 ("Webview defaults disabled": browser zoom replaced), §11 (folds per file), §13.1 (embedded grammars on demand, entry stays small), §9 (scroll sync)
- Earlier decisions (`grep "· NN ·" docs/decisions/*.md`): **06** (syntax colors on `--syn-*` variables, compartments, panes / layout, chord prefix), **07** (on-save trim / final newline in `on-save.ts`), **08** (settings `DEFS`, per-file state incl. folds, `codeFolding()` already on), **12** (hljs language list, lazy engines), **16** (scroll sync edges eased because the editor had no scroll past end), **18** (commands / keymap source of truth)
- Code: `app/src/editor.ts` (compartments: display, language), `app/src/file-state.ts`, `app/src/settings.ts` + `src-tauri/src/settings.rs`, `app/src/scroll-sync.ts` / `sync-map.ts`, `app/src/views.ts` + `layout.ts`, `app/src/statusbar.ts`, `app/src/webview-guard.ts`, `app/src/on-save.ts`, `src-tauri/src/files/`

## Scope

- In:
  - **Highlighting**: fenced code in its language through `markdown({ codeLanguages })` with grammars loaded **on demand** (per language chunk, e.g. `@codemirror/language-data` descriptions or a hand-picked list matching the common hljs languages: record which); YAML / TOML front matter highlighted (legacy modes through `StreamLanguage` if needed, lazy too); setting `editor.headingSizes` (default `false`: plain monospace sizes; `true`: headings slightly larger, bold).
  - **Folding**: heading sections (to the next heading of the same or higher level), fenced code, list items (with children), front matter, HTML blocks. Fold markers in the gutter (hover-visible, keyboard reachable through commands). Keys: fold / unfold `Cmd+Alt+[` / `]` (macOS), `Ctrl+Shift+[` / `]` (Windows / Linux); `Mod+Alt+K 0` fold all, `Mod+Alt+K J` unfold all, `Mod+Alt+K 1…6` fold headings of that level and deeper. Folds already persist per file (decision 08): check they restore with the new fold ranges, and that editing / reload map them.
  - **Soft wrap**: `Alt+Z` toggles (`view.toggleWordWrap`, writes `editor.softWrap`); new setting `editor.wrapColumn` (default `100`; `0` = window width): lines wrap at the window width or at that column, whichever is narrower. Wrapped lines of list items (and blockquotes) are indented under their text (hanging indent per line from its marker width).
  - **Gutter and lines**: setting `editor.lineNumbers` (default `true`); current-line highlight and active line number accent (exist); rulers `editor.rulers` (array of columns, default `[]`); indentation guides (setting `editor.indentGuides`, default `true`; cheap, viewport-only).
  - **Whitespace**: `editor.renderWhitespace` `none` / `boundary` / `trailing` (default) / `all`; trailing spaces visible (hard breaks).
  - **Indentation**: detected per file on open (tabs vs spaces, size from the most common step, fallback to settings `editor.insertSpaces: true`, `editor.tabSize: 2`); `.editorconfig` honored (searched from the file's folder up to `root = true`, parsed in Rust: `indent_style`, `indent_size`, `tab_width`, `end_of_line` for new files, `trim_trailing_whitespace`, `insert_final_newline`, `charset` for new files; `.editorconfig` wins over detection, detection over settings). Status bar indentation item shows it ("Spaces: 2" / "Tab Size: 4"), click → quick pick to change (indent using spaces / tabs, size, convert indentation).
  - **Scroll past end**: `editor.scrollPastEnd` (default `true`: half a screen). Check scroll sync (decision 16 eased the ends because there was no scroll past end): the last block still lines up, no jump at the bottom.
  - **Cursor**: `editor.cursorBlinking` `blink` (default) / `smooth` / `solid`, `editor.cursorWidth` (px, default 2); reduced motion → `solid`.
  - **Zen mode** `Mod+Alt+K Z` (`view.toggleZen`): hides the status bar, the preview toolbar and any banner-free chrome, centers the editor text column (max width from the wrap column), keeps the current view; `Esc Esc` (two within 500 ms) exits, and the command toggles. Native fullscreen stays separate (`Ctrl+Cmd+F` on macOS).
  - **UI zoom** `Mod+=` / `Mod+-` / `Mod+0` (`view.zoomIn` / `zoomOut` / `zoomReset`): whole window (shell + editor + preview iframe) through the webview zoom, steps like VS Code (×1.1), range 50–300 %, persisted in `state.json`, re-measures the editor and the sync mapping. Browser zoom keys / `Mod+wheel` stay blocked (§12).
  - New settings in `settings.rs` `DEFS` (schema, template, live): `editor.headingSizes`, `editor.wrapColumn`, `editor.lineNumbers`, `editor.rulers`, `editor.indentGuides`, `editor.renderWhitespace`, `editor.insertSpaces`, `editor.tabSize`, `editor.detectIndentation`, `editor.scrollPastEnd`, `editor.cursorBlinking`, `editor.cursorWidth`. Live changes reconfigure through compartments only.
- Out (later steps / backlog, don't build): editor minimap (MAY), spell check (SHOULD), prose mode (§14), custom themes (MAY), outline panel (backlog); per-tab folds (22, the state is per file already).

## Acceptance criteria

- [ ] A document with `js`, `rust`, `python`, `json`, `bash`, `mermaid` fences highlights them after a moment; opening a doc without fences loads no grammar chunk; main bundle grows by less than ~10 KB.
- [ ] YAML and TOML front matter highlighted.
- [ ] Each fold kind folds from the gutter and the keys; fold all / unfold all / fold to level 2; folds come back after reopening the file and survive an external reload.
- [ ] `Alt+Z` toggles wrap; with `wrapColumn: 80` lines wrap at 80 in a wide window; wrapped list item lines align under the text (`-`, `1.`, `- [ ]`, nested).
- [ ] Each whitespace mode; rulers at `[80, 100]`; indentation guides on a nested list.
- [ ] A tab-indented file is detected as tabs; a `.editorconfig` with `indent_size = 4` wins; status bar shows it and the quick pick changes it.
- [ ] Scroll past end in Split with sync on: no jump at the bottom; the last line reaches mid-screen.
- [ ] Zen mode on / off by chord and `Esc Esc`, in Editor and Split views.
- [ ] `Mod+=` ×3, `Mod+0`: whole window scales, editor clicks still land on the right character, preview sync still lines up; zoom kept after restart.
- [ ] Key-to-screen p95 on `mixed-2000` still ≈ 19 ms with all display features on (measure, record).
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` / lint clean.

## Tests

vitest on `EditorState`: fold ranges per kind (heading levels, nested lists, fences, front matter, HTML block), fold-to-level; indentation detection (spaces 2 / 4, tabs, mixed, too few lines → defaults); hanging indent widths per marker; whitespace mode decorations on a sample line; Zen `Esc Esc` timing logic; zoom steps / clamping. Rust: `.editorconfig` lookup (sections, globs `*.md` / `[*]`, `root = true`, nearest wins), settings defaults / schema for the new keys.

## Owner check

- Open a doc with several fence languages and front matter; switch theme.
- Fold sections from the gutter and keys; reopen the file.
- Toggle wrap, set `editor.wrapColumn` to 80, write a long list item.
- Try each `editor.renderWhitespace` value and `editor.rulers: [80]` live.
- Open a tab-indented file and a folder with an `.editorconfig`.
- Zen mode for a while of writing; `Esc Esc`.
- `Mod+=` / `Mod+-` / `Mod+0`, then restart.

Checked by Claude (release build, screenshots): wrap at 100 columns with hanging indents for `-`, nested, `- [ ]`, `1.` and quotes; YAML front matter, `js` / `json` / `bash` / `mermaid` fences colored; trailing-space dots on a hard break; `Spaces: 2` in the status bar; fold all (`Mod+Alt+K 0`), unfold all, `Mod+=` ×2, Zen (gutters and status bar gone, column centered), `Esc Esc`, `Mod+0` (zoom saved in `state.json`). Unit tests: fold ranges per kind and fold to level, detection / precedence / conversion, hanging indents, whitespace modes, `Esc Esc` timing, zoom steps, `.editorconfig` lookup.

Not checked by Claude — **passed by the owner 2026-11-30**:
- Fold markers: hover the gutter, click one; `Cmd+Alt+[` / `]` on a heading, a list item with children, a fence, the front matter; reopen the file (folds back); edit the file outside pome (folds survive the reload).
- `Alt+Z`; `editor.wrapColumn: 80` live; `editor.rulers: [80, 100]`; each `editor.renderWhitespace`; `editor.indentGuides` on a nested list; `editor.headingSizes: true`; `editor.cursorBlinking` / `editor.cursorWidth`; a theme switch (guides, rulers, whitespace dots in dark).
- A tab-indented file → `Tab Size: N`; a folder with `.editorconfig` `indent_size = 4` → `Spaces: 4`; the status bar quick pick (spaces / tabs, size, convert).
- Split with sync on: scroll to the very bottom of a long file (editor ends with the last line mid-screen, no jump in the preview); Zen in Split (preview toolbar hidden).
- `Mod+=` ×3 then click in the editor (cursor lands on the clicked character), scroll sync still lines up; restart: zoom kept.

## Notes and pitfalls

- `@codemirror/language-data` registers ~100 languages but each is a dynamic `import()`: check Vite really splits them and that the description list itself is small; otherwise a hand list of `LanguageDescription.of({ name, alias, load })` for the hljs set.
- Hanging indent for wrapped list lines: a line decoration setting `padding-left` + negative `text-indent` per list line, measured in `ch` from the marker width (monospace); with a proportional font it is approximate (accepted, §5.4).
- Wrap column: CodeMirror has no wrap-at-column; cap `.cm-content` max-width in `ch` when the column is narrower than the pane (then the gutter stays left, text column doesn't center outside Zen).
- Scroll past end: CodeMirror's `scrollPastEnd()` adds a full screen minus a line; for half a screen, add bottom padding to `.cm-content` instead and check the sync mapping's end anchor (decision 16) still uses the document end, not the scroll end.
- UI zoom: Tauri's `WebviewWindow.setZoom` (or `webview.setZoom`) scales the whole webview including the iframe; CodeMirror needs `requestMeasure` after a zoom change. Don't use CSS `zoom` on the body (breaks CodeMirror's coordinates).
- Folds restored from state (decision 08) were stored as ranges: new fold kinds don't change the format, but check old entries still apply or are dropped silently.
- `.editorconfig` parsing: a small crate (`ec4rs`) or a hand parser; the file layer stays plain Rust (decision 07). Record the choice.
- Measure key-to-screen at the end (`bench/measure-macos.mjs typing`, then remove the crash backup it leaves, see open follow-ups).

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md` (why, link). Technical choice → `docs/DECISIONS.md` only.
- Numbers → the `docs/MEASUREMENTS.md` table (in place) + raw rows in `docs/archive/measurements-history.md` (key-to-screen, bundle sizes, startup).
- Complete the **Owner check** section above with what wasn't checked.
- Update `PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step (**Review gate Phase 4**).
- Commit: `step 21: editor display`.
