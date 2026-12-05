# 14 — Minimap, find, shortcuts scope, print

> Brief for one Claude Code session (L: may need two). Run with: *"Implement `plan/14-minimap-find-shortcuts-print.md`"*.

## Goal

The last pieces of mdv's page: the minimap, find in page, the rules that keep single-key shortcuts out of the editor's way (focus scope, the `preview.singleKeyShortcuts` setting, `Mod+F` routing, the full `Esc` priority list), and printing the preview. After this step every `RENDERING_SPEC.md` section is implemented; 15 is performance and links.

## Read first

- `RENDERING_SPEC.md` §13, §15, §16, §18, §2 (minimap region `≥ 1000px`)
- `EDITOR_SPEC.md` §7 "Shortcuts scope" (setting, `Mod+F`, `Esc` list), "Front matter" (excluded from find counts and minimap text), §12 (no single key in the editor, webview print dialog disabled), §13.5 (screen readers, browse mode)
- `docs/DECISIONS.md`: 06 (dispatcher, `when`, iframe key forwarding, webview guard), 11 (hooks, `layoutChanged`, prefs), 12–13 (modes and content that change layout)
- `dev/reference/mdv/mdv.js` lines 248–446 (minimap, find), 526–533 (print), 559–616 (keyboard); `dev/reference/mdv/mdv.css` (`#mdv-map`, `#mdv-find`, `::highlight`, `@media print`)
- Code: `app/preview/` modules, `app/src/keybindings.ts`, `app/src/keymap.ts`, `app/src/webview-guard.ts`

## Scope

- In:
  - **Minimap** (R §13): canvas drawing scaled to the document width (expanded blocks included): text lines, headings in accent, code darker, code / table / diagram / image blocks, quote and alert borders, rules; UI never drawn; front matter drawn as a block, not text. Slider, proportional scrolling when taller than the screen, click to jump (centered), drag, section tooltip. Shown at `≥ 1000px` iframe width, `m` toggles (`preview.minimap`, default `true`). Redraw debounced `80ms` on resize, theme, toggles, mode changes, find, content size changes (11's `layoutChanged`) and after renders; canvas size capped. Redraw cost recorded on `mixed-2000.md`; if it shows on typing, redraw only on idle.
  - **Find in page** (R §15): `/` or the toolbar button (slot from 11), panel, case-insensitive substring over rendered text, `120ms` debounce, excludes UI, diagrams and front matter, cap `5000`, Custom Highlight API (fallback: selection), first current match at / below the top, `n/N`, `Enter` / `Shift+Enter`, scroll current into view (1/3 rule, horizontal inside code / tables), marks on the minimap, `Esc` / `×` clears. **Survives re-renders** (E §8): query kept, matches recomputed after each diff, current index kept as close as possible.
  - **Shortcuts scope** (E §7): setting `preview.singleKeyShortcuts` (default `true`); when off, the single-key bindings don't match (commands stay in the help overlay, the toolbar and, later, the palette). Ignore rules of R §16 (modifiers, typing in an input, zoom open) checked in the `when` / dispatcher, in one place.
  - **Focus in Preview view** (bug found in 13, owner: fix here): when the window opens in Preview view (`--view preview`, or a file whose saved view is Preview) or switches to it, keyboard focus goes to the preview, never stays in the hidden editor. Today typed keys edit the document unseen (and `e` also toggles `preview.tablesWide`). Same for Editor view: focus never left in a hidden preview.
  - **`Mod+F`** opens the find of the focused pane: preview find when the preview has focus; editor find otherwise (CodeMirror's default search panel until step 19's own panel; keep the binding in the registry).
  - **`Esc` priority** (E §7): zoom, help, find, then "focus back to editor" in Split. One handler, in that order.
  - **Print** (R §18): command `preview.print` (palette later; menu File → Print… on macOS, `Mod+P` stays free for Quick Open): prints the preview in the light theme with the print styles (hidden chrome, `11pt`, code wraps, tables whole, no page breaks inside blocks). Find how to print only the iframe in WKWebView (see pitfalls), record it.
- Out (later steps, don't build): editor find / replace panel and shared history (19), command palette (18), lazy work and `content-visibility` (15; but the minimap must cope with blocks whose size is estimated later), link handling (15).

## Acceptance criteria

- [ ] Minimap matches R §13 at ≥ 1000 px, hidden below, `m` persists; drawing follows theme and expanded blocks; typing in `mixed-2000.md` keeps key → paint p95 within step 11's figure (re-measure).
- [ ] Find: counts, navigation, wrap-around, horizontal reveal in a wide code block, minimap marks; editing the document keeps the panel open and the counts right.
- [ ] With `preview.singleKeyShortcuts: false`, `t` / `j` / `/`… type nothing and do nothing; toolbar and help still work. With the editor focused, no preview key ever fires (Split).
- [ ] Launch with `--view preview` and type letters: the document is unchanged (no render, no crash backup); `t` / `j` act on the preview. Same after `Mod+3` from the editor and on reopening a file saved in Preview view.
- [ ] `Mod+F` opens the right find; `Esc` order verified with all overlays open.
- [ ] Print (or print preview / PDF) shows only the document, light theme, print rules applied; the screen theme comes back after.
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` clean.

## Tests

vitest: match finding over text nodes (exclusions, cap, case folding), first-current-match rule, index kept after a re-render, `Esc` priority, `when` evaluation for the setting and the ignore rules, minimap geometry (doc → canvas scale, slider position, proportional offset) as pure functions. Manual list below.

## Notes and pitfalls

- **Printing from WKWebView**: `window.print()` is a no-op in some WKWebView setups; Tauri 2 has `Webview::print()` which prints the whole webview (shell included). Options: a print stylesheet in the shell that hides everything but the preview pane and sizes the iframe to its content; or print the iframe's document through a native call. Spike it first (small), pick the simplest that prints only the document, record it.
- Custom Highlight ranges are invalidated when the diff replaces nodes: recompute after each render rather than patching ranges.
- The minimap reads block positions; 15 introduces the shared position table: write the minimap so its geometry input is one function that 15 can switch.

## Finish

- Spec edits for behavior choices (e.g. the print command's place in the menus); technical choices → `docs/DECISIONS.md`.
- Manual check list for the owner: minimap (drag, click, tooltip, theme, `m`), find (`/`, counts, `Enter` / `Shift+Enter`, edit while open), `preview.singleKeyShortcuts` off, `Mod+F` in each pane, `Esc` order, Print.
- Update `PROGRESS.md` (status, log, next step).
- Commit: `step 14: minimap, find, shortcuts scope, print`.
