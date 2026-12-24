# pome — notes for coding agents

pome is a fast, offline desktop markdown editor: CodeMirror 6 source editor + live preview (a port of the `mdv` viewer in a same-origin iframe), Tauri 2 shell, and a pure Rust renderer (`pome-render`, comrak + ammonia). macOS first (first release, 0.1); the Rich view (rendered editing, `dev/spec/RICH_SPEC.md`) is Phase 8, the finder (`dev/spec/FINDER_SPEC.md`) Phase 9, settings Phase 9.5, a polish phase 9.6, Windows / Linux hardening Phase 10.

`CLAUDE.md` only imports this file (`@AGENTS.md`): edit this one.

## Start here

**Entry point: `dev/PROGRESS.md`.** A session starts with *"Read `dev/PROGRESS.md` and do the next step"* and follows its **"Procedure for each session"** (one step per session, brief in `dev/plan/NN-*.md`, update `dev/PROGRESS.md`, commit per **Git conventions** below).

Sources of truth: **the specs (`dev/spec/EDITOR_SPEC.md`, `dev/spec/RENDERING_SPEC.md`, `dev/spec/RICH_SPEC.md`, `dev/spec/FINDER_SPEC.md`) win for behavior** and are edited whenever a behavior decision changes them (plus one line in `dev/notes/DECISIONS.md`). **Status lives only in `dev/PROGRESS.md`.**

## Commands

