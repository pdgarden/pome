# Archive — PROGRESS.md steps table and log, Phase 8 (as of 2026-12-11)

Verbatim copy, moved out of `PROGRESS.md` when the Phase 8.5 briefs were written. Not read at session start.

## Steps

| # | Step | Brief | Status | Date | Commit |
|---|---|---|---|---|---|
| — | *Write Phase 8 briefs (32–36)* | `dev/plan/32`–`36` | done | 2026-12-08 | `docs(dev): phase 8 briefs` |
| 32 | Rich spike (prototype on `spike/rich`, go / no-go): **go** | `dev/plan/32` | done | 2026-12-08 | `docs(dev): rich spike, go / no-go (step 32)` |
| 33 | Rich view + inline rendering, `rich.enabled` | `dev/plan/33` | done | 2026-12-08 | `feat(editor): rich view and inline rendering (step 33)` |
| 34 | Rich complex blocks from the render | `dev/plan/34` | done | 2026-12-08 | `feat(editor): rich complex blocks from the render (step 34)` |
| 35 | Table grid editing (source styled as a grid, 32) | `dev/plan/35` | done | 2026-12-08 | `feat(editor): table grid editing in rich (step 35)` |
| 36 | Slash menu, finish (baselines, targets, docs) | `dev/plan/36` | done | 2026-12-09 | `feat(editor): slash menu, rich finish (step 36)` |
| — | **Review gate Rich**: `rich.enabled` on by default, `v0.2.0` | | done | 2026-12-11 | `chore(release): v0.2.0` (#13) |

## Log

- 2026-12-11 — **Rich review gate passed**; history rewritten one commit per step (PR #12, rebase-merged), Rich visual baselines from CI; **`v0.2.0` released** (PR #13, universal `.dmg`, owner smoke-tested).
- 2026-12-11 — Rich gate: `rich.enabled` default on (settings, guide, specs; e2e `rich-views` turns it off then on); ci:local and full E2E green.
- 2026-12-11 — Owner request: View: Cycle Views follows the `cycleViews` setting (default Rich, Preview), default key `Mod+;`. Owner checked.
- 2026-12-10 — Rich gate G1: views Editor | Rich | Split | Preview, Zen a toggle over Editor / Rich (`Mod+Alt+K Z`), compact status bar switcher (native menu), `Mod+1` Rich / `Mod+2` Preview, `defaultView` default `rich`; per-file `zen` migrated to a boolean; E2E `views` / `rich-views` rewritten. Owner checked.
- 2026-12-10 — Rich gate G4: owner picked "C · Compact" from the proposals (now `dev/archive/slash-menu-proposals.html`); completion popup in theme colors, glyph + markdown pill rows (E §10, Rich §7). Owner checked.
- 2026-12-10 — Rich gate G3: selection clamped to the text column, then reverted at the owner's request (preferred as before); won't fix.
- 2026-12-10 — Rich gate G2 fixed: `text` + a lone `-` / `- ` line under a cursor draws as paragraph + list item in progress, not a setext h2 (Rich §5); fix-up: the paragraph's heading bold reset too. Owner checked.
- 2026-12-09 — 36 owner check: passed (bundle +7.1 KB accepted; IME / VoiceOver left unchecked, trusted); fix-up: auto save `afterDelay` waits while a completion popup is open (its final newline closed the picker at the end of a file).
- 2026-12-09 — 36 done: slash menu (`/` in an empty block in Rich, `rich.slashMenu`, empty items turn into the block, full aliases rank first), heading fold chevron, `rich.revealAll`, Rich visual harness (46 local baselines, git-ignored until the gate), E2E `rich-edit`, guide Rich section, spec edits; palette table ops lazy; typing / memory re-measured (≈ Editor, Rich < Split).
- 2026-12-09 — 35 owner check fix-ups: clicks land in the cell under the pointer (WebKit hit the next cell), `Esc` selects the whole cell (arrows move cell to cell, `Esc` again leaves), `Cmd+A` selects the cell first; then drag selection in a cell (broken by the click fix) via the browser's caret hit test, checked in WebKit (Playwright); Japanese IME left unchecked by the owner (trusted). Owner check 35 passed.
- 2026-12-08 — 35 done: the cursor's top-level table edits as a grid (source lines styled as cells, caret clamp, cell keys, `\|` / `<br>` / paste escaping, hover `+` and handle menus), click on a drawn cell lands in it; align / "Edit as Source" palette commands; table edits isolated in undo (Editor too).
- 2026-12-08 — 34 owner check fix-ups: `<summary>` click toggles (it revealed the source) and open `<details>` stay open, code-line background translucent (hid the selection, from 33), `mermaid` label on hover; remote images, Japanese IME and the large file left unchecked by the owner (trusted). Owner check 34 passed.
- 2026-12-08 — 34 done: math / Mermaid / tables / HTML / front matter drawn from the render (per-tab `rich:` stream, same-source placement, reveal + live result), `$$` and inline math in the editor's Lezer tree, inline math and images, zoom in the main window, large-file banner; memory Rich < Split; main +2.8 KB (phase +5.5, over by 0.5).
- 2026-12-08 — 33 owner check fix-ups: full-height blank line under a cursor (short caret), Preview-drawn bullets and task boxes, E2E `rich-views`; Japanese IME and `preview.tablesWide` dropped by the owner; `Mod+5` "not working" was the owner's Karabiner rule (`Cmd+5` → `[`), not pome. Owner check 33 passed.
- 2026-12-08 — 33 done: Rich view behind `rich.enabled` (switcher, `Mod+5`, menu, CLI, per-file, Zen from Rich), inline reveal + line-prefix blocks from the Lezer tree, Preview-like stylesheet, lazy chunk (+2.7 KB main); emoji via the render's table; typing bench on a temp `HOME`.
- 2026-12-08 — 32 done: **go**, no scope cut; grid = source styled as a grid (main caret), 0.1.x `rich` fallback accepted (Rich §3 edited); briefs 33–35 adjusted; a mis-aimed typing bench toggled the owner's `preview.tablesWide`.
- 2026-12-08 — 32 part 1: Lezer / comrak block-range test kept (agree except `<details>` groups, `$$`, footnotes), `typing --palette`; prototype + happy-dom checks on `spike/rich`; 0.1.0 check done; UI session next.
- 2026-12-08 — Phase 8 briefs 32–36 written; the phase moves to one local branch `feat/rich-view` (commit per step, `npm run ci:local`, one PR at the gate), pushes only with the owner's approval.
- 2026-12-07 — Rich view spec adopted (`dev/spec/RICH_SPEC.md`) as Phase 8 (32–36), Windows / Linux moved to Phase 9 (37–39); trunk-based behind `rich.enabled`.
