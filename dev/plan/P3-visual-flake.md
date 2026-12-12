# P3 — Visual test flake

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/P3-visual-flake.md`"*.

## Goal

Make the visual baselines deterministic. CI's `visual` job failed once on `07-mermaid-code · dark` (1403 vs 1249 px tall, a blank band): `e2e/visual/preview.spec.mjs` sizes the viewport from `scrollHeight` **before** math / Mermaid are drawn, so the page height depends on how far the lazy drawing got. Last step of Phase 8.5, before its gate and `0.3.0`.

## Read first

- `dev/spec/EDITOR_SPEC.md` §13.4 (visual tests)
- `dev/PROGRESS.md` → Open follow-ups, the "CI `visual`" line (the numbers seen: a re-measure changes `05-math` 1017 → 979 and `07-mermaid-code` 1249 → 1432 px, the latter unexplained)
- Earlier decisions: **30** (visual harness, CI reference, `update-visual`), **36** (Rich harness, baselines from CI at the gate): `grep "· 30 ·\|· 36 ·" dev/notes/decisions/*.md`
- Code: `e2e/visual/preview.spec.mjs`, `e2e/visual/rich.spec.mjs`, `e2e/visual/playwright.config.mjs`, `e2e/visual/global-setup.mjs`, `.github/workflows/ci.yml` (`visual` job, `update-visual` input), the preview's lazy drawing (`app/preview/` math / Mermaid near-viewport observers)

## Scope

- In:
  - **Explain first**: why a re-measured `07-mermaid-code` is 1432 px (taller than both the baseline 1249 and the failing 1403): a diagram drawn at a width that differs before / after the resize, the minimap or the TOC appearing with the new height, the lazy drawing's margin, fonts. Record the cause in `DECISIONS.md` before changing the spec.
  - **Size after the draw**: in `preview.spec.mjs`, wait for every math / Mermaid block drawn (they are lazy: make them all "near", e.g. a tall first viewport or a harness switch to draw all, whichever the cause above calls for), then measure `scrollHeight`, set the viewport, wait for a stable layout (height equal over two frames), then screenshot.
  - **Same check in `rich.spec.mjs`** (its loop of three resizes is a guess: replace it by the same "drawn, then stable height" wait).
  - **Stable**: `npx playwright test --repeat-each=5` (both specs, at least the math / Mermaid / long documents) passes locally with no height change.
  - **Baselines**: heights of `05-math` / `07-mermaid-code` (and any other that moves) change; locally regenerate to compare, but the reference ones come from CI's `update-visual` on the **published** branch at the gate (this branch isn't pushed). Write the plan as an open follow-up in `dev/PROGRESS.md` for the gate.
- Out (don't build): a new visual corpus, Linux / Windows baselines (Phase 9), screenshot tolerances (keep `maxDiffPixelRatio` / `threshold`: raising them would hide the bug).

## Acceptance criteria

- [ ] The 1432 px height is explained (one `DECISIONS.md` line).
- [ ] Both specs size the page after everything is drawn and the height is stable.
- [ ] `--repeat-each=5` over the corpus passes locally, every run the same heights.
- [ ] `npm run ci:local -- --visual` green with local baselines; the gate follow-up written.

## Tests

The specs are the tests. If the harness gains a "draw everything" switch, a vitest for it in the preview code.

## Owner check

Nothing in the app. At the gate: run CI's `update-visual` on the published branch, review the PNG diff (only heights / the blank band should change), commit the baselines.

## Notes and pitfalls

- Local WebKit differs slightly from CI's `macos-latest`: compare heights, not pixels, between the two.
- Mermaid draws asynchronously in a shadow root and may re-layout after fonts load: the stable-height wait must come after `document.fonts.ready`.
- Don't keep the local PNGs if CI's differ: CI is the reference (decision 30).

## Finish

- Technical choices → `dev/notes/DECISIONS.md`. No behavior change expected.
- Update `dev/PROGRESS.md`: status, log 1–2 lines, the follow-up for the gate's baselines, the CI `visual` flake line removed, next step **review gate Phase 8.5** (owner use, then the gate PR with CI baselines, `v0.3.0`).
- `npm run ci:local -- --visual`, then commit on `feat/phase-8.5`: `test(preview): size visual pages after drawing (step P3)`. Don't push.
