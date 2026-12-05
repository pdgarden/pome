# 15 — Links, resources, preview perf

> Brief for one Claude Code session. Run with: *"Implement `plan/15-links-resources-perf.md`"*.

## Goal

Close Phase 2: links in the preview do the right thing (anchor, local markdown file, system browser) and never navigate the iframe; remote images can be blocked per setting; and the preview stays fast on long, rich documents: work done by visibility, `content-visibility` on long documents, caches owned by the window (so a reloaded preview reuses them), and one block position table read per frame (the base of scroll sync, step 16).

## Read first

- `EDITOR_SPEC.md` §7 "Relative resources", "Links in the preview", "Remote images", §4.2 (opening files), §13.1 "Preview" (all bullets), §13.3 (network), §13 targets table
- `RENDERING_SPEC.md` §19 (position after updates)
- `docs/DECISIONS.md`: 04 (`pome-file://` roots, CSP, links cancelled), 08 (CLI detach, one process per `pome` command until 23), 09 (scroll anchor), 11–14 (hooks, `layoutChanged`, highlight / math / Mermaid queues, minimap geometry input)
- `docs/MEASUREMENTS.md` (step 09 and 11–14 rows: the numbers to keep)
- Code: `app/preview/main.ts`, `resources.ts`, `anchor.ts`, the feature modules, `app/src/preview.ts`, `src-tauri/src/` (file opening, `pome-file` protocol)

## Scope

- In:
  - **Links** (E §7), one delegated click handler: `#anchor` → scroll the preview (smooth unless reduced motion); relative or absolute local `.md` / `.markdown` (optional `#anchor`) → open that file in pome. Until tabs / windows (22–23) "open" = a new pome window (process) on that file, as `pome path` does; if the target is the current file, just scroll to the anchor. `http(s)` / `mailto` → system browser (Tauri opener plugin, capability limited to those schemes). Other local files → reveal in Finder, never executed or opened in another app. Anything else (`javascript:` is already removed by ammonia, unknown schemes) → nothing, with a toast. The iframe never navigates. Record the "new window until 22" and "reveal other files" choices (spec §7 edited for the latter).
  - **Remote images** (E §7): setting `preview.remoteImages` `"allow"` (default) / `"block"`. Block: `http(s)` image `src` / `srcset` replaced before insertion (same place as `pome-file` rewriting) by a placeholder keeping the size if known; a banner in the preview "Remote images blocked — Load remote images" loads them for this document (per window, until it is closed). Setting changes apply live.
  - **Images**: `loading="lazy"`, `decoding="async"` on every image (Rust formatter or the rewrite step, pick one), size reserved when `width` / `height` are given; scroll anchoring (09) already covers late loads, check it with a long README of screenshots.
  - **Lazy by visibility** (E §13.1): one `IntersectionObserver` (margin one screen) orders the highlight (12), math and Mermaid (13) queues: visible blocks first, the rest when idle.
  - **`content-visibility: auto`** with `contain-intrinsic-size: auto <estimate>` on top-level blocks far from the viewport when the document has > 1 000 top-level blocks; estimate from the block kind / line count. Check find (14), minimap and anchors still work with skipped blocks.
  - **Caches owned by the window**: the highlight / Temml / Mermaid caches move to the shell (same origin: the iframe reaches them through the bridge), so a reloaded or recreated preview iframe reuses them (tabs releasing previews come in 22). Bounded by size, keyed by content (+ theme for Mermaid).
  - **Block position table** (E §13.1): top / height of each top-level block, rebuilt only after layout changes (`ResizeObserver` + after each diff), read by TOC active section, progress bar and the minimap slider in **one** `requestAnimationFrame` per scroll frame; no DOM measuring in scroll handlers. Expose it on `PreviewApi` for step 16 (sync).
  - **Measure** (`bench/measure-macos.mjs` + `debug.perf`): typing in `mixed-2000.md` and in a rich doc (code, math, Mermaid, tables); preview update after debounce (excluding Mermaid); scrolling a 2 000-line doc (dropped frames if measurable); startup; memory. Add a rich benchmark document to `bench/gen-docs.mjs` if needed. Record in `docs/MEASUREMENTS.md` and update the §13 table.
- Out (later steps, don't build): scroll / cursor sync and jumps (16–17), tabs and preview release (22), single instance / opening into an existing window (23), task checkbox click, broken link diagnostics (backlog), CodeMirror change sets over IPC (backlog).

## Acceptance criteria

- [ ] Each link kind behaves as above; the iframe never navigates (check with a `<a href="other.html">` and a `file://` link).
- [ ] `preview.remoteImages: "block"`: no request leaves for a README's badges (check with the network log), banner loads them.
- [ ] Rich 2 000-line doc: key → paint p95 ≤ 17 ms (step 09 figure) and preview update p50 < 50 ms, Mermaid excluded; a 5 000-block doc scrolls without long frames.
- [ ] Reloading the preview iframe (view switch away and back, or a debug command) re-renders highlighted code from the cache (perf log: cache hits).
- [ ] Phase 2 parity: every `RENDERING_SPEC.md` section ticked in the log entry, with its step.
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` clean.

## Tests

vitest: link classification (anchor, relative / absolute `.md` with and without anchor, current file, http, mailto, other file, unknown scheme, encoded spaces), remote image rewrite (src, srcset, keep size), queue ordering by visibility (mocked observer), position table lookups. Rust: opener scope / reveal command argument checks. Manual list below.

## Notes and pitfalls

- Link targets are resolved like images (document folder, `..`, percent-decoding), but opening a markdown file is not limited to the `pome-file` roots: it is the user clicking a link, like `pome path`. Revealing in Finder only for existing paths.
- `content-visibility` changes `scrollHeight` as blocks get measured: the scroll anchor (09) and the position table must tolerate it; the minimap uses remembered sizes (E §13.1).
- Don't move caches across the bridge as huge strings per call: pass references (same-origin objects) and keep lookups synchronous.

## Finish

- Spec edits for behavior choices; technical choices → `docs/DECISIONS.md`; numbers → `docs/MEASUREMENTS.md`.
- Manual check list for the owner: links of each kind in a real README, `preview.remoteImages` block + banner, a long screenshot-heavy README (no jumps while images load), a huge generated doc (scrolling, find, minimap), Wi-Fi off.
- Update `PROGRESS.md` (status, log, next step: **Review gate Phase 2**).
- Commit: `step 15: links, resources, preview perf`.
