# Archive — PROGRESS.md steps table and log, Phase 9.6 (as of 2026-12-24)

Verbatim copy, moved out of `PROGRESS.md` at the Phase 9.6 review gate. Not read at session start.

## Steps

| # | Step | Brief | Status | Date | Commit |
|---|---|---|---|---|---|
| P4 | **Phase 9.6**: fixes (links in Rich, find traces, remote media, finder hidden files, visual flake) | `dev/plan/P4-fixes.md` | done (owner check passed) | 2026-12-23 | `fix(app): links, find traces, remote media, finder hidden files (step P4)` |
| P5 | `Mod+A` by block, front matter comments | `dev/plan/P5-select-block-front-matter.md` | done (owner check passed) | 2026-12-23 | `feat(editor): select all by block, front matter comments (step P5)` |
| P6 | Recent folders, Reopen Closed Window | `dev/plan/P6-recent-folders.md` | done (owner check passed) | 2026-12-23 | `feat(app): recent folders, reopen closed window (step P6)` |
| P7 | Outline panel in Editor and Rich | `dev/plan/P7-outline.md` | done (owner check passed) | 2026-12-24 | `feat(editor): outline panel (step P7)` |
| P8 | One definition per color theme | `dev/plan/P8-theme-definitions.md` | done (nothing to check) | 2026-12-24 | `refactor(app): one definition per color theme (step P8)` |
| P9 | Catppuccin, Flexoki, Gruvbox | `dev/plan/P9-new-themes.md` | done (owner check passed) | 2026-12-24 | `feat(app): Catppuccin, Flexoki and Gruvbox themes (step P9)` |
| P10 | Theme picker with live preview, light / dark toggle | `dev/plan/P10-theme-picker.md` | done (owner check passed) | 2026-12-24 | `feat(app): theme picker with live preview (step P10)` |

## Log

- 2026-12-24 — P9 and P10 owner checks passed, no notes.
- 2026-12-24 — **P10**: Change Color Theme… with live preview (`theme-pick.ts`, lazy), Toggle Light / Dark, per-theme commands for keybindings only. E2E `theme` rewritten.
- 2026-12-24 — **P9**: six themes (Catppuccin, Flexoki, Gruvbox), 36 visual baselines made locally, to confirm on CI at the gate.
- 2026-12-24 — **P8**: a theme is 16 colors in `app/src/themes/colors.ts`; stylesheets generated (`npm run gen:themes`), Mermaid from the same. Solarized identical, baselines untouched.
- 2026-12-24 — Color themes added to the phase by the owner (P8–P10, before the gate); briefs written.
- 2026-12-24 — P7 fix-up (resizable outline) checked by the owner, happy: P7 closed.
- 2026-12-24 — P7 owner check passed (zoom viewer checked by Claude); fix-up asked there: the panel's right edge resizes it (`editor.outlineWidth`), real mouse drag in the E2E `outline`.
- 2026-12-24 — **P7**: outline panel (`Mod+Shift+E`, `editor.outline`) left of Editor and Rich, lazy chunk (`outline.ts`), TOC nesting shared with the Preview (`toc-tree.ts`). New E2E `outline`; `--outline` in the typing bench.
- 2026-12-24 — P6 owner check passed; no default key for Reopen Closed Window. File → Open Recent with no window open wasn't tested by the owner.
- 2026-12-24 — P6 fix-up (owner check): `Mod+R` lists the closed folders only; the recent files stay in File → Open Recent and the finder.
- 2026-12-23 — **P6**: closed folders above the files in `Mod+R` and File → Open Recent, `window.reopenClosed` (palette, Window menu), clearing forgets the folders; same code path as `pome dir/` (`recent.rs`). New E2E `recent-folders`.
- 2026-12-23 — P5 owner check passed, with the fix-up asked there: `<details>` is a `Mod+A` level (code in it, the whole `<details>`, the document).
- 2026-12-23 — **P5**: `Mod+A` by block (`select-block.ts`; cell, table, document in Rich), front matter comments after the values (YAML, TOML), checked by parsing again without them. New visual baselines `20` / `21` made locally, to confirm on CI at the gate.
- 2026-12-23 — P4 owner check passed, find highlights included.
- 2026-12-23 — P4 fix-up (owner check): strips of old find highlights left above / below the words in the Preview: the article is repainted when the marks change.
- 2026-12-23 — P4 fix-up (owner): flaky `rich/grid` / `rich/decorate` tests: states parsed whole by `parsed()` (`app/src/test-state.ts`), in every suite that reads the syntax tree.
- 2026-12-23 — **P4**: links never navigate the window (click guard + Rust allowlist), find highlights changed in place (WebKit repaint), remote media held back, hidden file named in full in Search, Rich visual harness waits for the parse. Deviation: the two `rich-90-readme-mdv` baselines replaced (they were captured half parsed), to confirm on CI at the gate.
- 2026-12-23 — Phase 9.6 (polish → `0.6.0`) scoped with the owner before Phase 10; briefs P4–P7 written, branch `feat/phase-9.6`.
