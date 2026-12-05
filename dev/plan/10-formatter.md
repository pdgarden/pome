# 10 — pome formatter

> Brief for one Claude Code session. Run with: *"Implement `plan/10-formatter.md`"*.

## Goal

`pome-render` produces the final HTML structure the preview needs for every `RENDERING_SPEC.md` feature, so steps 11–15 only add behavior in JS and never restructure top-level blocks. Today the formatter is comrak's default plus position markers: alerts, footnotes and task lists already come out GitHub-style, but code blocks, tables, Mermaid and heading anchors still have the bare comrak markup, and mdv.js used to fix this by **replacing** the top-level `<pre>` / `<table>` with a wrapper. With the keyed diff (09) that is not allowed: a top-level element replaced in JS breaks the diff's node list. So every wrapper the page needs is written by Rust now.

## Read first

- `RENDERING_SPEC.md` §1 (dialect), §4, §7–§12 (only the markup each one needs: wrappers, classes, attributes; behavior is later)
- `EDITOR_SPEC.md` §7 "Front matter", "Dialect additions", "Raw HTML"; §8.1 steps 3–5; §9 first bullet (the `data-src-*` contract)
- `docs/DECISIONS.md`: step 02 entries (formatter wrapping comrak, markers, top-level wrapping, sanitizer allowlist, `data:` URLs, emoji slugs), step 09 entries (block keys, inner positions absolute)
- `dev/reference/mdv/mdv.js` lines 57–200 and 225–246: the markup mdv.js builds at runtime (`.code`, `.bar`, `.lnums`, `.table` / `.table-wrap`, `.hlink`, `.mermaid`), the target shape
- Code: `crates/pome-render/src/format.rs`, `sanitize.rs`, `positions.rs`, `front_matter.rs`, `tests/corpus.rs` + `tests/corpus/`

## Scope

