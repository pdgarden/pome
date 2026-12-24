# P6 — Open a recent folder

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/P6-recent-folders.md`"*.

## Goal

Reopening a closed window: `Mod+R` and File → Open Recent list the folders whose windows were closed, and picking one opens its window with the tabs it had. The state already exists (the tabs of the last window closed per root, 50 folders, used by `pome dir/`): this step gives it a UI.

## Read first

- `dev/spec/EDITOR_SPEC.md` §3 (`pome dir/`), §4.1 (windows, roots), §4.2 (Open Recent), §10 (menus), §11 (State, `app.restoreFolderTabs`)
- Earlier decisions: **23** (windows, roots), **24** (Open Recent), **gate 5** and the Phase 6 owner requests (folder tabs restored), **F2** (Dock launch opens the last folder): `grep "· 23 ·\|· 24 ·\|· F2 ·" dev/notes/decisions/*.md; grep -i "folder" dev/notes/decisions/phase-6.md`
- Code: `app/src/recent-pick.ts`, `app/src/main.ts` (`openRecent`, `clearRecent`, `saveFolderTabs`), `app/src/quick-pick.ts`, `src-tauri/src/requests.rs` (`folder_documents`, `folder_tabs`, `open_recent`), `src-tauri/src/state.rs` (`folders`, `clear_recent`), `src-tauri/src/menu.rs` (`refresh_recent`)

## Scope

- In:
  - **`Mod+R`** lists two groups: **Folders** (the 10 last closed) then **Files** (the 30 of today). A folder row: its name, its parent path relative to home, `n tabs`. Typing filters both. The first file stays selected when it opens, so `Mod+R` `Enter` does what it does today.
  - **Picking a folder** does what `pome dir/` does: focuses the window of that root if one is open, else opens a new window with its tabs (order, active tab, each file's view and cursor; missing files skipped). `Enter` and `Mod+Enter` do the same: a folder never replaces the current window's tabs.
  - **Not listed**: folders already open in a window, folders gone from the disk, the home folder and those above it.
  - **File → Open Recent**: the same folders in a group above the files, then "Clear Recently Opened". It works with no window open. The list follows a window's closing.
  - **Command** `window.reopenClosed` "Window: Reopen Closed Window": the last closed folder of that list, at once. Palette and Window menu, no default key (bindable). Nothing to reopen: a toast.
  - **Clear Recently Opened** also forgets the folders and their tabs.
- Out (later steps / backlog, don't build): restoring every window at launch and unsaved text (hot exit, backlog); window size and position per folder; pinning; removing one entry; folders in the finder.

## Acceptance criteria

- [ ] Close a window with three tabs, `Mod+R`, pick its folder: the same tabs, order and active tab.
- [ ] A folder open in another window isn't listed; if it opens between the list and the pick, that window gets the focus, with no second one.
- [ ] With every window closed (keep running, macOS), File → Open Recent → a folder opens its window.
- [ ] `app.restoreFolderTabs: false`: the folder opens empty with the finder, as `pome dir/`.
- [ ] After Clear Recently Opened, no folder is left in the list or in `state.json`.
- [ ] `npm run ci:local` and `npm run e2e` green.

## Tests

- Rust: the list (order, cap, open roots, missing, home left out), clear merged with another process's changes, menu ids for a path with `:` or accents.
- vitest: the pick's groups, the row selected first, filtering over both, both keys on a folder.
- E2E: two files in a folder, close the window, reopen it from `Mod+R`, both tabs there.

## Owner check

- Close a project window, then `⌘R`: is the folder where you look for it? Reopen it.
- Close every window, then File → Open Recent → the folder.
- "Reopen Closed Window" from the palette: worth a default key?
- Your own `⌘R` list: are the folders the ones you expect (no stray ones from single files you opened), and does having them above the files get in the way?
- Clear Recently Opened now forgets the folders' tabs too: fine for you?

## Notes and pitfalls

- A lone file's window also has a root (its git root or its folder), so its folder shows up too: expected.
- One code path with `pome dir/`: extract it from the CLI request rather than writing a second one.
- `folders` also feeds the Dock launch (last folder) and `pome dir/`: once cleared, both open as if new. Say it in the spec.
- The list is read when the pick opens: no `is_dir` on a slow network volume on the UI thread.

## Finish

- Spec: E §4.1 (Reopen Closed Window), E §4.2 (Open Recent), E §11 (State, what clearing removes); `docs/guide.md`; `npm run docs:shortcuts` if the sheet changes. One line each in `dev/notes/DECISIONS.md`.
- Complete the **Owner check**; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log, next step P7.
- `npm run ci:local`, then commit on `feat/phase-9.6`: `feat(app): recent folders, reopen closed window (step P6)`. Don't push.
