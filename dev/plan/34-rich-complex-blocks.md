# 34 — Rich complex blocks

> Brief for one Claude Code session (may need two). Run with: *"Implement `dev/plan/34-rich-complex-blocks.md`"*.

## Goal

Rich draws the blocks it can't draw from the Lezer tree (display math, Mermaid, raw HTML blocks, front matter, images, tables) from the regular render pipeline's sanitized HTML, as widgets replacing their source lines, with the source coming back when a selection touches the block. Inline math and images get drawn too. Tables are a source-revealing block here (stage 1 of Rich §6); the grid is 35.

## Read first

- `dev/spec/RICH_SPEC.md` §2 (two sources of rendering, same-source rule), §4 (rows for `$x$` and `![alt](src)`), §5 "Replaced blocks" + the paragraphs after it, §6 first paragraph (stage 1), §10 (widget latency, large files, security, bundle)
- `dev/spec/EDITOR_SPEC.md` §7 (images, remote images, front matter), §8 (render pipeline, debounce, keys), §13 (large-file threshold); `dev/spec/RENDERING_SPEC.md` zoom, math, Mermaid sections
- Earlier decisions: **32** (go: block ranges as specified, `StateField` + `↑` / `↓` handler, engines in the main window), **33** (Rich compartment and stylesheet), **09** (top-level blocks and keys), **10** (wrappers), **12** (highlight queue, LRU), **13** (Temml / Mermaid engines, caches, error display, zoom), **15** (caches in the shell, remote image blocking, `IntersectionObserver` queues), **07** (large-file pause), **19** (image zoom from the source)
- `dev/notes/MEASUREMENTS.md`: preview update, memory, bundles rows
- Code: `app/src/preview.ts`, `render-scheduler.ts`, `lru.ts`, `banners.ts`, `app/preview/math.ts`, `mermaid.ts`, `temml-engine.ts`, `mermaid-engine.ts`, `zoom.ts`, `resources.ts`, `remote.ts`, `tables.ts`, `crates/pome-render` (`Rendered.blocks`, `data-src-*`), `src-tauri/tauri.conf.json` (CSP), `scripts/check-release.mjs`

## Scope

