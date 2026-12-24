# P7 — Outline panel

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/P7-outline.md`"*.

## Goal

The Preview's "Contents" sidebar comes to the views where the owner writes: a panel on the left of Rich and Editor listing the headings, with the current section marked, a click to jump. Last step of Phase 9.6, then the review gate and `0.6.0`.

## Read first

- `dev/spec/EDITOR_SPEC.md` §4.1 (Zen), §5.6 (go to heading, outline), §6 (views), §10 (menus), §11 (settings), §13.1 (entry size), §13.5 (UI zoom); `dev/spec/RENDERING_SPEC.md` §6 (TOC look); `dev/spec/RICH_SPEC.md` §3
- Earlier decisions: **11** (TOC port), **19** (go to heading, stops), **26** / **gate G1** (Zen), **44** (toggles with checkmarks): `grep "· 11 ·\|· 19 ·\|· 26 ·\|· gate G1 ·\|· 44 ·" dev/notes/decisions/*.md`
- `dev/notes/MEASUREMENTS.md` summary table (typing, main bundle)
- Code: `app/src/headings.ts` (`sourceHeadings`, `jumpTo`), `app/preview/toc.ts` (`tocTree`, `tocSignature`), `app/src/layout.ts`, `app/src/main.ts` (panes, toggles), `app/src/shell.css`, `src-tauri/src/settings.rs`, `src-tauri/src/menu.rs`

## Scope

- In:
  - **Panel** left of the editor pane, in Editor and Rich, fixed width (240 px), titled "Contents": the h1–h3 as a nested list, with the look of the Preview's sidebar in each theme. Long titles are cut with an ellipsis (tooltip: the whole title). It scrolls by itself.
  - **Off by default.** `view.toggleOutline` "View: Toggle Outline", `Mod+Shift+E`, palette and View menu (checkmark). It writes the setting `editor.outline` (default `false`), so it is remembered and shared by every window, live.
  - **Not shown** in Split and Preview (the Preview keeps its own, `t`), in Zen, and in a window narrower than 800 px. The setting doesn't change: the panel comes back by itself. Toggling it where it can't show says so in the status bar.
  - **Current section**: the last listed heading at or above the cursor, in the accent color, kept visible in the panel. None before the first heading.
  - **Click**: the cursor goes to the heading, scrolled near the top, with a stop for back / forward (`jumpTo`); the focus returns to the editor. A folded section around it is unfolded.
  - **Live**: rebuilt after typing pauses (~150 ms), only when the headings changed; positions follow edits in between. No headings: "No headings".
- Out (later steps / backlog, don't build): a minimap in Rich (backlog: owner, 2026-12-23); resizing or moving the panel to the right; h4–h6; filtering (`Mod+Shift+O` does it); folding inside the panel; reordering sections by drag; following the scroll instead of the cursor; a place in the `F6` cycle.

## Acceptance criteria

- [ ] `Cmd+Shift+E` shows / hides it in Rich and Editor; its state survives a restart; Zen hides it and brings it back.
- [ ] Adding, renaming, deleting a heading updates the list; headings in code and front matter aren't listed.
- [ ] Moving the cursor marks the right section; a click jumps there, `Ctrl+-` goes back.
- [ ] Rich's text column stays centered in the room left, and the grid, zoom viewer and popups are placed right with the panel open.
- [ ] Typing latency unchanged with the panel open on the 2 000-line document (A/B); the panel is a lazy chunk, main bundle ≤ +1.5 KB.
- [ ] `npm run ci:local -- --visual` and `npm run e2e` green.

## Tests

- vitest: current section from a position (before the first heading, h4 between two), same signature = no rebuild, positions mapped through edits, when it shows (view × Zen × width); DOM: click, unfold, long titles as text (never HTML).
- Rust: `editor.outline` in the schema (fixture regenerated: `UPDATE_SCHEMA=1`), menu checkmark.
- E2E: toggle from the key, setting on disk, the panel gone in Split.

## Owner check

- Write in Rich with the panel open on a long document: useful, or in the way? Width right?
- Click around, `⌃-` back; Zen on and off; narrow the window.
- Each theme: does it look like the Preview's sidebar?

Checked by Claude in the release `.app`: the key, the setting on disk, a restart, Split / Zen hiding it and bringing it back, a new heading in the list (E2E `outline`); screenshots in GitHub light / dark and Solarized dark, the emoji popup, a 790 px window. Left to you, with a real mouse and your documents:

- Click a heading far away, then `⌃-`; click one inside a folded section.
- In Rich with the panel open: type in a table, open an image or a diagram in the zoom viewer.
- `⇧⌘E` in the middle of a long document: does the text stay where it was?
- `⇧⌘E` in Split: the status bar says "Outline: on (in the Editor and Rich)". Clear enough?
- Two windows open: the panel shows in both. Is that what you want?

## Notes and pitfalls

- `sourceHeadings` may parse for up to 200 ms on a big document: never on a keystroke; take the tree as it is and refresh once the parser is done.
- `app/preview/toc.ts` works on rendered headings (`id`): share the pure tree part, not the class.
- The heading text is document content: `textContent` only, never logged.
- Settings toggles written from two windows: go through the same path as `view.toggleLineNumbers`.
- Check that `Mod+Shift+E` types nothing on the layouts of the keyboard tests.

## Finish

- Spec: E §5.6 (outline: now a must, both views, as built), E §6, E §10, E §11 (`editor.outline`), Rich §3; `docs/guide.md`; `npm run docs:shortcuts`. One line each in `dev/notes/DECISIONS.md`. Numbers in `dev/notes/MEASUREMENTS.md`.
- Complete the **Owner check**; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log, next step **Review gate Phase 9.6**.
- `npm run ci:local`, then commit on `feat/phase-9.6`: `feat(editor): outline panel (step P7)`. Don't push.
