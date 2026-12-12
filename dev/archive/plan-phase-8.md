# Archive — PLAN.md step table, Phase 8

Verbatim copy, moved out of `PLAN.md` once the phase was done.

### Phase 8 — Rich view (after 0.1)

Spec: `dev/spec/RICH_SPEC.md` ("Rich §n" below). Built on the local branch `feat/rich-view` (one commit per step, merged by one PR at the gate, `AGENTS.md`), behind `rich.enabled` (off until the gate, Rich §3 "Rollout"). Briefs written at phase start, adjusted to the spike (32: go, grid through the main selection).

| # | Step | Spec | Size |
|---|---|---|---|
| 32 | **Rich spike** (prototype on a throwaway branch off `feat/rich-view`): Lezer vs comrak block ranges, cursor / IME around hidden markers in WKWebView, cell editing in a widget, keystroke timing, memory with engines loaded, WebKitGTK check in the UTM VM, 0.1 reading a `rich` view → go / no-go + fallbacks | Rich §14 | M |
| 33 | **Rich view + inline rendering**: `rich.enabled`, the view (switcher, `Mod+5`, CLI, per-file state, Zen from Rich, position on switch), inline reveal, line-prefix blocks, look (Rich stylesheet from `mdv.css`) | Rich §2–§5 (line-prefix), §8, §9 | L |
| 34 | **Complex blocks** from the render: display math, Mermaid, raw HTML, front matter, images, tables as source-revealing blocks; render pipeline in Rich; zoom on double-click | Rich §2, §5 (replaced), §6 stage 1, §10 security | L |
| 35 | **Table grid editing**: the source styled as a grid, the main caret edits cells (spike 32), `Tab` handler | Rich §6 | L |
| 36 | **Slash menu, finish**: `/` picker + aliases, the §9 differences (no gutter, fold chevrons, column selection), perf / memory / accessibility targets, Rich visual harness + baselines, docs | Rich §7, §9, §10, §8 | M |

Then **review gate Rich**: `rich.enabled` default on → release `0.2.0`.
