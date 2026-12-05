# 17 — Jumps & view switching

> Brief for one Claude Code session. Run with: *"Implement `plan/17-jumps-view-switching.md`"*.

## Goal

Move between source and rendered output directly: double-click (or `Mod+Click` on non-link content) in the preview puts the editor cursor on the clicked word's source and focuses the editor, switching Preview → Split if needed; "Reveal in preview" scrolls the preview to the cursor's block and flashes it; and switching views (`Mod+1` / `2` / `3`, status bar, cycle) keeps the reading position instead of losing it. Closes Phase 3 on top of step 16's mapping.

## Read first

- `EDITOR_SPEC.md` §9 "Jump to source", "Jump to preview", §6 "Switching view keeps the position", "Focus", "The preview is built even in Editor view only when needed", §7 "Focus and views", §12 (chord `Mod+Alt+K`)
- Earlier decisions (`grep "· NN ·" docs/decisions/*.md`): **02** (positions: top-level and inner `data-src-*`, inline tags carry none), **06** (views, focus, `F6`, keymap chords), **08** (per-file state: editor scroll line, preview line restored after first render), **11** (programmatic scrolls instant), **13**–**14** (zoom viewer, single-key `when`, clicks the preview already handles: anchors, footnote popovers, zoom, code bar buttons), **15** (link click handler, never navigate), **16** (mapping module, driver lock, cursor marker)
- Code: step 16's sync / mapping module, `app/src/views.ts`, `app/src/main.ts` (view commands, file state), `app/src/preview.ts` (`topLine`, `scrollToLine`, pending line after first render), `app/preview/main.ts`, `app/preview/links.ts`, `app/preview/zoom.ts`, `app/src/keymap.ts`, `app/src/editor.ts`

## Scope

