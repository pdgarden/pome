# 12 — Code blocks & tables

> Brief for one Claude Code session. Run with: *"Implement `plan/12-code-tables.md`"*.

## Goal

Code blocks and tables behave like mdv: syntax highlighting (bundled, offline, languages loaded on demand), language label, Wrap / Expand / Copy, scroll / wrap / wide modes, line numbers, rulers; tables in their scroll box with sticky header and Expand. Done on the wrappers Rust writes (10) and the block hooks of 11, so highlighting and toolbars run only on **new** blocks and per-block choices survive re-renders.

## Read first

- `RENDERING_SPEC.md` §7, §8, §16 (`w`, `l`, `e`), §17, §20 "Re-rendering", "Cost"
- `EDITOR_SPEC.md` §8 "Consequences" (work only for new elements, caches, per-block modes kept), §13.1 "Startup" (highlight.js core + languages on demand), "Preview" (caches by content + theme)
- `docs/DECISIONS.md`: 10 (code / table markup, `r80` / `r120`, `data-lang`, column classes), 11 (module hooks, preview commands, prefs as settings)
- `dev/reference/mdv/mdv.js` lines 66–165, `dev/reference/mdv/header.html` (highlight.js GitHub themes), `dev/reference/mdv/mdv.css` (`.code`, `.table`, `.bar` rules)
- Code: `app/preview/` modules from 11, `app/preview/css/mdv.css`

## Scope

- In:
  - **highlight.js bundled** (npm, no CDN): `highlight.js/lib/core`; each language a lazy chunk loaded the first time a fence uses it (alias map: `js` → `javascript`, `sh` → `bash`…); unknown language → plain text, no error. **Auto-detection** for blocks without a language: load the `common` language set lazily, only when such a block exists. GitHub / GitHub Dark themes bundled as CSS, switched by the existing theme mechanism (media rewrite).
  - **Highlight cost**: run after the diff, off the typing path (after paint, in slices of a few ms with `requestIdleCallback` / `setTimeout`), only for inserted blocks; cache `lang + source → highlighted HTML` (bounded LRU) so undo / a block coming back is free. Lazy-by-visibility comes in 15, keep the queue so it can be ordered by viewport then.
  - **Toolbar** inserted **inside** the Rust `.code` / `.table` wrappers (never replacing them): language label (space reserved so the first line ends before it), `Wrap`, `Expand`, `Copy` (`Copied` for `1.2s`; clipboard API, fallback). `Wrap` / `Expand` offered only when lines don't fit or already in that mode; `Expand` only on top-level blocks.
  - **Overflow marking** (`overflows` class) from one `ResizeObserver` (11's `layoutChanged`), not on every scroll.
  - **Modes** per block: scroll (default) / wrap / wide; `w` cycles all blocks and is remembered (`preview.codeMode`: `"scroll" | "wrap" | "wide"`), applied to new blocks. Per-block choices live on the DOM node, so a kept block keeps them (E §8).
  - **Line numbers**: gutter from `data-lines`, not selectable / copied, hidden in wrap mode; `l` toggles all (`preview.lineNumbers`, default `false`).
  - **Rulers** at 80 / 120 from the Rust classes.
  - **Tables**: scroll box (both axes, max `85vh`), sticky header, cells, hover, column classes (from 10); `Expand` (top-level, only when it doesn't fit); `e` toggles all (`preview.tablesWide`).
  - **Wide** width: centered on the text column, `min(1400px, free width − 48px)`, at least the text width (iframe viewport = pane).
  - Commands `preview.cycleCodeMode`, `preview.toggleLineNumbers`, `preview.toggleTablesWide` bound to `w` / `l` / `e` with the preview `when` of 11; toasts ("Code: wrap"…); they appear in the help overlay by construction.
- Out (later steps, don't build): Mermaid (13), lazy by visibility / shared caches across tabs (15), minimap redraw on mode change (14 hooks into `layoutChanged`), editor-side highlighting of fenced code (21).

## Acceptance criteria

- [ ] Offline: no network request for highlighting; a fence in a not-yet-loaded language highlights once its chunk arrives, without blocking typing.
- [ ] Typing inside a code block of `mixed-2000.md`: key → paint p95 not worse than after 11; only the edited block is re-highlighted (perf log: highlight ms per render, blocks highlighted).
- [ ] Wrap / Expand / Copy / line numbers / rulers / table Expand behave as R §7–§8, in Split and Preview, both themes.
- [ ] A block set to *wrap* by hand stays *wrap* while editing other blocks.
- [ ] `w` / `l` / `e` persist through `settings.json`.
- [ ] Main (shell) bundle unchanged; preview chunk + language chunks sizes recorded.
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` clean.

## Tests

vitest: language alias / unknown handling, cache hits on a block coming back, toolbar added once per block (not again on a kept block), mode cycling and per-block override, line number text from `data-lines`. Manual list below.

## Notes and pitfalls

- highlight.js replaces the `<code>` content: keep `data-src-*` on the wrapper (they are on `.code`, 10), never on the replaced nodes.
- Vite dynamic imports of `highlight.js/lib/languages/${name}` need an explicit map (static analysis), not a template string.
- CSP: highlighted HTML is generated by hljs from text, inserted with `innerHTML` on the `<code>`: fine (`script-src` unaffected), but never feed it the raw block HTML.
- Clipboard in WKWebView: `navigator.clipboard.writeText` needs a user gesture (the click is one); check the fallback actually works in the iframe.

## Finish

- Spec edits for behavior choices; technical choices (language map, cache size, slicing) → `docs/DECISIONS.md`.
- Manual check list for the owner: a doc with long-line code (rulers, Wrap / Expand), several languages, an unlabeled fence, a wide table; `w` / `l` / `e`; Copy; edit inside a code block and outside it (choices kept); both themes; offline (Wi-Fi off).
- Update `PROGRESS.md` (status, log, next step).
- Commit: `step 12: code blocks & tables`.
