# Archive — PROGRESS.md steps table and log, Phase 4 (as of 2026-11-30)

Verbatim copy, moved out of `PROGRESS.md` at the Phase 4 gate. Not read at session start.

## Steps

| # | Step | Brief | Status | Date | Commit |
|---|---|---|---|---|---|
| — | *Write Phase 4 briefs (18–21)* | `plan/18`–`21` | done | 2026-11-29 | `phase 4 briefs` |
| 18 | Palette & core editing | `plan/18-palette-core-editing.md` | done | 2026-11-30 | `step 18: palette & core editing` |
| 19 | Find / replace & navigation | `plan/19-find-navigation.md` | done | 2026-11-30 | `step 19: find / replace & navigation` |
| 20 | Markdown-aware editing | `plan/20-markdown-editing.md` | done | 2026-11-30 | `step 20: markdown-aware editing` |
| 21 | Editor display | `plan/21-editor-display.md` | done | 2026-11-30 | `step 21: editor display` |
| — | **Review gate Phase 4**: editor power features | | done | 2026-11-30 | `phase 4 review gate` |

## Log

- 2026-11-30 — **Step 21** done in one session: lazy fence grammars (hand list + legacy modes + Mermaid mode), YAML / TOML front matter, folding (gutter, keys, fold all / to level), wrap column + hanging indents, whitespace modes, rulers, guides, scroll past end (`cqh`), cursor style, indentation detection + `.editorconfig` (Rust `ec4rs`) + status bar pick, Zen, UI zoom; status bar `[hidden]` fix. Deviation: main bundle +28 KB (target ~10). Owner check passed.
- 2026-11-30 — **Step 20** done in one session: lists (continue / end / nest / renumber), inline toggles, link, headings, task, quote / list toggles, tables (format by display width, cell navigation, row / column ops), smart / plain paste, image paste / file drops (Rust `assets.rs`), completion (lazy sources), settings `editor.imagesFolder` / `editor.suggest`. Deviations: `arboard` for clipboard reads; nested empty item un-nests; dropped images inside the tree linked, not copied. Owner check passed.
- 2026-11-30 — **Step 19** done in one session: own find panel + matcher (all §5.5 toggles, counter, scrollbar marks, `Alt+Enter`, replace / all), history shared with preview find (`state.json`), go to line / heading (quick pick, live, `Esc` restores), next / previous heading, follow link (`Mod+Click` / `F12`, renderer ids via `document_headings`), cursor history back / forward. Deviation: `@codemirror/search` dropped; macOS forward bound as `Ctrl+_`. Owner check passed.
- 2026-11-30 — **Step 18** done: palette + quick pick, `F1` reference, §5.1 / §5.2 editing commands, auto-pairs + wrap, CodeMirror keymap built from the keymap, recent commands in `state.json`. Deviation: main bundle +12.4 KB (target ~10). Owner check passed.
- 2026-11-29 — **Phase 4 briefs** `plan/18`–`21` written (no feedback notes, no new decisions); choices confirmed by the owner: wrap at min(window, `editor.wrapColumn` 100), back / forward within the file until 22–23, editor `Mod+Click` on an image → Split + zoom viewer.
