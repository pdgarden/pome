# 37 — Settings fixes

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/37-settings-fixes.md`"*.

## Goal

Fix the four settings bugs found while planning Phase 9.5 (brainstorm of 2026-12-21, approved), before anything is built on top: the error toast that never leaves, autosave applying half-typed values, completion doubling a quote, and a check that a symlinked `settings.json` stays a link. At the end, editing `settings.json` in pome no longer fights the user.

## Read first

- `dev/spec/EDITOR_SPEC.md` §4.2 (auto save, saving through symlinks), §10 (notifications), §11 (settings, `keybindings.json`)
- Earlier decisions: **08** (settings owned by Rust, `jsonc.rs`, toasts), **22** (`settings.json` as a tab), **24** (keybindings errors as toasts), **P1** / **36** (auto save delay, waits for popups): `grep "· 08 ·\|· 22 ·\|· 24 ·\|· P1 ·\|· 36 ·" dev/notes/decisions/*.md`, and the current phase in `DECISIONS.md`
- Code: `app/src/main.ts` (`applySettings`, `shownProblems`, the keybindings problems toast, `isJson`), `app/src/toast.ts`, `app/src/autosave.ts`, `app/src/file-session.ts`, `app/src/settings-editor.ts` (+ test), `src-tauri/src/files/save.rs` (`write_file`, `symlink_target_updated_and_link_kept`), `src-tauri/src/files/watch.rs`, `src-tauri/src/app_commands.rs` (`SettingsService::watch`, `prepare_files`, `update_setting`, `migrate_file`), `src-tauri/src/keybindings.rs`

## Scope

- In:
  - **B1, toast never leaves.** `applySettings` shows problems as a `kind: 'error'` toast, which stays until dismissed, and nothing removes it once the file is valid; each new message adds a toast. Keep one handle for the settings toast (and one for `keybindings.json`): **replace** it when the problems change, **remove** it when none are left. `Toasts.show` returns a handle (or gains `dismiss`). Still a toast for every change in this step: step 39 limits it to changes made outside pome.
  - **B2, autosave applies half-typed values.** No auto save for `settings.json` and `keybindings.json` whatever `files.autoSave` says (`afterDelay` and `onFocusChange`): they apply on an explicit save (`Mod+S`) or when the file changes outside pome; the dirty dot shows pending changes. Match the files by canonical path against the paths Rust gives (`open_settings`, `open_keybindings`), not by name: another folder's `settings.json` is a normal file. Closing such a dirty tab asks as for any file.
  - **B3, completion adds an extra `"`.** `"defaultView": ""`, type `ri` between the quotes, pick `"rich"` → `"rich""`: the value regex captures the opening `"` and replaces up to the cursor, the closing `"` after the cursor stays. When a closing quote follows the cursor, extend the replaced range over it. Same for key completion (`"fo|"` + pick) and for `keybindings.json` (command id, `when` key, field names).
  - **B4, symlinked `settings.json`.** Developers keep dotfiles in git and symlink them. Check every write: the tab's save, `update_setting` (toggles), the theme migration, `prepare_files` (schema, template), and the same for `keybindings.json`. `write_file` already writes through symlinks (`save.rs` test): prove it for these paths with Rust tests, fix any that replaces the link with a plain file. Check that the watcher sees a change made to the link's target (another editor, `git pull` in the dotfiles repo) and that a dangling link is reported, not overwritten.
- Out (later steps, don't build): squiggles or hover (39), the frontend validator (38), any new completion (40), the quick pick (41).

## Acceptance criteria

- [ ] A bad value then a fix: one toast, gone after the fixing save; two different errors in a row: one toast, its text replaced.
- [ ] With `files.autoSave` `afterDelay` (and `onFocusChange`), typing in `settings.json` / `keybindings.json` never saves; `Mod+S` saves and applies; a Markdown file and another `settings.json` outside the config folder still auto save.
- [ ] Picking a value or key with a closing quote after the cursor leaves exactly one quote, in both files.
- [ ] `settings.json` and `keybindings.json` as symlinks: after a save, a toggle (`theme.cycle`) and a migration, the link is still a link and the target holds the change; an edit of the target outside pome applies.
- [ ] `npm run ci:local` green.

## Tests

- vitest: the toast handle (replace, remove); auto save skipped for the two config paths, kept for others (`autosave.test.ts` / `file-session.test.ts`); B3 cases for settings keys, values and keybindings completions (`settings-editor.test.ts`).
- Rust: `update_setting` / migration / `prepare_files` through a symlink (temp dir), a dangling link.
- E2E (if cheap): extend a settings scenario with a bad value then a fix, toast gone.

## Owner check

- Type a wrong value in `settings.json` with auto save on: nothing happens until `Cmd+S`; the toast appears, then leaves once fixed.
- Complete `"defaultView": "ri|"` → one quote.
- If your `settings.json` is a symlink: toggle the theme, check the link in your dotfiles repo.
- Same quote check in `keybindings.json`: `{ "ke|"` + pick → `"key": ""`; a wrong value there shows a toast that leaves once fixed.

Checked by Claude: unit tests for all four fixes; E2E `settings-edit` on the release `.app` (symlinked file, no auto save, `Cmd+S` applies, outside fix, toggle keeps the link). Not checked on screen: the toast itself and the completion popup.

## Notes and pitfalls

- `afterDelay` also fires the on-save edits (final newline): skipping auto save for the config files skips them too, which is right.
- The settings watcher compares content hashes: pome's own save of the tab goes through `save_file`, not `update_setting`; both must still trigger `settings-changed` once.
- `fs::canonicalize` of a link inside `~/Library/Application Support/pome/` resolves to the dotfiles repo: compare the open tab's path and the Rust paths both canonical.

## Finish

- Spec: E §4.2 (auto save) and §11 already describe the target (Phase 9.5 edits); fix them if the code taught otherwise, plus one `DECISIONS.md` line per choice (toast handle API, path matching).
- Complete the **Owner check**; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log, follow-ups, next step 38.
- Commit on `feat/settings`: `fix(settings): toast, no autosave, completion quotes, symlinks (step 37)`.
