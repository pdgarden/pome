# Decisions

*Why* something was decided or changed. Format, one line per entry (≤ ~200 characters, two lines at most):
`date · step · decision · why · link to spec § if behavior changed`. Newest last.

- **New entries go below**, under the current phase.
- At each phase gate the section is moved to `dev/notes/decisions/phase-N.md`.
- Earlier decisions are read only when a brief cites them by step: `grep "· 12 ·" dev/notes/decisions/*.md`.

| File | Steps |
|---|---|
| `dev/notes/decisions/phase-0.md` | 01–05, gate 0 |
| `dev/notes/decisions/phase-1.md` | 06–08 (M1) |
| `dev/notes/decisions/phase-2.md` | 09–15 |
| `dev/notes/decisions/phase-3.md` | 16–17 |
| `dev/notes/decisions/phase-4.md` | 18–21, gate 4 |
| `dev/notes/decisions/phase-5.md` | 22–24, gate 5 |
| `dev/notes/decisions/phase-6.md` | 25–27, owner requests, gate 6 |

## Current phase (Phase 6 gate → Phase 7)

- 2026-12-05 · gate 6 · v1 = macOS only; Windows / Linux hardening, CI and packaging moved to Phase 8 (32–34) · owner: release for own use first · E §15 (edited in 31)
- 2026-12-05 · gate 6 · Public GitHub repo; no Apple Developer account for v1 (ad hoc signature, first open via right-click) · owner's choice · E §15 (edited in 31)
- 2026-12-05 · gate 6 · Agent workflow files move under `dev/`, `CLAUDE.md` → `AGENTS.md` (CLAUDE.md imports it); git: trunk-based `main` + short PR branches, Conventional Commits, SemVer, rc as tags · owner · step 28
- 2026-12-05 · gate 6 · Release process in 31, not a step of its own (git conventions in 28) · it needs CI (29); keeps the phase at 4 steps
- 2026-12-05 · gate 6 · The current icon (yellow apple, green background) is the final app icon · owner · replaces decision 01's "real icon before packaging"
- 2026-12-05 · 28 · Layout: product at the root, agent workflow in `dev/` (`spec/`, `plan/`, `notes/`, `archive/`), `docs/` kept for user docs (31); frozen briefs 01–28 keep old paths (`dev/plan/README.md` maps them) · clean public root · step 28
- 2026-12-05 · 28 · `AGENTS.md` holds the agent instructions (+ git conventions), `CLAUDE.md` is only `@AGENTS.md` · one file for every agent · step 28
- 2026-12-05 · 28 · Step commits: `type(scope): <title> (step NN)` (Conventional Commits) instead of `step NN: …` · conventions section in `AGENTS.md` · step 28
- 2026-12-05 · 28 · Public history starts at one squashed commit as `pdgarden` (old history kept locally on a backup branch) · owner · step 28
- 2026-12-05 · 28 · README screenshot from the release app with a neutral demo document, `POME_INSTANCE` test instance (owner's pome untouched) · step 28
- 2026-12-05 · 29 · CI jobs per OS: `checks` on Linux (frontend + `pome-render`, no WebKitGTK), `macos` (clippy / tests of the whole workspace, release `.app` artifact 7 days); both required on PRs · fast feedback; Linux app is Phase 8
- 2026-12-05 · 29 · `fuzz` (60 s, nightly, `cargo-fuzz` via `taiki-e/install-action`) on `main` + weekly, `bench` on `main` only, criterion table in the job summary, no gate · shared runners too noisy for a 10 % gate · `--target x86_64-unknown-linux-gnu` explicit: the prebuilt `cargo-fuzz` is musl and defaults to the musl target, which ASan rejects
- 2026-12-05 · 29 · Release checks in `scripts/check-release.mjs` (Linux job, on the Vite build): CSP set and local-only for scripts / styles / fonts / connect, no remote URL in `dist/` except an allowlist of inert strings (XML namespaces, library error-message links) · closes "CSP inactive under `tauri dev`"
- 2026-12-05 · 29 · Bundle sizes in the job summary, compared with the last `main` run through an Actions cache entry (`bundle-size-main-*`) · cheap, no artifact download, no extra permission
- 2026-12-05 · 29 · CI fails on pending snapshots (`INSTA_UPDATE=no`) and on any file a step leaves in the tree (`git status --porcelain`)
- 2026-12-05 · 30 · Punctuation editing keys (`Mod+/`, `Mod+]`) matched by the dispatcher's rule (one CodeMirror `any` binding on `strokeMatches`), not CodeMirror's US-position fallback: `⌘⇧:` (AZERTY `/`) didn't toggle comments (seen on the real app); macOS `Option` ignored for them like `Shift` · E §12 edited
- 2026-12-05 · 30 · Punctuation bindings naming `Shift` / `Alt` (`Mod+Shift+]`, `Mod+Alt+[`) matched on the physical US key: WebKit reports `}` for `⌘⇧]`, so tab next / previous never matched on US; accepted gaps per layout listed in §12 · E §12 edited
- 2026-12-05 · 30 · E2E on macOS = Node scripts driving the release `.app` through System Events (keys by PID-targeted frontmost) and checked by the disk + `debug.perf` log lines (`view ·`, `banner: …`, `sync ·`), not `tauri-driver` (no macOS WebDriver for WKWebView) · local only: needs a logged-in, unlocked GUI session with Accessibility; refuses to run with the screen locked
- 2026-12-05 · 30 · E2E isolation: own `POME_INSTANCE` + a temporary `HOME` (Tauri's data / config dirs follow `HOME`: settings, state, backups, logs) · the owner's pome, files and state are never touched; shared helpers in `e2e/lib/macos.mjs` (bench uses them too)
- 2026-12-05 · 30 · Visual baselines = Playwright WebKit on the Vite build's `preview.html` fed by `pome-render` (`visual_corpus` example), 900 px, scale 1, Preview view, default prefs; 20 corpus docs × GitHub light / dark + 3 × Solarized light / dark, capped at 4 000 px · close to WKWebView, not identical: guards the preview CSS / DOM, the app itself is `npm run e2e`'s job
- 2026-12-05 · 30 · Screenshot threshold: `maxDiffPixelRatio` 0.001, per-pixel `threshold` 0.02 (0.05 and Playwright's default 0.2 let a body-text color change from `#1f2328` to `#2f2338` pass; 0.02 fails 19 of 46); the CI `visual` job (macOS runner) is the reference, baselines refreshed from its `update-visual` dispatch artifact when fonts differ from a local Mac
- 2026-12-05 · 30 · Leak check = footprint after `org.WebKit.lowMemory` (WebKit's memory-pressure path: GC, caches dropped), after 3 warm-up rounds vs at the end, not the plain footprint: WKWebView keeps garbage and freed pages until pressure (+200 MiB in 10 min of heavy view switching, all returned) · `e2e/memory-macos.mjs`; the notification reaches every WebKit process on the machine (harmless cache drops)
- 2026-12-05 · 30 · Ruleset `main`: required status checks `checks`, `macos`, `visual` (GitHub Actions app, branch need not be up to date) added via `gh api` at the owner's request, next to their PR / no-deletion / no-force-push rules · closes owner check 29; with the PR rule on, every change (doc fixes too) goes through a PR
- 2026-12-05 · 31 · macOS v1 = universal `.dmg` (Tauri `dmg` target, default layout), ad hoc signed (`signingIdentity: "-"`), not notarized, `minimumSystemVersion` 12.0 (macOS 12 runs Safari 16+ WebKit, the build target) · owner: no Apple account · E §15
- 2026-12-05 · 31 · Version in one place per ecosystem: workspace `Cargo.toml` (Tauri reads it: `tauri.conf.json` has no `version`), kept in step with `Cargo.lock`, `package.json`, `package-lock.json` by `scripts/version.mjs` (+ test) · brief 31
- 2026-12-05 · 31 · File associations `.md` / `.markdown`, role Editor, rank Alternate (offered in Open With, never the default handler); no document icon (Tauri has no per-type icon field) · E §15
- 2026-12-05 · 31 · OS opens (`RunEvent::Opened`) become `pome -- <paths>` requests from `$HOME` (`os_open.rs`); a bare cold launch with no terminal holds its default request until `Ready`; files received before (AppKit sends a launch's files before `didFinishLaunching`: seen open event → setup → `Ready`) replace it, so no extra empty window · E §15
- 2026-12-05 · 31 · Help menu: `help.guide`, `help.shortcutsSheet` (bundled `docs/*.md`, read-only, Preview view), `help.checkForUpdates` (Releases page, URL in Rust so `dist/` stays without remote URLs); `F1` keeps `help.shortcuts` (the brief's name was taken) · E §10, §15
- 2026-12-05 · 31 · `docs/shortcuts.md` generated by a vitest test from `defaultKeymapFor(mac)` + titles read from `main.ts` / `EDIT_COMMANDS` (registering needs the whole app); numbered series collapsed; `UPDATE_DOCS=1` rewrites, otherwise the test fails when stale · brief 31
- 2026-12-05 · 31 · `keybindings.json` gained `"os": "mac" | "windows" | "linux"` (feedback assumed it existed; it didn't): other platforms' entries are skipped, a bad value warns · E §11
- 2026-12-05 · 31 · Changelog: `cliff.toml` (Features / Fixes / Performance / Refactoring; docs, chore, ci, test, build hidden); 1.0.0-rc.1's section by hand (public history is one squashed commit); later sections prepended by `npm run release:prepare`, release notes = the `CHANGELOG.md` section (`scripts/release.mjs notes`) · brief 31
- 2026-12-05 · 31 · Homebrew: cask in `pdgarden/homebrew-tap` generated by `scripts/release.mjs cask`; no quarantine stripping in the cask (Homebrew dropped `--no-quarantine`; stripping silently would bypass Gatekeeper for the user): caveats give Open Anyway / `xattr` · brief 31
- 2026-12-05 · 31 · No updater in v1 (E §15 "after v1"); CI's `macos` job builds `--bundles app` only (the `.dmg` is the release workflow's) · brief 31
- 2026-12-06 · 31 · First release is `0.1.0` (rc `0.1.0-rc.1`), not `1.0.0`; the "v1" milestone becomes "first release" / gate 0.1 (frozen briefs keep "v1"); `1.0.0` once settings, `keybindings.json` and CLI are stable · owner: the app still moves fast · E §14–16, AGENTS.md
- 2026-12-06 · 31 · No Homebrew tap for 0.1: install = the release `.dmg` only; `scripts/release.mjs cask` kept for later (backlog) · owner: no second repo to maintain yet · E §15
