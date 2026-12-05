# 30 — E2E & visual tests (macOS)

> Brief for one Claude Code session (may need two). Run with: *"Implement `dev/plan/30-e2e-visual.md`"*.

## Goal

The main user flows are checked end to end on the real macOS app, and the preview's look is protected by screenshot baselines, so later changes (and the post-v1 rewrites the owner expects) don't silently break what works today. Keyboard layout tests cover the owner's AZERTY layout.

## Read first

- `dev/spec/EDITOR_SPEC.md` §4.2 (save, crash backup), §4.4 (external changes), §6 (views), §9 (sync), §12 (keyboard principles), §13 (memory targets), §13.4 (testing)
- `dev/spec/RENDERING_SPEC.md`: the feature list (one screenshot per feature document in the corpus)
- Earlier decisions (`grep "· NN ·" dev/notes/decisions/*.md`): **05** (bench scripts, System Events), **06** (keybinding dispatcher, layouts), **07** (atomic save, crash backups), **16** (memory per view), **22–24** (tabs, single instance, `POME_INSTANCE`), **29** (CI jobs)
- Code: `bench/measure-macos.mjs` (launch, log phases, System Events keystrokes), `app/src/keys*.ts`, `crates/pome-render/tests/corpus/`, `app/preview.html`

## Scope

- In:
  - **E2E (local, not CI)**: `npm run e2e` → `e2e/macos/*.mjs`, reusing the launch / log / System Events helpers of `measure-macos.mjs` (factor them into `bench/lib/` or `e2e/lib/`), each run with its own `POME_INSTANCE` and a temp folder, never touching the owner's running pome or files. Scenarios (§13.4): open / edit / save (file content on disk checked); views (Zen / Editor / Split / Preview); scroll sync (both panes at the same block, from `sync ·` log lines); external change reloads a clean buffer and prompts for a dirty one; killed process → crash backup offered on next start; tabs + `pome other.md` forwarding; Quick Open. Results as a short pass / fail table. Needs the Accessibility permission (documented in the script header).
  - **Keyboard layouts**: unit tests (vitest, no webview) of the dispatcher with recorded `KeyboardEvent` sequences for US, French AZERTY, German QWERTZ: every default binding resolves to its command; the open follow-up "`Mod`+punctuation matched on the US physical key in CodeMirror vs the character for app keys" is checked on AZERTY (`Mod+/`, `Mod+]`) and fixed or recorded as an accepted rule in the spec §12.
  - **Visual baselines (CI)**: Playwright with its WebKit engine renders `preview.html` with each corpus document's HTML (from `pome-render`, via a small Rust example or test that dumps the HTML) in light and dark themes (and Solarized), at a fixed width and device scale; screenshots compared to approved baselines under `e2e/visual/__screenshots__/` (`toHaveScreenshot`, small threshold). A job in `ci.yml` (macOS runner, so fonts match the baselines); `npm run visual:update` refreshes them, reviewed in the PR diff. Record that Playwright's WebKit is close to, not the same as, WKWebView.
  - **Long-session memory check**: a script (local) opening a 2 000-line document, typing and switching views / tabs for ~10 min, sampling the app's memory (`ps` / `footprint`) every 30 s; no steady growth beyond the §13 targets. Numbers to `MEASUREMENTS.md`.
  - **Follow-up fixed**: `measure-macos.mjs typing` leaves a crash backup (kills a dirty app) → close cleanly or delete its backup.
- Out (later, don't build): `tauri-driver` on Windows / Linux (Phase 8), visual baselines in WebView2 / WebKitGTK (Phase 8), E2E in CI (System Events needs a logged-in GUI session with permissions: local only, record it).

## Acceptance criteria

- [x] `npm run e2e` passes every scenario on the release `.app`, without touching a running pome (owner's) or its state.
- [x] Layout tests for US / AZERTY / QWERTZ green; the `Mod`+punctuation rule decided (fix or spec §12 line).
- [x] Visual job green in CI; changing a preview CSS color makes it fail with a readable diff (tried on a branch).
- [x] Memory check run once; results in `dev/notes/MEASUREMENTS.md`.
- [x] `measure-macos.mjs typing` leaves no crash backup.
- [x] `cargo test --workspace` and `npm test` green, clippy / typecheck / lint clean.

## Tests

This step is mostly tests: E2E scripts, layout unit tests, visual baselines. Keep them fast: E2E < ~3 min, visual job < ~5 min.

## Owner check

Checked by Claude: layout tests (US / French / German, macOS and Windows / Linux) green; `⌘⇧:` didn't toggle comments in the real app on the owner's French layout before the fix (System Events probe); real WKWebView key events recorded on French. Visual job green on PR #4 (CI runner reproduces the local baselines); throwaway PR #5 (body text `#1f2328` → `#2f2338`) went red with per-screenshot pixel counts and the report artifact, closed and deleted. A first E2E run happened with the screen locked (keys went to the lock screen, nothing painted): the runner now refuses to start when locked. Second part: `npm run e2e` 8 / 8 pass (40 s) on the release `.app`; memory check run (10 min): no leak after WebKit reclaim (retained growth 1 MiB), the plain footprint climbs ~200 MiB and is returned on memory pressure (`MEASUREMENTS.md`).

- Optional: run `npm run e2e` once yourself (screen unlocked, hands off for ~1 min): 8 scenarios, `layout-keys` runs only on the French layout. `npm run e2e:memory` takes ~11 min and posts `org.WebKit.lowMemory` (Safari etc. drop caches).
- Skim the visual baselines in `e2e/visual/__screenshots__/` (light / dark, Solarized on 01, 04, 07): they are now "approved".
- Try on your layout: `⌘⇧:` toggles a comment, `⌘⌥⇧)` / `⌘⌥⇧(` indent / outdent (they type `]` / `[`), `⌘⇧$` next tab. Before, `⌘$` indented (US position of `]`): it no longer does (§12).
- Make `visual` a required check in the branch ruleset (with `checks` and `macos`, owner check 29).

## Notes and pitfalls

- System Events keystrokes go to the frontmost app: target the test instance by PID (the owner's own pome is usually running). The owner types on AZERTY: keystroke strings must be layout-proof (prefer `key code`).
- Fonts: baselines are only comparable on the same OS / font set; macOS runner only, and the owner's machine may differ slightly (allow updating from CI artifacts).
- Mermaid / Temml render asynchronously: wait for their "drawn" signal before the screenshot; mask or exclude animated / time-dependent parts.

## Finish

- Technical choices (Playwright WebKit, local-only E2E, thresholds) → one line each in `dev/notes/DECISIONS.md`; a behavior decision on keys → spec §12 + a line.
- Numbers → `dev/notes/MEASUREMENTS.md` (+ raw rows in the archive history).
- Complete the **Owner check** section above with what wasn't checked.
- Update `dev/PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step (31).
- Commit (on a branch, merged by PR): `test: macOS E2E, layouts, visual baselines (step 30)`.
