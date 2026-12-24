# Decisions

*Why* something was decided or changed. Format, one line per entry (≤ ~200 characters, two lines at most):
`date · step · decision · why · link to spec § if behavior changed`. Newest last.

- **New entries go below**, under the current phase.
- At each phase gate the section is moved to `dev/notes/decisions/phase-N.md`.
- Earlier decisions are read only when a brief cites them by step: `grep "· 12 ·" dev/notes/decisions/*.md`.

| File | Steps |
|---|---|
| `dev/notes/decisions/phase-0.md` | 01–05, gate 0 |
| `dev/notes/decisions/phase-1.md` | 06–08 (M1) |
| `dev/notes/decisions/phase-2.md` | 09–15 |
| `dev/notes/decisions/phase-3.md` | 16–17 |
| `dev/notes/decisions/phase-4.md` | 18–21, gate 4 |
| `dev/notes/decisions/phase-5.md` | 22–24, gate 5 |
| `dev/notes/decisions/phase-6.md` | 25–27, owner requests, gate 6 |
| `dev/notes/decisions/phase-7.md` | gate 6, 28–31, gate 0.1 |
| `dev/notes/decisions/phase-8.md` | 32–36, gate Rich (G1–G4) |
| `dev/notes/decisions/phase-8.5.md` | P1–P3, gate 0.3 |
| `dev/notes/decisions/phase-9.md` | gate 8.5, F1–F4, gate 0.4 |
| `dev/notes/decisions/phase-9.5.md` | 37–44, gate 0.5 |

## Current phase (Phase 9.6)

