# Archive — PLAN.md step table, Phase 4

Verbatim copy, moved out of `PLAN.md` once the phase was done.

### Phase 4 — Editor power features

| # | Step | Spec | Size | → |
|---|---|---|---|---|
| 18 | **Palette & core editing**: command palette (fuzzy, shortcuts, recent first), F1 shortcut reference; multi-cursor / selection table, line ops, auto-pairs + wrap, bracket match, undo across reload / save; unit tests on `EditorState` | E §5.1, §5.2, §10 | L | 06 |
| 19 | **Find / replace & navigation**: editor find panel (all toggles, `Alt+Enter`, history shared with preview find); go to line / heading, next / previous heading, follow link, back / forward across files | E §5.5, §5.6 | M | 18 |
| 20 | **Markdown-aware editing**: list continuation / nesting / renumbering, formatting toggles, heading levels, table format + navigation, URL smart paste, image paste / drop, completion (anchors, paths, footnotes, languages) | E §5.3 | L | 18 |
| 21 | **Editor display**: highlighting with embedded languages (lazy), front matter; folding (+ shortcuts, persisted); soft wrap with list indent; whitespace modes; indentation detection + `.editorconfig`; rulers, guides, scroll past end, cursor style; Zen mode; UI zoom | E §4.1 Zen, §5.4, §13.5 | M | 18 |
