# 31 — Packaging, docs, release process (macOS)

> Brief for one Claude Code session (may need two). Run with: *"Implement `dev/plan/31-packaging-docs-release.md`"*.

## Goal

pome can be installed on a Mac from a GitHub Release (`.dmg` or Homebrew), opens `.md` files from Finder, and ships a light user guide and cheatsheet. Releasing is one documented, repeatable process: tag → CI builds → GitHub Release with a changelog. Ends with `v0.1.0-rc.1`; `v0.1.0` is tagged at the 0.1 review gate (versions stay `0.x` while the app moves fast; owner, 2026-12-06). No Apple Developer account (owner's choice): the app is signed ad hoc, not notarized.

## Read first

- `dev/spec/EDITOR_SPEC.md` §3 (CLI, PATH install), §10 (app chrome, menus), §15 (distribution)
- `dev/notes/FEEDBACK.md` (Phase 5 gate: documentation, cheatsheet, `keybindings.json` portability)
- Earlier decisions (`grep "· NN ·" dev/notes/decisions/*.md`): **01** (icon), **08** (install `pome` command, app menu), **18** (`F1` reference), **24** (`keybindings.json`), **28** (conventions, versions), **29** (CI)
- Code: `src-tauri/tauri.conf.json` (bundle), `src-tauri/src/` menus and CLI install, `app/src/commands*.ts` (registry: ids, titles, keys, `when`), `app/src/reference*.ts` (`F1`)

## Scope

- In:
  - **Bundle**: universal (`universal-apple-darwin`) `.app` in a `.dmg` (Tauri `dmg` target, background / layout default), macOS 12+ (`minimumSystemVersion`), ad hoc signature (`signingIdentity: "-"`) so it runs on Apple Silicon. Version from one place (`tauri.conf.json` / `package.json` / `Cargo.toml` kept in step by a small script or `cargo set-version`).
  - **File associations**: `.md`, `.markdown` (`bundle.fileAssociations`, role Editor, not default handler), "Open with pome" in Finder opens a tab (through the existing single-instance path; check the Apple Event `openFile` reaches it on cold and warm start).
  - **Icon**: the current one (yellow apple on a green background, `assets/app-icon.svg`) is the final icon (owner, 2026-12-05): check every size is generated for the `.dmg` / Finder (`npx tauri icon`), including the document icon if file associations need one.
  - **Homebrew**: a cask in the owner's own tap (`homebrew-tap` repo, `brew install <owner>/tap/pome`), pointing at the release `.dmg` with its sha256; the cask's caveats explain the first-open step. Check the current Homebrew policy for unsigned casks in third-party taps (quarantine flag) and record what works.
  - **Updater**: not in the first release (spec §15 edited: "auto-update after the first release"); the Help menu gets "Check for Updates…" only if trivial (opens the Releases page). Record.
  - **User docs** (light: they will change with every release):
    - `docs/guide.md`: one page — install (incl. Gatekeeper: right-click → Open, or `xattr -dr com.apple.quarantine /Applications/pome.app`), CLI (`pome` command, flags), views, settings and `keybindings.json` (format, `os` field, example), where logs / state live.
    - **Cheatsheet generated from the command registry** (`docs/shortcuts.md`, by a script run in `npm run build` or a test that fails when it is stale), so it never drifts; grouped like the `F1` reference; markdown syntax cheatsheet section (short).
    - Both bundled as resources and opened read-only in a pome tab from the Help menu ("pome Guide", "Keyboard Shortcuts"; commands `help.guide`, `help.shortcuts`).
    - README: install section (Release `.dmg`, Homebrew), links to the guide.
  - **Release process**:
    - `CHANGELOG.md` generated from Conventional Commits by `git-cliff` (config `cliff.toml`, groups Features / Fixes / Performance; `chore` / `ci` / `test` hidden).
    - `.github/workflows/release.yml` on tags `v*`: CI checks, universal `.dmg` build, GitHub Release (draft, marked pre-release for `-rc.N`) with the `.dmg`, its sha256 and the changelog section.
    - `dev/RELEASE.md` (≤ ~30 lines): checklist — bump version (script), update changelog, commit `chore(release): vX.Y.Z`, tag, push, check the draft, publish, update the cask's version / sha (script or manual steps), smoke test the downloaded `.dmg` on a clean user account if possible.
    - Cut **`v0.1.0-rc.1`** through this process.
  - Spec §15: macOS row = universal `.dmg`, ad hoc signed, not notarized (no Apple account); Homebrew cask in the owner's tap; Windows / Linux after the first release. One line in `DECISIONS.md`.
- Out (Phase 8 / backlog, don't build): Windows / Linux packages, notarization, updater, Mac App Store, Flatpak, a docs website.

## Acceptance criteria

- [ ] Tag `v0.1.0-rc.1` → draft pre-release with a universal `.dmg` (runs on Apple Silicon; `lipo -info` shows both archs) and the changelog section.
- [ ] Downloaded `.dmg` → drag to Applications → first open via right-click works; `pome` CLI install from the menu still works from `/Applications`.
- [ ] Finder "Open with pome" on a `.md` opens it, cold and warm.
- [ ] `brew install <owner>/tap/pome` installs the rc (or the documented manual step if quarantine blocks it).
- [ ] Help menu opens the guide and the shortcuts sheet in a tab; the sheet matches the registry (test fails if a binding changes without regenerating).
- [ ] `cargo test --workspace` and `npm test` green, clippy / typecheck / lint clean.

## Tests

Cheatsheet staleness test; version-sync script test (all three files agree); a unit test for the file-association open path if it goes through new code.

## Owner check

- Install the rc from the GitHub Release `.dmg` (remove the dev / old `.app` first), and once with Homebrew.
- Open a `.md` from Finder with "Open with pome", read the guide and shortcuts from the Help menu.
- Use the rc daily until the 0.1 gate; notes in `dev/notes/FEEDBACK.md`.

Checked by Claude (2026-12-05): local universal build (`lipo -archs` → `x86_64 arm64`, `codesign --verify --deep --strict`, `LSMinimumSystemVersion` 12.0, `.md` / `.markdown` Editor + Alternate, docs in `Resources/docs/`); "Open with" via LaunchServices on a renamed copy (own bundle id, `POME_INSTANCE`, temp `HOME`): cold → one window with the file, warm → a tab in the running app, bare launch → `Untitled-1`; version / changelog / cask / sheet tests.

Not checked by Claude (screen locked, or needs the owner's go-ahead):
- **Help menu** in the app: pome Guide and Keyboard Shortcuts Sheet open read-only in Preview (with the "Edit anyway" banner), Check for Updates… opens the Releases page, also with no window open (keep running).
- The **release workflow** on GitHub (tag `v0.1.0-rc.1`), the downloaded (quarantined) `.dmg`'s first open on macOS 15+ (Open Anyway), Gatekeeper's wording for an ad hoc signed app.
- **Homebrew**: the `pdgarden/homebrew-tap` repo (to create), `brew install pdgarden/tap/pome`, first open after it.
- Finder's own "Open With → pome" menu (tested through `open -a`, which sends the same Apple Event) and a drop on the Dock icon.
- `pome` CLI install from `/Applications/pome.app`.

## Notes and pitfalls

- A universal build needs both Rust targets (`rustup target add x86_64-apple-darwin aarch64-apple-darwin`) locally and in CI.
- Unsigned (ad hoc) apps get the quarantine flag when downloaded: the first-open step must be in the README, the guide and the cask caveats.
- `keep running` / single instance with the Finder open event: the app may be launched by the OS with the file as an Apple Event, not argv — test both.
- Docs are deliberately short; the `F1` reference stays the in-app source of truth for keys.

## Finish

- Behavior changed vs the spec (§15, Help menu commands §10) → edit the spec + one line each in `dev/notes/DECISIONS.md`. Technical choices → `DECISIONS.md` only.
- Complete the **Owner check** section above with what wasn't checked.
- Update `dev/PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step (**Review gate 0.1**).
- Commit (on a branch, merged by PR): `build: macOS dmg, Homebrew cask, docs, release workflow (step 31)`.
