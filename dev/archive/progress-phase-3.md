# Archive — PROGRESS.md steps table and log, Phase 3 (as of 2026-11-29)

Verbatim copy, moved out of `PROGRESS.md` at the Phase 3 gate. Not read at session start.

## Steps

| # | Step | Brief | Status | Date | Commit |
|---|---|---|---|---|---|
| — | *Write Phase 3 briefs (16–17)* | `plan/16`–`17` | done | 2026-11-29 | `phase 3 briefs` |
| 16 | Scroll & cursor sync | `plan/16` | done | 2026-11-29 | `step 16: scroll & cursor sync` |
| 17 | Jumps & view switching | `plan/17` | done | 2026-11-29 | `step 17: jumps & view switching` |
| — | **Review gate Phase 3**: sync | | done | 2026-11-29 | `phase 3 review gate` |

## Log

- 2026-11-29 — **17 Jumps & view switching**: double-click / `Mod+Click` → source by word matching in the element's lines (cells, code lines; `jump.ts` both sides), Preview → Split; `preview.reveal` (`Mod+Alt+K V`, flash); view switches keep position (`view-switch.ts`, applied after layout or after the first render; into Split with sync on, via the sync mapping). Perf lines `jump` / `reveal` / `view`. Owner check pending.
- 2026-11-29 — **16 Scroll & cursor sync**: pure mapping (`sync-map.ts`, block anchors + gaps, ends eased over one screen), driver lock + echo / `adjustScroll` to tell user scrolls, re-anchor in the preview's frame before paint, cursor sync on `select` moves, marker bar outside the article; `sync.scroll`, `preview.cursorMarker`, `view.toggleScrollSync` (status bar, View menu). Memory attributed; §13 target revised by the owner (per view, leak check in 27, trims in backlog). Bench `scroll --view split`. Owner check passed.
- 2026-11-29 — **Phase 3 briefs** written (16 scroll & cursor sync + time-boxed memory investigation, 17 jumps & view switching). Proposed names: `sync.scroll`, `preview.cursorMarker`, `preview.reveal`; word-level jump by text matching (no renderer change).
- 2026-11-29 — **Review gate Phase 2 passed** by the owner (no feedback notes); memory investigation moved to 16.

- 2026-11-29 — **Session files compacted**: Phase 0–2 log, step rows and plan tables → `docs/archive/`; `DECISIONS.md` split by phase into `docs/decisions/`; `MEASUREMENTS.md` reduced to the §13 table (history archived); owner checks move into the briefs (template updated); open follow-ups get their own list.
