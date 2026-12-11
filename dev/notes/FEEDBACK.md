# Feedback

The owner's notes from real use. Claude reads this file when writing briefs; fixes found here come before the next phase.

<!-- Format: `date · what you saw · (optional) how bad`. -->

## Phase 5 gate (2026-12-02) — general notes, handled by Phase 6 (steps 25–27) or the backlog

- 2026-12-02 · one file open: no separation line at the top (as with the tab bar); none between line numbers and text either · cosmetic → 26
- 2026-12-02 · more themes (Solarized), fully customizable themes later · → 26 (Solarized); user theme files → backlog
- 2026-12-02 · a rendered editing mode, Notion-like · big → backlog (after v1)
- 2026-12-02 · Zen should sit with Editor / Split / Preview in the UI, toggles and shortcuts; a very light hint of the text column in Zen · → 26
- 2026-12-02 · change shortcuts: a settings file? portable to Linux / Windows? · exists (`keybindings.json`, step 24, `os` per entry) → document it (docs, 31)
- 2026-12-02 · a popup to insert a structure (link, table, code block) by typing a trigger (`//` proposed, `;;` chosen) · → 27
- 2026-12-02 · documentation and a cheatsheet · → 31 (bundled, Help menu)
- 2026-12-02 · file selector like yazi; a key to move its root · → backlog (file browser, change-root command)
- 2026-12-02 · bold (and other inline colors) lost inside list items in the editor · bug → 25
- 2026-12-02 · double-click in Preview jumps to Split while I only wanted to select / copy text · annoying → 26 (jump on `Cmd+Click` only)
- 2026-12-02 · keys: select all occurrences (exists: `Cmd+Shift+L`); `Cmd+Up/Down` to the previous / next empty line, `+Shift` selects; `Cmd+L` again extends to the next line; `Cmd+Y` redo; `Cmd+A` in Quick Open selects the file, not the field; case chords (upper / lower) · → 25

## Owner check 26 (2026-12-03)

- 2026-12-03 · Zen toggle in Split feels odd; Zen should be Editor only, `Cmd+1` again toggles it, no status bar button · → fixed (spec §4.1, §6)
- 2026-12-03 · Zen: column hint touches the start of the text · → fixed (4ch margin)
- 2026-12-03 · `Cmd+←/→` regressed · Karabiner: the pome exception (step 25) was on the ←/→ rules too → removed, kept on `Cmd+Shift+↑/↓`
- 2026-12-03 · code blocks render wrong in the preview · bug from 26 (hljs theme specificity) → fixed
- 2026-12-04 · Zen as a 4th view in the switcher (Zen | Editor | Split | Preview), `Cmd+1`–`4` · → done (spec §4.1, §6)
- 2026-12-04 · Zen lost when switching tabs and back · → fixed: Zen is per tab (spec §6)
- 2026-12-04 · Zen not remembered on quit / reopen · → done: per-file state (spec §6)
- 2026-12-04 · `pome folder` should reopen the window's last tabs / views · → done: per-folder tabs, setting `app.restoreFolderTabs` (spec §3, §11)

## Phase 6 gate (2026-12-05)

- 2026-12-05 · happy with the current state; no notes · gate passed. Rethinking Phase 7 scope (Windows / Linux maybe not in the first release)

## Gate 0.1 (2026-12-06)

- 2026-12-06 · happy with rc.1 after daily use; no notes · gate passed, `v0.1.0` released

## Owner check 34 (2026-12-08)

- 2026-12-08 · a Mermaid diagram looks just like an image in Rich · → `mermaid` label on hover (Rich §5)
- 2026-12-08 · no visible selection in code / Mermaid source lines (Solarized light) · bug from 33: opaque code-line background over the selection layer → translucent, every theme
- 2026-12-08 · `<details>` feels weird: a summary click should just toggle it · bug: the click revealed the source → fixed, open state kept (Rich §5)

## Owner check 35 (2026-12-09)

- 2026-12-09 · a click in a left-column cell sometimes lands in the middle column · bug: WebKit's hit test past a cell's text returned the next cell's start → click kept in the cell box under the pointer
- 2026-12-09 · rather than `Tab`, `Esc` should select the whole cell and the arrows move to another cell · → `Esc` picks the cell, arrows move, `Esc` again leaves (`Tab` kept) (Rich §6)
- 2026-12-09 · `Ctrl+A` in a cell should select the cell's content · → Select All (`Cmd+A`) selects the cell first, then the document (Rich §6)