- In:
  - **Render in Rich**: the render pipeline runs in Rich as in Split (same debounce, same `RenderScheduler`); its blocks go to Rich (and to the preview iframe only if it is shown). No render on the keystroke path.
  - **Matching**: a widget for a block is used only when the render saw the same source for its lines (key = hash of the block's lines, as the diff keys); otherwise the block shows as styled source (no stale widget). Block ranges from comrak (`data-src-line` / `data-src-end`), as decided in 32. Two constructs Lezer doesn't see as one block: **`$$` display math** (Lezer has no math: add a `$$` Lezer block parser, like `front-matter.ts`, so a paragraph ending right before `$$` isn't merged) and **an HTML block wrapping markdown** (`<details>` … `</details>`: one render element vs several Lezer blocks: the widget's range is the render's, the group revealed as a whole). Keep `app/src/rich/block-ranges.test.ts` green (update its expected disagreements when the `$$` parser lands).
  - **Widgets** (Rich §5 "Replaced blocks"): display math (`$$…$$`, ` ```math `), Mermaid (lazy, shared cache, theme-aware), raw HTML blocks (the sanitized render HTML only), front matter (collapsed key / value table), block images, tables (rendered Preview-style table, stage 1). Reveal when any selection touches the block's lines: math → source + live rendered result under it; Mermaid → source + last good diagram under it; others → source.
  - **Inline**: `$x$` as Temml MathML (revealed: source + small live popup), inline images (own line box when alone on a line, source line above when revealed). Remote images follow `preview.remoteImages` (blocked → placeholder with the same "Load remote images" affordance as the Preview, or a link to it).
  - **Interaction**: click on a widget → cursor at its block's source start (reveals it); `Mod+Click` on a link inside follows it; double-click on an image / diagram opens the zoom viewer (Preview's, adapted or shared); `↓` / `↑` enter the first / last source line, never skipping the block.
  - **Failures / pending**: a widget whose render failed or is pending shows styled source; TeX / Mermaid errors as in the Preview (muted source, message as tooltip).
  - **Engines** load in the main window only when a Rich document needs them (lazy chunks shared with the preview code where possible); caches shared with the Preview (`pomeApp.caches()`).
  - **Large files** above the preview-pause threshold: complex blocks stay styled source, the existing banner shows; inline rendering stays.
  - **Security**: no HTML in Rich that ammonia didn't clean; images via `pome-file://`; Mermaid `strict`; main-window CSP updated if needed (`img-src pome-file:`), `scripts/check-release.mjs` still green.
  - Unchanged widgets between renders are kept as is (no flicker, no re-run of Temml / Mermaid / hljs).
- Out: table grid editing (35); slash menu, accessibility labels, `rich.revealAll`, visual baselines, docs (36).

## Acceptance criteria

- [ ] `rich-2000.md` in Rich: math, diagrams, tables, front matter, HTML blocks and images drawn; scrolling shows no flicker; typing in a paragraph doesn't redraw any widget.
- [ ] Typing inside a math block shows source + live result; leaving it shows the widget within the render latency (debounce + < 50 ms). Same for Mermaid (last good diagram while invalid).
- [ ] Every source line of a replaced block is reachable with `↑` / `↓`; click places the cursor at the block's start; double-click on a diagram zooms.
- [ ] A raw `<script>` / `onerror` in the document never runs or appears in Rich (test on the sanitized HTML path).
- [ ] A 10 MB file in Rich: complex blocks as source, banner shown, typing fine.
- [ ] Memory with Rich on `rich-2000.md` ≤ the Split target (Rich §10), measured with `npm run e2e:memory` (Rich mode added if missing).
- [ ] `npm run ci:local` green (release checks / CSP included).

## Tests

vitest: block matching (source hash equal → widget, different → source), reveal by selection on block ranges, arrow motion into the first / last line of a replaced block, widget reuse across renders (same key → same DOM), large-file gating. Rust: a test that the block ranges Rich relies on are present for each widget type in the corpus (snapshot or assertions on `Rendered.blocks`). Keep the spike's Lezer / comrak comparison green.

## Owner check

- Open your notes with math, diagrams and tables in Rich; edit a formula and a diagram; check the result updates and the widget comes back when you leave.
- Double-click a diagram / image: zoom viewer; `Esc` closes it.
- A document with remote images and `preview.remoteImages: "block"`: blocked in Rich as in the Preview.
- Not checked by Claude (34): Japanese IME inside a revealed math / Mermaid block; a theme switch with diagrams shown (redrawn in the new theme); `Load remote images` from a blocked image in Rich; `Mod+Click` on a link inside a `<details>` widget; front matter / `<details>` summaries open and close on click; a 10 MB file with real typing. Checked in the app: widgets on `rich-2000.md` and a mixed sample, Mermaid edit live (diagram updated after the debounce), `↓` into a table's first line, diagram double-click → zoom, `Esc` closes.
- Expected, not bugs: a table or `$$` inside a list item / quote stays styled source (only top-level blocks are drawn); a single click on an image or diagram reveals its source after ~350 ms (the double-click window).

## Notes and pitfalls

- Block widgets that replace whole lines must come from a `StateField` (decorations that span line breaks can't come from a view plugin).
- Render results arrive asynchronously: map the stored block ranges through intervening changes (`ChangeSet.mapPos`), and drop a widget whose source hash no longer matches.
- `estimatedHeight` on block widgets matters for scrolling and `↑` / `↓`: measure after drawing and keep it in the widget.
- Mermaid SVGs went into a shadow root in the Preview (13) because their `<style>` leaked: do the same in the main window, it has the editor's styles.
- Keep the engines' CSS (Temml fonts) out of the main bundle: load with the engine.
- Spike (32): `↓` / `↑` enter a block widget only with a custom key handler (CodeMirror's vertical motion moves over a block widget as one unit); the prototype's `enterBlock` on `spike/rich` works (happy-dom + UI). Revealing a tall widget's source shifts the layout below: expected.
- Spike (32): engines in the main window are fine for memory (Editor + Temml / Mermaid < Split on `rich-2000`); no iframe drawing. The prototype's block `StateField` walked the whole tree per selection change (+0.5 ms): walk only changed / visible ranges.
- Inline `$…$` inside table cells: the table widget must draw it too (the spike's grid didn't).

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `dev/notes/DECISIONS.md`. Technical choice → `dev/notes/DECISIONS.md` only.
- Numbers → `dev/notes/MEASUREMENTS.md` (+ raw rows in `dev/archive/measurements-history.md`).
- Complete the **Owner check** section above with what wasn't checked; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log 1–2 lines, open follow-ups, next step (35, or 36 if the spike dropped the grid).
- `npm run ci:local`, then commit on `feat/rich-view`: `feat(editor): rich complex blocks from the render (step 34)`. Don't push.
