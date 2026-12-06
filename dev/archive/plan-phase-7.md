# Archive — PLAN.md step table, Phase 7

Verbatim copy, moved out of `PLAN.md` once the phase was done.

### Phase 7 — macOS first release (0.1): repo, CI, tests, release

Owner's choice at gate 6: the first release is macOS only, from a public GitHub repo; no Apple Developer account (ad hoc signed, not notarized).

| # | Step | Spec | Size | → |
|---|---|---|---|---|
| 28 | **Repo layout, conventions, GitHub**: agent files under `dev/`, `AGENTS.md` (+ `CLAUDE.md` import), `LICENSE`, README; trunk-based branches, Conventional Commits, SemVer; push to the public repo | §16 | S | — |
| 29 | **CI**: GitHub Actions, Linux checks (lint, typecheck, frontend + `pome-render` tests) + macOS (all tests, release `.app`), fuzz smoke, bench report (no gate), CSP / no-remote-URL check | §13.1, §13.4 | M | 28 |
| 30 | **E2E & visual tests (macOS)**: scripted UI flows on the release app (local), keyboard layout tests (US / AZERTY / QWERTZ), preview screenshot baselines in CI (Playwright WebKit), long-session memory check | §12, §13, §13.4 | L | 29 |
| 31 | **Packaging, docs, release process**: universal ad hoc signed `.dmg`, file associations, light guide + generated shortcuts sheet (Help menu), `git-cliff` changelog, release workflow on tags, `v0.1.0-rc.1` | §3, §10, §15 | L | 29 |