- In (all in `pome-render`, overrides in `pome_node` per node type):
  - **Code blocks**: `<div class="code" data-src-…><pre><code class="language-x" data-lang="x">…</code></pre></div>`. The `.code` div is the top-level (or nested) element; no toolbar, no line numbers (JS, step 12). Add the facts that need no layout and are cheap in Rust: `r80` / `r120` classes from the longest line, line count (`data-lines`). No language → no `language-` class (auto-detect in 12). Info string: first word is the language, rest ignored.
  - **Mermaid** (` ```mermaid `): `<div class="mermaid" data-src-…><pre class="mermaid-src">source</pre></div>` (source kept as text, shown as-is until step 13 draws it; also the offline fallback).
  - **Math**: inline `$…$` and `` $`…`$ `` → `<span class="math" data-math="inline">tex</span>`; display `$$…$$` and ` ```math ` → `<div class="math" data-math="display">tex</div>` (a top-level ```` ```math ```` fence becomes that div, not a `<pre>`). Temml in 13 reads these. Pick the exact attribute names once and record them.
  - **Tables**: `<div class="table"><div class="table-wrap"><table>…</table></div></div>`. Column classes from content (R §8): longest cell text per column → `nowrap` (≤ 20) on cells, `mid` (21–80) / `prose` (> 80) on header cells. Inline code containing `/` gets `<wbr>` after each `/`.
  - **Heading anchors**: replace comrak's empty `<a class="anchor">` with mdv's `<a class="hlink" href="#id" aria-label="Link to this section">#</a>` placed first in the heading (R §4; the click behavior is step 11).
  - **Heading IDs**: GitHub slugs, deduplicated; fix emoji shortcodes (`# :tada: Heading` → `tada-heading`, like GitHub: the shortcode name, not the emoji). Check a few GitHub cases in a snapshot (punctuation, unicode, duplicates, empty heading).
  - **Footnotes**: keep comrak's GitHub markup (`section.footnotes`, `sup.footnote-ref`, `a.footnote-backref`), only check it is what the popover (13) needs: note id reachable from the ref's `href`, back links identifiable. Change nothing if it is.
  - **Alerts, task lists**: comrak's GitHub markup is kept (`markdown-alert-*`, `<input type="checkbox" disabled>`); add `class="task-list-item"` / `contains-task-list` as GitHub does if github-markdown.css needs them for the bullet-less layout.
  - **Front matter**: rendered as the first top-level block, positions = its source lines: `<details class="front-matter"><summary>title value or "Front matter"</summary><table>key / value rows</table></details>`, nested values (objects, arrays) as inline `<code>` JSON-ish text, keys in source order. Invalid YAML / TOML → `<pre class="front-matter-raw"><code>raw</code></pre>` (still a block with positions). Collapsed by default (no `open`). Excluded from `headings`.
  - **`data:` images**: allow `data:image/(png|jpeg|gif|webp|avif)` on `<img src>` only (not SVG, not links) in `sanitize.rs`; everything else unchanged.
  - **Sanitizer**: allow exactly the new classes / attributes the formatter writes (`data-lang`, `data-lines`, `data-math`…) and nothing broader; raw HTML in the document can still forge a `class="code"`, which must be harmless (the JS of 12 must not trust it beyond styling).
  - **`mdv.css` adaptation** (`app/preview/css/mdv.css`, not `dev/reference/`): selectors that relied on pandoc markup (`pre.mermaid`, alert `div.title`, `#TOC` from pandoc…) are adapted to the new markup where it is a CSS-only change, so the preview looks right without JS for what CSS can do (alerts, tables scroll box, code box, front matter table). No chrome yet.
  - **Corpus**: one snapshot document per `RENDERING_SPEC.md` feature, extending the existing ones (`04-alerts`, `05-math`, `07-mermaid-code`…): add the missing cases (table column classes, code `r80` / `r120`, math in tables / lists, mermaid nested in a list, front matter invalid / nested, emoji headings, `data:` images, a raw `<div class="code">` forgery). Snapshots reviewed in the diff.
- Out (later steps, don't build): any JS behavior (toolbars, copy, wrap / expand, line numbers, highlight: 12; Temml, Mermaid drawing, popover, zoom, front matter styling polish: 13; TOC, toast, chrome: 11); link rewriting / remote images (15); task checkbox click (backlog).

## Acceptance criteria

- [ ] Every top-level element of the render is final: no JS of steps 11–15 needs to replace a top-level node (wrappers exist for code, Mermaid, math display, tables, front matter).
- [ ] Positions still exact: `data-src-line/-end` on every top-level element, inner ones as before; the property / equivalence tests of 02 and 09 (`html` == joined `blocks`) still pass.
- [ ] Emoji heading slugs match GitHub on the test cases; duplicates `-1`, `-2`.
- [ ] Front matter table on top for YAML and TOML, raw block for invalid.
- [ ] `render_2000_lines` bench within 10 % of 11.3 ms (record the number).
- [ ] Fuzz 60 s, no panic.
- [ ] In the app: alerts, tables (scroll box, sticky header), code boxes, front matter look right in both themes without any new JS.
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` clean.

## Tests

Rust unit tests per override (code info string parsing, longest line, column classification, slug cases), corpus snapshots (above), the existing `html` vs `blocks` equivalence test on the whole corpus, fuzz smoke. Manual: open `crates/pome-render/tests/corpus/*.md` in the app, both themes.

## Notes and pitfalls

- comrak's `format_node_default` writes the opening tag itself: for wrappers, write your own tags and return `ChildRendering` accordingly; keep `sourcepos` so the positions pass still sets inner `data-src-*`. The position marker must stay **before** the wrapper (the wrapper is the top-level element).
- Inline code inside table cells with `<wbr>`: the key of a table block changes with it, fine (deterministic).
- Column classes need the whole table: compute on `Table` entering (walk its rows), store in the formatter state, read when writing cells.
- Don't move math to MathML in Rust: Temml is the spec's choice (§8.1 step 7).
- Keep the `blocks` key stable: nothing random or time-dependent in the HTML.

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md`. Technical choices (markup names, wrapper shapes, what Rust computes vs JS) → `docs/DECISIONS.md`.
- Manual check list for the owner: open the corpus files and a real README in Split and Preview, both themes; alerts, tables, code boxes, front matter collapsed / expanded (native `<details>`), emoji headings.
- Update `PROGRESS.md` (status, log, next step).
- Commit: `step 10: pome formatter`.
