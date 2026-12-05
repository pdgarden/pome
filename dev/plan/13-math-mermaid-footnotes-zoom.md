# 13 — Math, Mermaid, footnotes, zoom

> Brief for one Claude Code session. Run with: *"Implement `plan/13-math-mermaid-footnotes-zoom.md`"*.

## Goal

The remaining rich content of `RENDERING_SPEC.md` renders in the preview: math as MathML (Temml), Mermaid diagrams (bundled, strict, theme-aware), the footnote hover popover, the zoom viewer for images and diagrams, and the front matter block styled and collapsible. Heavy libraries load only when a document needs them, and their work is done only for new blocks, with caches.

## Read first

- `RENDERING_SPEC.md` §10, §11, §12, §14, §16 (`Esc` order: zoom, help, find), §19
- `EDITOR_SPEC.md` §7 "Mermaid", "Front matter", "Dialect additions"; §8 "Consequences" (caches by source + theme) and "During re-render" (popover / zoom closed if their target changed); §13.1 "Startup" (Temml only with math, Mermaid only with a diagram)
- `docs/DECISIONS.md`: 10 (math / Mermaid / front matter markup), 11 (hooks, commands), 12 (lazy chunks, highlight queue and cache pattern)
- `dev/reference/mdv/mdv.js` lines 179–200 (popover), 225–246 (Mermaid), 447–503 (zoom); `dev/reference/mdv/mdv.css` (`#mdv-pop`, `.mermaid`, `#mdv-zoom`)
- Code: `app/preview/` modules from 11–12

## Scope

- In:
  - **Math**: Temml bundled as a lazy chunk, loaded on the first render that has a `.math` element; inline and display rendered into MathML in place (inside the Rust wrapper); display math scrolls horizontally. A TeX error shows the source in a muted error style with the message as tooltip, never breaks the block. Cache `tex + mode → MathML`.
  - **Mermaid**: bundled lazy chunk (npm `mermaid`, no CDN), `securityLevel: 'strict'`, theme `default` / `dark` from the app theme. Diagrams render one at a time (queue), only for new blocks, and again on theme change. Cache `source + theme → SVG`. A render error marks that diagram failed (source shown muted, error as tooltip) and never affects others; if the chunk can't load, all diagrams show their source (R §12). Record the chunk size and the `.app` size change.
  - **Footnote popover** (R §11): delegated `mouseenter` / `mouseleave` on `sup.footnote-ref a` (blocks come and go), content cloned from the note `li` in the DOM with back links removed, placement rules (`8px` from the left edge and from the minimap slot, max `min(440px, 90vw)`), `200ms` hide delay. Closed on re-render if its reference or note block changed.
  - **Zoom viewer** (R §14): click on an image not inside a link, or on a drawn diagram; fit, wheel zoom around the pointer (`×0.05`–`×40`), drag pan, double-click reset, close with `×` / `Esc` / backdrop click that isn't a drag, hint text. Stays inside the pane. Closed on re-render if its target block changed. `Esc` order so far: zoom, help.
  - **Front matter** (E §7): style the Rust `<details class="front-matter">` (compact two-column table like GitHub's, nested values as inline code, collapsed to one line showing `title` or "Front matter", click to expand); invalid → plain code block. Kept open across re-renders while the block is unchanged (same node).
  - **Theme change** re-renders Mermaid (from cache when possible); MathML needs nothing.
- Out (later steps, don't build): lazy-by-visibility ordering of math / Mermaid work and cache sharing across tabs (15); minimap drawing of diagrams / images (14); find excluding diagrams (14); task checkbox click (backlog).

## Acceptance criteria

- [ ] A doc without math or Mermaid loads neither chunk (check the network / chunk log).
- [ ] Math corpus (`05-math.md` and the 10 additions) renders as MathML, inline and display, in both themes; a broken formula shows its source.
- [ ] Mermaid: flowchart, sequence, a broken one next to a good one; theme switch redraws; editing text elsewhere does not redraw diagrams (perf log); typing inside a diagram fence stays responsive (diagrams render after the debounce, superseded renders dropped).
- [ ] Popover and zoom behave as R §11 / §14 and close when their target changes.
- [ ] Front matter collapsed by default, expands, stays open while editing below it.
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` clean.

## Tests

vitest: cache hits (math, Mermaid with theme in the key), queue drops work for blocks removed before their turn, popover content (back links removed), zoom fit computation (×2 image / ×6 diagram caps), close-on-target-change logic. Mermaid / Temml themselves are not unit tested (mock the loaders). Manual list below.

## Notes and pitfalls

- Mermaid is large (several MB unminified); load it with a dynamic import so it is its own chunk, and check startup did not move (re-measure startup once).
- Mermaid's `run` mutates nodes and needs them attached and visible for layout; render into the Rust `.mermaid` wrapper, keep the source in the `pre.mermaid-src` (hidden once drawn) for redraws and the fallback.
- `strict` disables HTML labels and click callbacks: say so in the help or docs only if users would hit it; don't loosen it.
- Temml outputs MathML with its own CSS hooks: include Temml's minimal CSS / fonts only if needed, bundled locally (no font CDN).

## Finish

- Spec edits for behavior choices; technical choices (chunking, cache bounds, queue) → `docs/DECISIONS.md`. Measurements (chunk sizes, `.app` size, startup) → `docs/MEASUREMENTS.md`.
- Manual check list for the owner: math, Mermaid (several kinds, broken one, theme switch), footnote hover, zoom on an image and a diagram (wheel, drag, double-click, `Esc`), front matter YAML / TOML / invalid; Wi-Fi off.
- Update `PROGRESS.md` (status, log, next step).
- Commit: `step 13: math, Mermaid, footnotes, zoom`.
