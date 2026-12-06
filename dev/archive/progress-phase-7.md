# Archive — PROGRESS.md steps table and log, Phase 7 (as of 2026-12-06)

Verbatim copy, moved out of `PROGRESS.md` at the 0.1 gate. Not read at session start.

## Steps

| # | Step | Brief | Status | Date | Commit |
|---|---|---|---|---|---|
| — | **Phase 7 briefs**: macOS v1 scope decided by the owner, briefs 28–31 written | `dev/plan/28`–`31` | done | 2026-12-05 | `phase 7 briefs` |
| 28 | Repo layout, conventions, GitHub | `dev/plan/28-repo-conventions.md` | done | 2026-12-05 | `chore: repo layout, conventions (step 28)` |
| 29 | CI | `dev/plan/29-ci.md` | done | 2026-12-05 | `ci: GitHub Actions checks, macOS build, fuzz, bench (step 29)` |
| 30 | E2E & visual tests (macOS) | `dev/plan/30-e2e-visual.md` | done | 2026-12-05 | `test: macOS E2E, layouts, visual baselines (step 30)` (#4) + `test: memory check after WebKit reclaim (step 30)` |
| 31 | Packaging, docs, release process (macOS) | `dev/plan/31-packaging-docs-release.md` | done | 2026-12-06 | `build: macOS dmg, docs, release workflow (step 31)` (#7) |
| — | **Review gate 0.1**: first macOS release (`v0.1.0`) | | todo | | |

## Log

- 2026-12-06 — **31** (part 2): version 0.1.0 instead of 1.0.0 (milestone "first release"), Homebrew tap dropped (`.dmg` only); PR #7 merged, `v0.1.0-rc.1` built by the release workflow, `.dmg` verified, owner first open OK, pre-release published.
- 2026-12-05 — **31** (part 1): universal ad hoc signed `.dmg` (macOS 12+), `.md` / `.markdown` Open With (OS open events, cold / warm), Help → guide / generated shortcuts sheet / Check for Updates…, `keybindings.json` `os` field (was missing), version script, `cliff.toml` + hand-written 0.1.0-rc.1 changelog, `release.yml`, cask generator, `dev/RELEASE.md`; version 0.1.0-rc.1 (was 1.0.0-rc.1: owner keeps 0.x, milestone "v1" renamed "first release / 0.1"). Tag and owner checks pending; Homebrew tap dropped for 0.1 (owner, 2026-12-06).
- 2026-12-05 — **30** (part 2): `npm run e2e` 8 / 8 pass; memory check: the plain footprint climbs ~200 MiB in 10 min (WebKit keeps garbage until pressure), so it now measures after `org.WebKit.lowMemory` with a warm-up: retained growth 1 MiB, no leak.
- 2026-12-05 — **30** (part 1, PR #4): layout tests US / AZERTY / QWERTZ; `Mod`+punctuation editing keys now matched on the character like app keys (AZERTY `⌘⇧:` comment fix), shifted punctuation on the physical key (§12); `e2e/` (8 System Events scenarios, own instance + temp `HOME`, memory script, shared helpers with bench); Playwright visual job (46 baselines); bench `typing` cleans its crash backup. E2E / memory runs pending (screen locked).
- 2026-12-05 — **29** CI: `.github/workflows/ci.yml` (`checks` Linux, `macos` with `.app` artifact, `fuzz` + `bench` on `main`), `scripts/check-release.mjs` (CSP + no remote URL in `dist/`), bundle sizes and bench table in job summaries, README badge; PR #1.
- 2026-12-05 — **28** repo layout: agent files under `dev/`, `AGENTS.md` (+ `CLAUDE.md` import, git conventions), `LICENSE`, README + screenshot; public repo `pdgarden/pome` created, pushed as one squashed commit (old history on local `backup/pre-public`).
- 2026-12-05 — **Phase 7 briefs** (28–31): owner chose a macOS-only v1 from a public GitHub repo (ad hoc signed, no Apple account), agent files under `dev/`, `AGENTS.md`, trunk-based + Conventional Commits; Windows / Linux → Phase 8.
