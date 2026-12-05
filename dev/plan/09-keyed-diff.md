# 09 — Keyed DOM diff

> Brief for one Claude Code session. Run with: *"Implement `plan/09-keyed-diff.md`"*.
> Pulled forward by step 05: done right after Phase 0, before 06.

## Goal

The preview stops replacing its whole DOM on every render. Each render is matched against what is already on screen **by top-level block**: unchanged blocks stay as the same DOM nodes (only their `data-src-*` move), new blocks are inserted, old ones removed, and the scroll stays anchored on the block at the top of the view. Why now: step 05 measured the full `innerHTML` apply at ≈ 32 ms on the main thread (2 000-line doc), which pushes key → paint p95 to 36–41 ms (target < 16). It is also the base the mdv port (11), lazy highlighting (12) and sync (16) build on: they all need blocks that survive a render.

## Read first

- `EDITOR_SPEC.md` §8 (whole "Live update": keys, matching, consequences, scroll anchoring, last good render), §8.1 steps 6–7, §9 first bullet (the `data-src-*` contract), §13.1 "Preview" (first bullet only), §13.4 "Preview diff"
- `docs/DECISIONS.md` (step 02 positions / top-level wrapping, step 04 render thread and apply rules, step 05 go-with-conditions), `docs/MEASUREMENTS.md` (step 05 rows: what to beat)
- Code: `crates/pome-render/src/positions.rs` (where top-level boundaries and `data-src-*` are written), `src-tauri/src/preview.rs` (render command, payload), `app/src/preview.ts` (scheduler → `show`), `app/preview/main.ts` (`show`, `setError`), `app/preview/resources.ts`, `app/src/bridge.ts`

## Scope

