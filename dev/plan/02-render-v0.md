# 02 — `pome-render` v0

> Brief for one Claude Code session. Run with: *"Implement `plan/02-render-v0.md`"*.

## Goal

A pure Rust crate that turns markdown text into the HTML + metadata the preview needs, with source positions, sanitized, tested and benchmarked. It's the base for live preview (04), the diff (09), the formatter (10) and sync (16).

## Read first

- `EDITOR_SPEC.md` §8 (intro: why whole-document render), §8.1 (pipeline steps 2–6), §7 (raw HTML / sanitizing, front matter), §9 first bullet (source position attributes), §14 (pure render pipeline), §13.4 (render crate tests)
- `RENDERING_SPEC.md` §1 (dialect)

## Scope

- In:
  - API: `render(text: &str, opts: &RenderOptions) -> RenderOutput { html, headings, footnotes, front_matter }`. No file system, no UI dependency (§14). `headings` = `{ level, text, id, line }`; `footnotes` = `{ id, line }`; `front_matter` = parsed key / value tree or raw text + error.
  - Front matter (§8.1 step 2): cut a leading `---` (YAML) or `+++` (TOML) block, keep the line offset so source positions stay right; parse with a YAML and a TOML crate. Rendering it as a table is step 10: here just return the parsed data.
  - comrak options (§8.1 step 3): tables, strikethrough, autolinks, task lists, tag filter **off**, footnotes, alerts, math dollars, math code, shortcodes, GitHub-style header IDs with deduplication, `sourcepos`, raw HTML allowed. Use the option names of the current comrak version.
  - Source positions: every **top-level** element of the output carries `data-src-line` and `data-src-end` (1-based, in the original text, front matter offset included). Inner elements (list items, table rows) MAY carry them too if trivial; required later in 16.
  - Sanitize the whole output with **ammonia** (§7 rules: no scripts, event handlers, `iframe` / `object` / `embed`; keep `<details>`, `<summary>`, images, media, our own `class` / `id` / `data-src-*` attributes).
  - Corpus `crates/pome-render/tests/corpus/`: start with ~15 documents: one per R-spec §1 feature, front matter (YAML, TOML, invalid), `<details>` spanning blocks, duplicate headings, footnotes, a real README. `insta` snapshot per document.
  - `criterion` bench: a generated 2 000-line mixed document. Target from §13: whole pipeline well under 50 ms (expect a few ms).
  - `cargo fuzz` target on `render()` (set up and run locally for a minute; CI later).
- Out: mdv-specific markup (alerts / footnotes / code / math HTML shape → step 10), Temml / highlight.js / Mermaid (JS side), IPC.

## Acceptance criteria

- [ ] `render()` returns all four fields; positions verified by tests (front matter offset, blocks after a long fence, nested lists).
- [ ] Sanitizer test: `<script>`, `onerror=`, `<iframe>`, `javascript:` URLs removed; `<details>` / `<img>` kept; our `data-src-*` kept.
- [ ] Snapshots reviewed and committed.
- [ ] Bench result noted in `docs/MEASUREMENTS.md`.
- [ ] Fuzzing ran ≥ 1 min with no panic (note it).

## Notes and pitfalls

- **Key choice to make and record**: how to emit custom attributes and (in step 10) custom markup. Look at comrak's current custom-formatter support (e.g. the `create_formatter!` macro / `format_html_with_plugins`) vs. post-processing comrak's `data-sourcepos`. Prefer the approach that step 10 can extend into a full "pome formatter" (§8.1 step 4). Rendering top-level nodes separately is **not** OK: it breaks references and footnote numbering (§8).
- Sanitizing after formatting means ammonia must allow our own attributes and classes: keep the allowlist in one place, tested.
- Keep `render()` panic-safe at the boundary (`catch_unwind` in the caller, step 04), but fuzzing should find panics here first.

## Finish

- Commit: `step 02: pome-render v0`.