- In:
  - **Jump to source**: `dblclick` anywhere in the article, or `Mod+Click` (plain click keeps its current meaning: links, anchors, footnotes, zoom, buttons — `Mod+Click` on a link still follows the link) → the deepest element with `data-src-line` under the point gives the line range; the clicked word (`caretRangeFromPoint` + word boundaries) is searched in those source lines (whole word, case-sensitive then insensitive; if it occurs several times, the occurrence whose relative position in the source best matches the click's position in the rendered text); found → cursor at the word, else at the start of the block's first line. Editor focused, cursor scrolled into view (centered if it was off screen). From Preview view → switch to Split first. A double-click still selects the word in the preview for an instant: clear that selection.
  - Excluded targets: the zoom viewer, help overlay, find panel, toolbar, TOC sidebar, minimap, footnote popover (a double-click there does what it does today). Code blocks: map to the clicked code line when line numbers / `data-lines` allow (else block start + word search). Rendered math / Mermaid: block start.
  - Word-level choice: text matching in the source lines (no renderer change). Columns on inline nodes (spec §9 "where useful") are not added unless matching proves unreliable; record the choice in DECISIONS (and edit §9 if the wording needs it).
  - **Reveal in preview**: command `preview.reveal` "Reveal in Preview", key `Mod+Alt+K V`: scrolls the preview so the cursor's block (same target as the step 16 marker) is in view near the top third, and flashes it (short accent background fade, ≈ 600 ms, none with reduced motion — a static outline briefly instead). In Editor view it switches to Split first (the preview then renders and the reveal runs after the first paint). Focus stays in the editor.
  - **View switches keep the position** (spec §6), through the step 16 mapping:
    - Editor → Preview / Split: the preview shows the block containing the cursor at the cursor's height if the cursor is visible, else the topmost visible editor line's block at the top. When the preview was not rendered (Editor view), apply it after its first render (the pending-line mechanism of `preview.ts`).
    - Preview → Editor / Split: the editor shows the source line of the topmost visible preview block; cursor kept if inside the visible range, else moved to that line's start.
    - Split → Editor / Preview: the hidden pane follows the one that stays (already true with sync on; must also hold with `sync.scroll: false`).
    - Same rules for the status bar switcher, cycle view, and collapsing a pane by dragging (decision 06).
  - Per-file state: unchanged (it stores both positions); check that restoring after reopen still wins over these rules on startup.
- Out (later steps, don't build): palette UI (18; the command is registered and works by key); go to heading / outline (19, backlog); task checkbox click (backlog); tabs (22).

## Acceptance criteria

- [ ] Double-click on a word in a paragraph, a list item, a table cell, a heading, a blockquote, an alert: cursor lands on that word in the source (or the block start when the word isn't found), editor focused.
- [ ] `Mod+Click` on plain text jumps; on a link follows the link; plain clicks unchanged (links, `#` anchors, footnote refs, images → zoom, code bar buttons).
- [ ] From Preview view, a double-click switches to Split and jumps.
- [ ] `Mod+Alt+K V` reveals and flashes the cursor's block in Split, and from Editor view (switch + reveal after first render); reduced motion respected.
- [ ] `Mod+1` / `2` / `3` back and forth at mid-document (with sync on and off) keep the position per spec §6; switching from Editor view to Preview on a never-rendered preview lands on the right block.
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` / lint clean.

## Tests

vitest: word search in source lines (exact, case-insensitive, word with markdown markers around, repeated word picks the one nearest the clicked offset when the block is one line, not found → block start), target element choice (deepest `data-src-line`, excluded overlays), view-switch position rules as a pure function (cursor visible / not visible, each from → to pair), reveal target. Keymap entry for `Mod+Alt+K V`.

## Owner check

- In Split and Preview views, double-click words in prose, lists, tables, code blocks, headings; `Mod+Click` text vs links.
- Put the cursor deep in a long doc, `Mod+Alt+K V` in Split and from Editor view.
- Read in Preview view, `Mod+1`: the editor shows what you were reading; scroll the editor, `Mod+3`: the preview shows it. Same with sync turned off.
- Double-click in the zoom viewer, help, find field and TOC sidebar: they behave as before.

Checked by Claude on the release build (`mixed-2000`, scripted keys and synthetic mouse events, `debug.perf` lines): double-click on a paragraph word, a table cell, a heading, an alert, code (a code line, below the last line), from Split and from Preview view (→ Split); `Mod+Click` on text jumps, on a link follows it; `Mod+1` / `2` / `3` round trips with sync on (positions within 0.2 line, cursor moved only when off screen); `Mod+Alt+K V` in Split and from Editor view. **Not checked**: how it feels with a real mouse (synthetic double-clicks needed a pointer move first), the flash and its reduced-motion variant by eye, switches with sync **off**, overlays (zoom, help, find, TOC) on double-click, dragging the divider to collapse a pane, lists and nested quotes.

**Owner check passed** (2026-11-29).

## Notes and pitfalls

- `caretRangeFromPoint` is WebKit's API (`caretPositionFromPoint` is newer); both exist in recent WKWebView, use whichever the target (Safari 16) has, with a fallback to the block start.
- The rendered text differs from the source (entities, smart punctuation is off in comrak but emoji shortcodes, escaped characters, link text vs URL): match the word only, letters and digits, and fall back gracefully.
- The double-click's own text selection in the iframe would keep the preview's find / copy state: clear it with `getSelection().removeAllRanges()` after the jump.
- Focus moves from the iframe to the editor: go through the existing focus code (`views.focus`), so the pane border and the single-key `when` contexts update.
- View switches resize panes: read positions **before** the switch, apply them **after** layout (next frame), and let step 16's lock ignore the resulting scroll events.

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md` (why, link). Technical choice → `docs/DECISIONS.md` only.
- Numbers → the `docs/MEASUREMENTS.md` table (in place) + raw rows in `docs/archive/measurements-history.md`.
- Complete the **Owner check** section above with what wasn't checked.
- Update `PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step (**Review gate Phase 3**).
- Commit: `step 17: jumps & view switching`.