- In:
  - **Block list from Rust.** `pome-render` exposes the render as a list of top-level blocks `{ key, line, end, html }` alongside (or instead of, on the preview path) the whole `html`. `html` of a block is its outer HTML **without** its own top-level `data-src-line/-end` (the frontend sets them); inner `data-src-*` (li, tr, nested blocks) stay absolute. `key` = hash of the block HTML with **all** `data-src-*` removed. The CLI / export / snapshot path keeps the whole `html`; a test guarantees both describe the same document. `render_preview` sends only the block list (+ `renderMs`), not both.
    - Why in Rust: the frontend then parses only the HTML of **new** blocks, instead of parsing 160–220 KB into a template on every render (most of today's apply cost). Record this in `docs/DECISIONS.md`.
  - **Diff in the iframe** (`app/preview/diff.ts`, pure DOM function on a container, testable under happy-dom):
    - keep the previous block list (key per element, e.g. a `WeakMap<Element, …>` or a parallel array);
    - trim the common prefix and suffix by key, then match the middle by key (duplicate keys allowed: queue per key) and keep the longest increasing run of matched old positions (LIS, O(n log n)); everything else is removed / inserted. The §8 wording "longest common subsequence" is satisfied by this (same result on typical edits, no O(n²) on a big paste);
    - matched blocks: same DOM node; update top-level `data-src-line/-end`, and shift inner `data-src-*` by the block's line delta only when the delta is non-zero;
    - new blocks: parse their HTML in an inert `<template>`, `rewriteResources` on that fragment only, insert;
    - when the resource resolver's folder changes (Save As elsewhere) or the previous state is unknown: full rebuild (same code path, empty old list).
  - **Scroll anchoring** (§8): before patching, find the first top-level block whose bottom is below the top of the viewport, remember it and its offset; after patching, restore that offset on the same node, or on the nearest surviving block before it if it was removed. Replace the current "same pixel offset" code. (WebKit has no `overflow-anchor`; do it by hand.)
  - **Last good render + error badge**: keep the step 04 behavior (a failed render applies nothing, badge shown). New: an exception inside the diff falls back to a full rebuild from the new block list and logs the error; it never leaves a half-patched or blank preview.
  - **`PreviewApi`**: `show(html, …)` becomes `show(blocks, …)` (or `apply`); return value gives timings and counts for the perf log.
  - **Perf log**: the `render #N` line adds `diff kept / inserted / removed` and the apply ms (now diff + DOM). The `debug.perf` key-to-screen summary already exists (step 05).
  - **Re-measure** with `bench/measure-macos.mjs` (typing and startup) and record in `docs/MEASUREMENTS.md`, updating the §13 table of step 05: key → paint p95, preview update, startup, memory (step 05 asked to re-measure startup and memory after 09).
- Out (later steps, don't build):
  - large-file preview pause > 5 MB (07); `content-visibility`, lazy highlight / Mermaid / IntersectionObserver, caches (12, 13, 15);
  - per-block mdv behavior run on new elements (Wrap / Expand, copy buttons, anchors: 11–12) — but leave a clear hook: one place where "new blocks inserted" is known;
  - TOC rebuild from `headings`, minimap, find highlights (11, 14), footnote popover / zoom closing (13);
  - change sets instead of full text over IPC (backlog);
  - views and Editor view not rendering (06).

## Acceptance criteria

- [ ] Typing one character in a paragraph of `bench/docs/mixed-2000.md` replaces **one** block in the DOM (others are the same nodes: checked in a test and visible in the perf log as `kept ≈ n-1 · inserted 1 · removed 1`).
- [ ] Apply (diff + DOM) on such an edit p50 < 5 ms on `mixed-2000.md` (release build, M3), down from 31–32 ms.
- [ ] Key → next paint while typing re-measured and recorded; target p95 < 16 ms. If it is still over, the log says where the time goes (don't chase it beyond this step's scope: record it, the owner decides).
- [ ] Editing near the top of the document while the view is scrolled into the middle: the preview doesn't jump (same block at the same offset); deleting the block at the top of the view anchors on the previous one.
- [ ] Property test: for random sequences of block lists (inserts, deletes, moves, edits, duplicate keys, line shifts), the diffed container's `innerHTML` equals a fresh full build of the last list, including every `data-src-*`.
- [ ] Rust test on the snapshot corpus: blocks concatenated with their positions reproduce the whole `html` exactly; equal blocks at different lines get equal keys; any visible change gets a different key.
- [ ] Relative images still resolve (rewrite applied to new blocks only; an unchanged image block doesn't reload).
- [ ] A render failure still shows the last good preview with the badge.
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `npm run typecheck` / `npm run lint` clean.

## Tests

- **Rust** (`pome-render`): block-list ↔ whole-`html` equivalence over the corpus; key stability under line shifts (same doc with blank lines prepended); key changes on content changes; `preview.rs` payload test updated.
- **vitest + happy-dom** (`app/preview/diff.test.ts`, `// @vitest-environment happy-dom` at the top since the default environment is `node`):
  - unit cases: no-op render (zero DOM mutations), edit one block, insert / delete at start / middle / end, swap two blocks, duplicate keys (`<hr>`, identical paragraphs), all-new list, empty list;
  - node identity: kept blocks are `===` the old nodes;
  - inner `data-src-*` shift on a line delta;
  - property test with a seeded generator (no new dependency needed; `fast-check` is fine if preferred — record it): random edit sequences, compare with a fresh build;
  - fallback: a throwing step inside the diff ends in a full rebuild.
  - scroll anchoring: happy-dom has no layout, so test the anchor **choice** with a stubbed `getBoundingClientRect`; the real behavior is in the manual check.
- **Manual check list** (below).

## Notes and pitfalls

- Hash: a fast non-crypto 64-bit hash (e.g. FxHash / `std::hash` with a fixed seed). Don't send it as a JSON number (> 2⁵³ loses bits): hex string, or two u32. Collisions: harmless if the diff also compares the block HTML string on a key match in debug builds / tests; decide and record.
- Key ≠ position: a block's key must not change when only its line changes (that's the whole point). Check that `positions.rs` hashes the HTML **before** writing `data-src-*`, or strips them consistently, inner ones included.
- The footnote section and the step 02 `<div>` wrappers are ordinary top-level blocks; a `<details>` spanning several markdown blocks is one block (§8).
- Inner `data-src-*` shift: an edit near the top shifts every block below. Shifting is a `querySelectorAll('[data-src-line]')` per moved block; measure it on `mixed-2000.md`. If it costs more than ~3 ms per render, **stop and ask** before changing the §9 contract (e.g. inner positions relative to their block): that is a behavior / API change for steps 16–17.
- Don't touch text nodes inside kept blocks; no `innerHTML` on the container after the first render.
- Supersede rules of step 04 stay: a result older than the last applied one is dropped before reaching the diff.
- Keep `app/preview/` free of app-side imports beyond `bridge.ts` types (the iframe is its own bundle).

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md` (why, link). Technical choices (block list from Rust, hash, LIS, anchor rule) → `docs/DECISIONS.md` only.
- Measurements → `docs/MEASUREMENTS.md` (rows + the §13 table).
- Manual check list for the owner:
  - type fast in the middle of `bench/docs/mixed-2000.md` with the preview visible: no stutter; `POME_DEBUG_PERF=1` log shows small applies and `kept / inserted / removed`;
  - scroll the preview to the middle, add / remove lines at the top of the editor: the preview stays put;
  - delete the paragraph currently at the top of the preview: no jump to the start;
  - a doc with images (`bench/docs/readme/README.md`): images don't flicker / reload while typing elsewhere;
  - paste a large block, undo it: the preview follows correctly;
  - Save As into another folder with relative images: they still resolve.
- Update `PROGRESS.md` (status, log, next step → 06).
- Commit: `step 09: keyed DOM diff`.