Rust needs `~/.cargo/env` in the shell (`source ~/.cargo/env` if `cargo` isn't found).

| Task | Command |
|---|---|
| Run the app | `npm run tauri dev` · with a file: `npm run tauri dev -- -- -- "$PWD/README.md:10:3"` (three `--`: past npm, past tauri's runner args, to the app; absolute path: relative ones resolve against the dev binary's cwd) |
| Release build (`.app` + `.dmg`) | `npm run tauri build` (host arch) · universal as released: `npm run tauri build -- --target universal-apple-darwin` (both Rust targets installed) |
| Release | `dev/RELEASE.md`: `npm run release:prepare -- X.Y.Z` (version files + changelog via git-cliff), tag `vX.Y.Z` → `.github/workflows/release.yml` drafts the GitHub Release · version check: `npm run set-version` |
| User docs | `docs/guide.md` (by hand), `docs/shortcuts.md` (generated: `npm run docs:shortcuts` after a keymap / title change; a test fails when stale) |
| Frontend tests | `npm test` (vitest) |
| Rust tests | `cargo test --workspace` |
| Lint | `npm run lint` (ESLint + Prettier) · `cargo clippy --workspace --all-targets -- -D warnings` · `cargo fmt --all --check` |
| Typecheck | `npm run typecheck` |
| All CI checks locally (phase branch) | `npm run ci:local` (lint, typecheck, tests, build, release checks, fmt, clippy, cargo test) · `-- --visual` adds the baselines |
| E2E (macOS, local) | `npm run e2e [-- scenario…]` on the release `.app` (screen unlocked, Accessibility for the terminal; own instance + temp `HOME`) · memory: `npm run e2e:memory` |
| Visual baselines | `npm run visual` (Playwright WebKit, preview × corpus × themes) · `npm run visual:update`, then review the PNG diff (CI's `visual` job is the reference: `update-visual` dispatch) |
| Benchmarks | `npm run bench` (criterion, `pome-render`) |
| Render snapshots | `INSTA_UPDATE=always cargo test -p pome-render --test corpus`, then review the `.snap` diff in git (corpus in `crates/pome-render/tests/corpus/`) |
| Theme stylesheets | `npm run gen:themes` after changing `app/src/themes/` (colors in `colors.ts`; writes the `*.gen.css`; a test fails when stale) |
| Settings schema fixture | `UPDATE_SCHEMA=1 cargo test -p pome schema_file` after changing `DEFS` (`src-tauri/tests/settings-schema.json`; a test fails when stale) |
| Render a file (debug) | `cargo run -p pome-render --example render -- file.md` (JSON) |
| Release checks (CSP, no remote URL in `dist/`) | `npm run build && node scripts/check-release.mjs` |
| CI | `.github/workflows/ci.yml`: `checks` (Linux), `macos`, `visual` (macOS) on PRs; `fuzz`, `bench` on `main` |
| Fuzz | `cd crates/pome-render && cargo +nightly fuzz run render -- -max_total_time=60` (nightly + `cargo-fuzz` installed) |

## Layout

```
Cargo.toml              workspace (release: LTO; pome-render at opt-level 3)
crates/pome-render/     pure render pipeline: render(text, opts) → {html, headings, footnotes, frontMatter}
src-tauri/              Tauri 2 app (binary `pome`), tauri.conf.json, capabilities/
app/                    frontend (Vite root): TypeScript strict, no UI framework
  index.html, src/      app shell (editor, panes, commands)
  preview.html, preview/ preview iframe (mdv port)
scripts/                build-time scripts: hljs tables, release checks, CI summaries
.github/workflows/      CI (step 29)
bench/                  measurement scripts + generated test documents
e2e/                    macOS E2E scenarios (System Events), memory check, visual baselines (Playwright)
assets/                 app icon, README screenshot
dev/                    agent workflow: PROGRESS.md, PLAN.md
  spec/                 EDITOR_SPEC.md, RENDERING_SPEC.md, RICH_SPEC.md, FINDER_SPEC.md (target behavior)
  plan/                 step briefs (frozen once done; briefs 01–28 use pre-28 paths)
  notes/                DECISIONS (current phase) + decisions/ (by phase), MEASUREMENTS, FEEDBACK, LINUX_VM
  reference/mdv/        mdv, the viewer the preview is ported from (behavior reference, never edit)
  reference/finder/     the finder prototype (Phase 9 ports from it, never edit)
  archive/              old logs, step tables, measurement history (not read)
docs/                   user documentation (from step 31)
```

## Rules

- **Read the spec sections listed in the brief before coding.**
- **Don't build features of later steps**: the brief's scope wins.
- **Every user action is a registered command** (from step 06): palette, menus, keybindings and CLI go through the command registry.
- **Record deviations and technical choices in `dev/notes/DECISIONS.md`** (one line each); behavior changes also edit the spec.
- **Keep the session files short** (they're read every session): log entries 1–2 lines, manual checks in the brief, numbers in `MEASUREMENTS.md`, history in `dev/archive/`.
- **No network / CDN at runtime**: every library is bundled locally (only remote images in documents, §7).
- `pome-render` stays pure: no dependency on Tauri, the UI or the file system.
- Keep the frontend entry tiny; load features on first use (code splitting, §13.1).
- **Tests, lint and typecheck green before every commit.**

## Git conventions

- **Trunk-based**: `main` is always green and releasable. Work on short-lived branches `feat/…`, `fix/…`, `docs/…`, `chore/…`, merged by PR (squash) so CI runs before `main`. `main` is protected: every change, even a one-line status fix, goes through a PR (a `docs/…` branch).
- **Exception, Phase 8 (Rich view) and Phase 8.5 (polish → `0.3.0`)**: each phase lives on one local branch (`feat/rich-view`, then `feat/phase-8.5`, from the briefs to the review gate), one commit per step (fix-ups as extra commits) that includes the `dev/PROGRESS.md` update; no PR per step. Before each commit run `npm run ci:local` (the CI `checks` + `macos` jobs; `-- --visual` adds the baselines). The branch is **never pushed**: at the gate the owner recreates its history on a new branch, which alone is pushed and reaches `main` by one PR, not squashed (rebase or merge, so each step stays a commit).
- **Phase 9 (finder → `0.4.0`)**: all its steps go on one feature branch, created by the owner: one commit per step, including the `dev/PROGRESS.md` update, no PR per step, `npm run ci:local` before each commit. It reaches `main` by one PR once the owner is happy with the phase (review gate).
- **Phase 9.5 (settings → `0.5.0`, steps 37–44)**: one local branch `feat/settings`, made from `main` (the briefs are its first commit): one commit per step (fix-ups as extra commits), including the `dev/PROGRESS.md` update, no PR per step, `npm run ci:local` before each commit. The branch is **never pushed without the owner's explicit approval**: at the gate its history is rewritten one commit per step, then Claude asks before pushing it and opening the one PR to `main` (rebase or merge, not squashed).
- **Phase 9.6 (polish → `0.6.0`, steps P4–P10)**: one local branch `feat/phase-9.6` (the briefs are its first commit), same rules as Phase 9.5: one commit per step, `npm run ci:local` before each, **never pushed**. Once the owner is happy, the history is rewritten on a new branch, and Claude asks before pushing that one and opening the PR to `main`.
- **Conventional Commits**: `type(scope): summary` (imperative, lower case, no final period).
  - Types: `feat` `fix` `perf` `refactor` `docs` `test` `build` `ci` `chore`.
  - Scopes (optional): `editor`, `preview`, `render`, `files`, `cli`, `app`, `settings`, `bench`, `dev`.
  - Breaking change (settings / `keybindings.json` format, CLI flags): `type(scope)!: …` and a `BREAKING CHANGE: …` footer.
  - A plan step ends with one commit naming it: `feat(editor): insert picker (step 27)`; a squash-merged PR takes the same form as its title.
- **Versions**: SemVer, `0.x` while the app moves fast (the first release is `0.1.0`); `1.0.0` once settings, `keybindings.json` and CLI flags are stable. Release candidates are tags `vX.Y.Z-rc.N` on `main` (no release branches); the release process itself is in step 31.
- **Never push without the owner's explicit approval**, each time (any branch, tag or PR to `pdgarden/pome`): commit locally, then ask.
- Commit / push identity: the personal account `pdgarden` (remote `git@github-pdgarden:pdgarden/pome.git`).
