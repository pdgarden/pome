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

## Review gate Rich (2026-12-10) — open, fixes before `rich.enabled` on by default

One note per session, in order G2 → G3 → G4 → G1; each edits its spec section + one `DECISIONS.md` line, and gets a fix-up commit on `feat/rich-view`.

- 2026-12-10 · **G2** · text line, Enter, `-` for a bullet: until text follows, the line above shows as a heading and the `-` line looks tiny · cause: CommonMark setext (`text\n-` = h2), Rich draws the underline small (Rich §5) → **decided**: in Rich, while a cursor is on a line holding only `-` / `- `, treat it as a list item in progress (no setext heading above, normal size); file and Preview unchanged · **fixed** 2026-12-10, owner checked
- 2026-12-10 · **G3** · Rich: a multi-line selection reaches past the text column: the full-line rectangles start ~48 px left of the text and end ~64 px right of the wrap edge, while the first / last partial lines start at the text (owner screenshot: "Hello / This is an example of text. / aaa… wrapped", selection from the paragraph's end to the empty last line) · bug: likely CodeMirror's `drawSelection` full-line bounds (content box minus the *first* line's padding) vs the Rich column → **decided**: full-line rectangles hug the text column, same left / right edges as the partial lines (check Editor and Zen too) · fixed 2026-12-10 (own Rich selection layer clamping them), then **rolled back** the same day: the owner prefers the full-line rectangles as before (over the side padding) → **won't fix**
- 2026-12-10 · **G4** · slash menu popup could look nicer (nothing specific) · cosmetic → **decided**: first produce an HTML file with several design proposals (each theme), the owner picks one, then implement it · owner picked **C · Compact** → **fixed** 2026-12-10, owner checked
- 2026-12-10 · **G1** · too many views; Zen as a toggle · design, reverses 2026-12-04 → **decided**: views **Editor | Rich | Split | Preview**; **Zen is a toggle** over the current view (only in Editor / Rich; leaving to Split / Preview turns it off; `Esc Esc` exits); the status bar switcher is **compact** (current view's name, a click opens a menu of the views with their keys); **Rich is the default view**; default keys only for **Rich and Preview** (+ the Zen toggle), every view still a palette command and bindable in `keybindings.json` (e.g. add Editor). Keys (owner confirmed): `Mod+1` Rich, `Mod+2` Preview, Zen toggle `Mod+Alt+K Z` (`Esc Esc` exits). Edits EDITOR_SPEC §4.1, §6, §10, §11 (`defaultView`), RICH_SPEC §3; per-file state migration for a stored `zen` view · **fixed** 2026-12-10, owner checked

## Rich gate use (2026-12-11) — not Rich, handled by Phase 8.5 (after `v0.2.0`)

- 2026-12-11 · **tabs**: next / previous tab (left → right order of the tab bar) should be `Mod+2` / `Mod+1` · → **decided**: `Mod+1` previous tab, `Mod+2` next tab by default; the view keys `Mod+1` Rich / `Mod+2` Preview (gate G1) lose their default (still palette commands, bindable in `keybindings.json`) → P1
- 2026-12-11 · **windows**: same experience as tabs: every window's name shown in a bar, `Mod+3` / `Mod+4` go to the window on the left / right · → **decided**: a window list in the status bar, bottom left (replacing `⧉ n windows`), stable left → right order, the current one marked; `Mod+3` previous, `Mod+4` next window (owner: named by root folder) → P1
- 2026-12-11 · **selection info**: with a selection, show the selected characters and lines, bottom left · S → P1
- 2026-12-11 · **auto save delay**: choose after how long a file is saved automatically (today fixed at 1 s) · S, a setting → P1 (`files.autoSaveDelay`)
- 2026-12-11 · **color palettes**: one list instead of the light / dark split + palettes: GitHub light, GitHub dark, Solarized light, Solarized dark · breaking settings change (`theme.light` / `theme.dark`, `auto` mode, the `d` / `Mod+Alt+K T` toggles): migrate settings, clean the current behavior fully → P2 (owner: `system` + the four, menu + cycle toggles)
- 2026-12-11 · **emoji popup**: typing a `:` shortcode opens a popup of matching emoji · trigger rules as the insert picker (not in code / URLs, never on paste), shortcode table loaded on first use → P2

## Owner check P1 (2026-12-12)

- 2026-12-12 · window names in the status bar run together: better visual separation · cosmetic → HTML proposals (each theme), owner picked **D · Segmented control** → done
- 2026-12-12 · `n chars, m lines` belongs on the right, next to `Ln, Col` · → moved before the position
- 2026-12-12 · reorder the window bar by drag and drop, like tabs · → drag reorders it in every window (`Mod+3` / `Mod+4` follow)
- 2026-12-12 · the window bar may take ~40–50% of the status bar · → 45%

## Owner check F3 (2026-12-17)

- 2026-12-17 · creation, refusals, create row, `Mod+Alt+K N`, `Ctrl+G` inside the root, grey text, guide, French layout: fine · owner checked
- 2026-12-17 · `Mod+Alt+K N`: another shortcut, or the current file's folder as the default of `Mod+P`? · → owner (2026-12-19): `Cmd+P` twice; done, `Cmd+P` in the finder = `Ctrl+G`
- 2026-12-17 · `→` / `⌥→` on a suggestion didn't seem to work, maybe an overridden key; not used by the owner · cause unknown, not reproduced → won't fix unless it comes back
- 2026-12-17 · not tested, trusted: `⌘↩` / `↩` while indexing, `Ctrl+G` with a file outside the root
- 2026-12-17 · the gate stays open: more daily use first

## Phase 9 gate (2026-12-19)

- 2026-12-19 · daily use of the finder, happy; notes handled during the gate (modes, `Cmd+P`, `.pomeignore`, dot files, folder preview) · gate passed

## Phase 9.5 gate (2026-12-21)

- 2026-12-21 · settings phase tested, happy, no notes · gate passed

## Before Phase 10 (2026-12-23) — handled by Phase 9.6

- 2026-12-23 · Rich: a click on an image that links to a web page (README badges) freezes pome · bug: the page loads over the app → P4
- 2026-12-23 · find in the Preview leaves traces of the previous values · bug, not reproduced yet → P4
- 2026-12-23 · `Cmd+A` in a block should select the block before the document · → **decided**: code / math / front matter content, whole alert / quote, cell then table; paragraphs and lists as today → P5
- 2026-12-23 · front matter: what is written after a value as a comment doesn't show · normal in YAML (`#` starts a comment) → **decided**: shown in muted text → P5
- 2026-12-23 · open a recent window · → **decided**: a closed folder window, with its tabs → P6
- 2026-12-23 · table of contents / minimap of the Preview in Rich too · → **decided**: an outline panel in Rich and Editor, off by default, h1–h3, not in Zen or Split; no minimap → P7

## Phase 9.6 gate (2026-12-24)

- 2026-12-24 · polish phase and color themes checked, happy, no notes · gate passed
