# Archive — PLAN.md step table, Phase 8.5

Verbatim copy, moved out of `PLAN.md` once the phase was done.

### Phase 8.5 — Polish (owner's notes, after `v0.2.0`)

From `dev/notes/FEEDBACK.md` → "Rich gate use (2026-12-11)". Briefs `dev/plan/P1`–`P3` (2026-12-11, owner's choices recorded in `dev/notes/DECISIONS.md`); the phase lives on the local branch `feat/phase-8.5` like Phase 8 (`AGENTS.md` → Git conventions). Release `0.3.0` (breaking settings change in P2).

| # | Step | Spec | Size |
|---|---|---|---|
| P1 | **Tabs & windows navigation, status bar**: `Mod+1` / `Mod+2` previous / next tab (view keys lose their default), window bar bottom left + `Mod+3` / `Mod+4` previous / next window, selected characters / lines, auto save delay setting | §4.1, §4.2, §6, §10, §11 | M |
| P2 | **One palette list + emoji popup**: `theme` = `system` (GitHub, following the OS) or GitHub light / dark, Solarized light / dark (settings migration; status bar menu, `d` / `Mod+Alt+K T` cycle the list); `:` shortcode popup (insert picker rules) | §5.3, §10, §11, `RENDERING_SPEC.md` §3 | M |
| P3 | **Visual test flake**: preview spec sizes the viewport before math / Mermaid are drawn (`07-mermaid-code · dark` 1403 vs 1249 px in CI): size it after the draw wait, explain the 1432 px Mermaid height seen with a re-measure first, same check in `rich.spec.mjs`, stable over `--repeat-each=5`; new baselines (`05-math`, `07-mermaid-code`) from CI's `update-visual` on the published branch at the gate (this branch isn't pushed) | §13.4 | S |
