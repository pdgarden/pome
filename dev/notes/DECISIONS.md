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

## Current phase (gate 0.1 → Phase 8)

- 2026-12-07 · plan · Rich view (backlog, gate 5) becomes Phase 8, Windows / Linux Phase 9 · owner uses macOS daily; Phase 9's per-engine CI / baselines then cover Rich in one pass · `RICH_SPEC.md` §13
- 2026-12-07 · plan · Rich = CodeMirror decorations / widgets over the markdown source, not a block editor (ProseMirror / Tiptap) · no reformatting, shared undo / commands / state with the Editor · `RICH_SPEC.md` §2
- 2026-12-07 · plan · Rich built on `main` behind `rich.enabled` (off until its gate), not on a long-lived branch · `main` stays releasable for 0.1.x, no big merge, owner can use it daily · `RICH_SPEC.md` §3
- 2026-12-08 · plan · Superseded: Phase 8 on one local branch `feat/rich-view` (commit per step, `npm run ci:local` before each, one non-squashed PR at the gate), still behind `rich.enabled` · owner: PR + CI per step slows the phase · `RICH_SPEC.md` §3, `AGENTS.md`
- 2026-12-08 · 32 · **Go** for Phase 8 as specified; grid kept (35) with the §14 fallback approach; no scope cut · every §14 row passed or has a cheap fix · `RICH_SPEC.md` §14
- 2026-12-08 · 32 · Block ranges: as specified (complex blocks keyed on the render's `data-src-line/-end`, Lezer for inline / line prefixes); a `$$` Lezer block parser and "HTML block group = render range" in 34 · Lezer and comrak agree except `<details>` groups, `$$`, footnotes
- 2026-12-08 · 32 · Cursor / IME: span reveal kept (no whole-line fallback) · arrows, `Backspace`, dead keys fine in WKWebView; decorations frozen while `view.composing`; Japanese / press-and-hold → owner check · `RICH_SPEC.md` §4
- 2026-12-08 · 32 · Block widgets: a `StateField` (block decorations can't come from a plugin) + an `↑` / `↓` key handler (CodeMirror moves over a block widget as one unit) · spike, happy-dom + UI · `RICH_SPEC.md` §5
- 2026-12-08 · 32 · Grid: cells edit through the main selection (source styled as a grid, pipes hidden), with a `Tab` / `Shift+Tab` handler and the caret clamped in cells; no nested `contenteditable` · one caret / history, IME and undo free; nested cells went stale on `Mod+Z` · `RICH_SPEC.md` §6
- 2026-12-08 · 32 · Key-to-screen: as specified (viewport decorations) · prototype +1 ms p50, p95 unchanged (~20 ms, the Editor's next-frame tail, above 16 as today); coarser updates not needed
- 2026-12-08 · 32 · Memory: engines in the main window kept (no iframe drawing) · Editor + prototype 423 / 236 MiB (plain / reclaimed) < Split 473 / 293 on `rich-2000`
- 2026-12-08 · 32 · WebKitGTK: not run (VM, owner's list in brief 32) → noted for Phase 9 (37), same fallback as WKWebView if it fails
- 2026-12-08 · 32 · 0.1.x reading `rich`: accepted as is, no 0.1.x fix (owner) · falls back to `defaultView` (`auto`), an unknown `defaultView` warns; only a downgrade produces it · `RICH_SPEC.md` §3
- 2026-12-08 · 33 · Rich = a 5th `View` value showing the editor pane; one `rich` compartment (lazy extension) switched with the display compartment in one transaction · state untouched, Editor ↔ Rich keeps the top line by the existing snapshot · `RICH_SPEC.md` §2, E §6
- 2026-12-08 · 33 · `rich.enabled` off: `usableView` maps `rich` → `editor` (CLI, `defaultView`, per-file view and Zen); the menu item is removed / inserted by `set_menu_checks` (key present = shown); JSON tabs never Rich · E §6, §11
- 2026-12-08 · 33 · Inline + line-prefix decorations from one tree pass over the viewport (`rich/decorate.ts`), one line decoration per line (indents in em, quote bars as a background); `[text]` without a definition stays text; `[^n]` numbered by first reference · `RICH_SPEC.md` §4, §5
- 2026-12-08 · 33 · Emoji `:name:` drawn from the render's own table (`emojis` crate, comrak's, via `emoji_shortcodes`), async and cached · no table in the frontend bundle
- 2026-12-08 · 33 · Alerts have no icon in Rich (the Preview has none either) · `RICH_SPEC.md` §5
- 2026-12-08 · 33 · Column selection moved into the display compartment (off in Rich); link underline through `--syn-link-decoration` (none in Rich) · `RICH_SPEC.md` §9
- 2026-12-08 · 33 · `bench/measure-macos.mjs typing` runs on a temp `HOME` with `--view` (default split) and `rich.enabled`; `--rich` = Editor then "View: Rich" · the real `HOME`'s view ate keys (32)
- 2026-12-08 · 33 · Owner check: a blank line with a cursor keeps its full height (the caret was ~half height on short blank lines); bullets drawn in CSS and the task box drawn like the Preview's (native glyphs / checkbox differed) · `RICH_SPEC.md` §8
- 2026-12-08 · 34 · Rich render: one stream per tab (`rich:<id>`, the Preview's debounce / scheduler), running only while the tab is shown in Rich; same-source rule by the common prefix / suffix of rendered vs current text (no hash), an edited block stale until the next render · `RICH_SPEC.md` §2
- 2026-12-08 · 34 · `$$` blocks and inline math (`$x$`, `$$x$$`, `` $`x`$ ``) parsed in the editor's language for every view (comrak's rules): Lezer / comrak agree on `$$`, the insert picker excludes math by node; main +1.7 KB · `RICH_SPEC.md` §2
- 2026-12-08 · 34 · Only top-level render blocks are replaced (nested tables / `$$` stay styled source); images and inline math drawn from the source with the Preview's resource / remote rules and Temml cache, not from render HTML · `RICH_SPEC.md` §2
- 2026-12-08 · 34 · Single click on an image / diagram reveals after ~350 ms (double-click zooms); `<summary>` clicks toggle; zoom = the Preview's `Zoom` in the main window (`useIn`), `Mod+Click` on an image zooms in Rich · `RICH_SPEC.md` §5
- 2026-12-08 · 34 · Revealed display math / Mermaid: the result under the source follows renders (debounce), keeping the last good one on errors; inline math popup live per keystroke (local Temml) · `RICH_SPEC.md` §5
- 2026-12-08 · 34 · Large file in Rich: a tab banner, no "Render anyway" (Preview's pause notice lives in its pane) · `RICH_SPEC.md` §10
- 2026-12-08 · 34 · Main bundle +2.8 KB (phase +5.5 vs Rich §10's ≤ 5): the math parser must be in the editor's language; per-tab render setup moved into the Rich chunk
- 2026-12-08 · 34 · Owner check: `<summary>` mousedown kept from CodeMirror (its cursor move revealed the source before the click could toggle); open `<details>` remembered by summary text; code lines' background translucent (the selection layer is drawn under the lines, an opaque box hid it); Mermaid widget shows a `mermaid` label on hover · `RICH_SPEC.md` §5
- 2026-12-08 · 35 · Grid = the cursor's top-level table only: away it stays the render's widget (a real `<table>` with `<th>`, §10), in a list item / quote styled source; hover controls shown while a cell is edited · `RICH_SPEC.md` §6
- 2026-12-08 · 35 · Grid layout (`rich/grid.ts`): each row line is a CSS grid with one column template (weights from content widths), cells are the lowest-precedence marks (outer to inline marks), the delimiter row a replace across its line break; one leading space kept as padding, trailing spaces hidden except in the edited cell, so typing / IME never changes what is hidden
- 2026-12-08 · 35 · Caret clamp = a selection-only transaction filter (keyboard moves stop at the cell edge first, clicks land in the cell hit; at a cell's end the caret sides with its text, `assoc -1`); deletions clipped to the cell, paste escaped (`\|`, `<br>`); `Backspace` / `Delete` at an edge do nothing · `RICH_SPEC.md` §6
- 2026-12-08 · 35 · `Tab` precedence in a cell: completion popup, then snippet fields, then the grid (`Prec.highest`), ahead of the Editor's `Tab` chain (20); grid `Tab` selects the next cell's content (no format), `Esc` / `↓` / `→` out of a table ending the document add a line · `RICH_SPEC.md` §6
- 2026-12-08 · 35 · Table edits (format, row / column, alignment) carry `isolateHistory`: their own undo step in the Editor too (typing right after a `Tab` format no longer joins it); new palette commands: align column left / center / right / none, "Edit as Source (Rich)" · E §5.3
- 2026-12-08 · 35 · A "row that can't map to cells" = a blank row line or an invalid delimiter row (Lezer never produced one in tests): the table stays source; extra cells past the header's are hidden, missing ones drawn as hatched boxes (not navigable)
- 2026-12-09 · 35 · Owner check: `Esc` in a cell selects the cell (arrows then move cell to cell, `Esc` again leaves); Select All = the cell first, through a `selectAllScope` facet on `edit.selectAll` (rebindings and the menu keep it); clicks and drags over the grid use the browser's caret hit test inside the cell box under the pointer (`mouseSelectionStyle`; CodeMirror's `posAtCoords` doesn't follow the grid layout: next cell's start or the document's end, which broke drag selection in a cell) · `RICH_SPEC.md` §6
- 2026-12-08 · 35 · Main bundle +1.5 KB (table ops at a cell, alignment / source commands): phase +7.0 vs ≤ 5 → trim in 36
- 2026-12-09 · 36 · Slash menu = a second opener of the insert session (`insert-trigger.ts`): a `slashMenu` facet set by the display compartment (Rich + `rich.slashMenu`), `/` typed alone at the start of an empty block, one undo step as `;;` · `RICH_SPEC.md` §7
- 2026-12-09 · 36 · An empty list item / quote line turns into the picked block (marker replaced; list items keep indent and quote markers), with `/` and `;;` alike · Notion's "turn into"; `- ` + a heading was invalid markdown · `RICH_SPEC.md` §7
- 2026-12-09 · 36 · An alias typed in full ranks its item first (`note` → Note alert, footnote alias now `reference fn`) · Notion names must land on their item, fuzzy put Footnote first · `RICH_SPEC.md` §7
- 2026-12-09 · 36 · Fold chevron = a heading line widget (left margin, left of the revealed `##`), shown on hover / when folded, click toggles via fold effects (cursor kept); column selection: nothing to convert (already one range per line) · `RICH_SPEC.md` §9
- 2026-12-09 · 36 · `rich.revealAll` = every span and line counted as touched (markers, prefixes, fences, rules, alert titles as source); images, math, emoji, footnote numbers and complex blocks stay drawn · `RICH_SPEC.md` §10
- 2026-12-09 · 36 · Rich visual harness = the app's editor + Rich extension in a test page (`app/visual/rich.html`, own Vite build), not `main.ts` with Tauri mocked · ~40 shell commands to fake; the baselines guard Rich's CSS / DOM · `RICH_SPEC.md` §8
- 2026-12-09 · 36 · Rich baselines: local ones written when missing and git-ignored (`rich-*`) until the gate PR, where CI's `update-visual` makes the reference ones · no local-WebKit PNGs in history to replace
- 2026-12-09 · 36 · Palette table ops (rows, columns, alignment) moved to a lazy `md-table-ops.ts` (−1.5 KB main): handled when the cursor is in a table, run once loaded; the grid imports them in its chunk
- 2026-12-09 · 36 · Auto save `afterDelay` waits while a completion popup is open: its final newline at the cursor (end of file) closed the picker / slash menu ~1 s after `;;` or `/` (owner feedback) · `EDITOR_SPEC.md` §4.2
- 2026-12-10 · gate G2 · Rich: a setext underline of a lone `-` / `- ` under a cursor is drawn as a list item in progress (paragraph above, normal size), not an h2 with a tiny underline: typing `text`, Enter, `- ` flashed a heading until the item's text came (owner feedback) · `RICH_SPEC.md` §5
- 2026-12-10 · gate G3 · Rich selection kept as CodeMirror draws it (full-line rectangles over the 24 px side padding): a clamp to the text column was built (`139d5ab`) and reverted, the owner preferred the old look · no spec change
- 2026-12-10 · gate G4 · Slash menu / completion popup restyled as the owner's pick "C · Compact" among 4 proposals (`dev/archive/slash-menu-proposals.html`): theme colors instead of CodeMirror's fixed grey / navy, drawn glyphs (inline SVG in the lazy picker chunk), markdown pill; the per-item hints dropped (the `5x3` size hint too: in the guide); alert colors now shell tokens `--alert-*` (rich.css uses them) · `EDITOR_SPEC.md` §10, `RICH_SPEC.md` §7
- 2026-12-10 · gate G1 · Views Editor | Rich | Split | Preview; Zen a per-tab toggle over Editor / Rich (`when` clause: not offered in Split / Preview, which turn it off; `Esc Esc` keeps the view); per-file `zen` now a boolean (a pre-G1 view string reads as on, the stored `view` already was the shown one) · `EDITOR_SPEC.md` §4.1, §6, §11, `RICH_SPEC.md` §3
- 2026-12-10 · gate G1 · Default keys `Mod+1` Rich (`richEnabled`), `Mod+2` Preview, `Mod+Alt+K Z` Zen; no `Mod+1` → Editor fallback with Rich off (the View menu would show `⌘1` on two items); e2e `views` binds Editor / Split in `keybindings.json`, `e2e:memory` binds its old digits · `EDITOR_SPEC.md` §6
- 2026-12-10 · gate G1 · Compact switcher = the view's name; its menu is a native popup (`@tauri-apps/api/menu`, like the tab menu) with check items, the effective accelerators and Zen; `defaultView` default `rich` (Editor while Rich is off), `auto` → `rich` below 1100 px at once (Rich §3's "one release later" dropped by the owner) · `EDITOR_SPEC.md` §6, `RICH_SPEC.md` §3
- 2026-12-11 · gate · Owner request: "View: Cycle Views" follows a `cycleViews` setting (default `["rich", "preview"]`, owner's pick; replaces the fixed Editor / Split / Preview cycle), default key `Mod+;` (owner's pick; free in pome, CodeMirror and the menus; `` Cmd+` `` stays macOS's next window) · `EDITOR_SPEC.md` §6
- 2026-12-11 · gate · `rich.enabled` default `true` (fallback `true` in the frontend before settings load); the setting stays as the way to turn Rich off; e2e `rich-views` now turns it off then on · `EDITOR_SPEC.md` §11, `RICH_SPEC.md` §3
