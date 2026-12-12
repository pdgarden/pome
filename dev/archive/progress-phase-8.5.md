# Archive — PROGRESS.md steps table and log, Phase 8.5 (as of 2026-12-12)

Verbatim copy, moved out of `PROGRESS.md` at the Phase 8.5 review gate. Not read at session start.

## Steps

| # | Step | Brief | Status | Date | Commit |
|---|---|---|---|---|---|
| — | *Write Phase 8.5 briefs* (P1–P3) | `dev/plan/P1`–`P3` | done | 2026-12-11 | `docs(dev): phase 8.5 briefs` |
| P1 | Tab / window keys, window bar, selection info, auto save delay, owner check passed | `dev/plan/P1-navigation-status-bar.md` | done | 2026-12-12 | `feat(app): tab and window keys, window bar, selection info, auto save delay (step P1)` |
| P2 | One color theme list (breaking), emoji popup, owner check passed | `dev/plan/P2-theme-list-emoji.md` | done | 2026-12-12 | `feat(settings)!: one color theme list, emoji popup (step P2)` |
| P3 | Visual test flake (size pages after drawing) | `dev/plan/P3-visual-flake.md` | done | 2026-12-12 | `test(preview): size visual pages after drawing (step P3)` |

## Log

- 2026-12-12 — **Fix (owner, Rich grid)**: an emoji ending a table cell was drawn out of its box (first column) when the cell wasn't edited: cell marks now inclusive (`grid.ts`).
- 2026-12-12 — **P3**: visual pages sized after math / Mermaid are drawn and the height is stable (`e2e/visual/settle.mjs`, both specs); flake explained (measured mid-draw); `--repeat-each=5` 460/460; 10 baselines regenerated locally, CI's at the gate.
- 2026-12-12 — **P2 owner check passed** after 2 notes: theme item removed from the status bar (shortcuts, palette and View menu are enough); Rich draws `:+1:` / `:-1:` (names with `+` / `-`).
- 2026-12-12 — **P2**: `theme` = `system` + GitHub / Solarized light / dark, old files migrated by Rust at startup (comments kept, in memory if unwritable); status bar theme menu, Next / Choose Color Theme; `:` emoji popup (shortcode inserted, table from Rust on first use, `editor.emojiSuggest`); E2E `theme` scenario. Main bundle +1.4 KB (vs ~1).
- 2026-12-12 — **P1 owner check passed** after 4 notes: window bar as a segmented control (proposal D), drag to reorder it, up to 45% of the status bar, `n chars, m lines` before `Ln, Col`; click acting on release (the drop's redraw ate it).
- 2026-12-11 — **P1**: `Mod+1`/`Mod+2` previous / next tab, `Mod+3`/`Mod+4` previous / next window (views lose their digits), window bar bottom left (opening order, root names, overflow counts), `n chars, m lines`, `files.autoSaveDelay`; E2E view scenarios use bound keys, tabs scenario walks tabs. Window keys across real windows → owner check.
- 2026-12-11 — **Phase 8.5 briefs** P1–P3 written (owner: theme list = 4 entries + `system` following the OS with GitHub, toggles = status bar menu + cycle; window bar named by root folder); Phase 8 compacted.