- 2026-12-23 · planning · polish phase P4–P7 (→ `0.6.0`) before Windows / Linux; the badge fix waits for it, no `0.5.1` · owner
- 2026-12-23 · planning · outline panel for Editor and Rich, no minimap in Rich · Rich draws only the visible lines, a minimap needs its own drawing; owner · backlog
- 2026-12-23 · P4 · Links in the shell never navigate: `click` guard + Rust `on_navigation` allowlist · a click on a README badge in Rich loaded GitHub over the app · `EDITOR_SPEC.md` §12
- 2026-12-23 · P4 · Find keeps its two `Highlight` objects and changes them in place · WebKit doesn't repaint the ranges of one replaced in, or deleted from, `CSS.highlights` (reproduced in the `.app`)
- 2026-12-23 · P4 · `preview.remoteImages: "block"` holds back media too, one URL at a time (a local video with a remote poster still plays); the setting keeps its name · `EDITOR_SPEC.md` §7, §13.3
- 2026-12-23 · P4 · Finder Search: a hidden or unlisted file only when its whole path is typed · read from the disk, the index doesn't hold it · `FINDER_SPEC.md` §4.2
- 2026-12-23 · P4 · Rich visual harness parses the whole text before measuring (`forceParsing`) · CodeMirror's idle parser stops after 3 s of work without focus, reached under load
- 2026-12-23 · P4 · Baselines `rich-90-readme-mdv-*` replaced: the committed ones (CI, gate Rich) were themselves captured half parsed (no code colors, last bullets as source) · made locally, CI confirms at the gate PR
- 2026-12-23 · P4 · Find also repaints the whole article when its marks change (an invisible `background-position`) · WebKit draws a highlight at the line's height but repaints only the text box of a cleared range: strips stayed above and below (owner check)
- 2026-12-23 · P4 · Tests build editor states through `parsed()` (`test-state.ts`) · a new state parses for 20 ms at most: under load, a partial tree and random failures (30 tests fail with a clock that always cuts it)
- 2026-12-23 · P5 · `Mod+A` levels: `blockScope` (`select-block.ts`) in the same facet as the Rich cell, at low precedence · fence content starts after the container's indentation (a command in a list item copies clean); blank lines only = empty; blocks written inside a ```` ```md ```` fence are its text · `EDITOR_SPEC.md` §5.1, `RICH_SPEC.md` §6
- 2026-12-23 · P5 · Front matter comments: raw lines scanned beside the parser, then the text without them parsed again: other data = no comment shown · no lexer to trust for multi-line strings; TOML keys after the first `[table]` aren't scanned · `EDITOR_SPEC.md` §7
- 2026-12-23 · P5 · `<details>` is a `Mod+A` level (owner check; the brief had all raw HTML select the document) · the tags are paired by hand over the tree's HTML nodes, inside one quote / list item / document: markdown has no node around them · `EDITOR_SPEC.md` §5.1
- 2026-12-23 · P6 · Closed folders in Open Recent and `window.reopenClosed`: one path with `pome dir/` (`requests::serve`), one opening at a time · a command repeated quickly would open the same folder twice · `EDITOR_SPEC.md` §4.1, §4.2
- 2026-12-23 · P6 · File → Open Recent is read in a thread, then filled on the main one; the latest refresh wins · it now also follows windows opening, closing and changing root, and a folder may be on a slow volume
- 2026-12-23 · P6 · Clear Recently Opened also forgets the folders' tabs, so `pome dir/` and a Dock launch start as new; enabled whenever there is something to forget, listed or not · `EDITOR_SPEC.md` §4.2, §11
- 2026-12-23 · P6 · Reopen Closed Window with no window and nothing to reopen does nothing · a toast needs a window, opening one only to say so is worse
- 2026-12-24 · P6 · `Mod+R` lists folders only (owner check; the brief had folders, then files); File → Open Recent keeps both; the command id stays `file.openRecent` · the finder already lists a root's recent files, and `Mod+R` `Enter` now reopens the last closed folder · `EDITOR_SPEC.md` §4.2
- 2026-12-24 · P7 · Outline panel is not a pane of the tree: `Views` keeps a width free on its left (`left`), asked at each layout; one function (`outlineBlocked`) says where it can't show · panes, `F6` and Split stay as they were · `EDITOR_SPEC.md` §5.6
- 2026-12-24 · P7 · The panel parses the rest of a big document itself, 15 ms at a time, once typing pauses; the old list stays until it is done · CodeMirror stops parsing ~100 000 characters after the viewport, the last headings would be missing
- 2026-12-24 · P7 · Toggling it in Zen answers with a toast, elsewhere in the status bar · Zen hides the status bar · `EDITOR_SPEC.md` §5.6
- 2026-12-24 · P7 · The outline is resizable (owner check; the brief had a fixed 240 px): `editor.outlineWidth`, 180–400, at least 480 px left to the text, saved when the drag ends · a setting, as `editor.outline`: shared by every window, and settable without a mouse · `EDITOR_SPEC.md` §5.6, §11
- 2026-12-24 · planning · P8–P10: Catppuccin, Flexoki, Gruvbox (among 26 mockups); `system` stays GitHub only; official accents kept even below 4.5:1 (Catppuccin Latte 4.3), as Solarized · owner
- 2026-12-24 · P8 · A theme = 16 colors (`themes/colors.ts`), every token derived (`tokens.ts`), exceptions as `overrides`; stylesheets generated and committed, a test fails when stale · static CSS as before: nothing in the main bundle, no flash; Solarized's values checked equal one by one
- 2026-12-24 · P8 · GitHub stays the stylesheets' default, not a definition · its colors live in vendored CSS (`github-markdown.css`, highlight.js) and in the media rules `system` needs
- 2026-12-24 · P8 · Code colors of the other themes: highlight.js's base16 roles filled from the definition (`css.ts`), `hljs-solarized.css` dropped · one mapping for every theme
- 2026-12-24 · P9 · Catppuccin, Flexoki, Gruvbox values checked against their repositories (all MIT); not official: Flexoki's faint shade, one or two steps stronger (comments), and every tint derived · `EDITOR_SPEC.md` §10
- 2026-12-24 · P9 · Gantt: active and done bars are tints in the new themes · Mermaid writes on them in the text color, unreadable on a full accent (Solarized kept as it was)
- 2026-12-24 · P10 · The theme list previews on the window 60 ms after the highlight stops moving · a held arrow would restyle everything and redraw each diagram at every row · `EDITOR_SPEC.md` §10
- 2026-12-24 · P10 · `theme.cycle` = light / dark within the family (id kept); from `system` the side not shown, `system` itself only from the list · stepping through eleven themes is no use; owner · `EDITOR_SPEC.md` §10, `RENDERING_SPEC.md` §3, §16
- 2026-12-24 · P10 · One command per theme stays, `unlisted`: not in the palette · eleven rows hid "Change Color Theme…"; existing keybindings keep working · `EDITOR_SPEC.md` §10
