# F3 — Finder: create and finish

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/F3-finder-create.md`"*.

## Goal

The finder creates files and folders from a typed path and suggests past queries. Then the phase is closed: end-to-end tests, measurements, user docs, ready for the owner's review gate and `0.4.0`.

## Read first

- `dev/spec/FINDER_SPEC.md` §3 (`file.newInFolder`, `file.goToCurrentFolder`), §4.4, §6, §8 (create row), §9, §9.2, §12, §13, §14 (acceptance criteria)
- `dev/spec/EDITOR_SPEC.md` §4.2 (untitled, open rules), §11 (state), §12 (chords)
- Earlier decisions: **08** (`state.json`), **24** (Clear Recently Opened), **F1**, **F2**; `dev/notes/FEEDBACK.md` for the owner's notes on F2
- Code: `src-tauri/src/finder/`, `src-tauri/src/state.rs` (merge on save, `clear_recent`), `app/src/finder/`, `app/src/keymap.ts`
- Code to port: `dev/reference/finder/src-tauri/src/finder/create.rs`; `suggest`, `pushHistory`, `acceptNextSegment` in `dev/reference/finder/src/finder/logic.ts`

## Scope

- In:
  - The owner's notes on F2, first (**done** 2026-12-16): a launch from the Dock opens the last folder used, home only as the fallback (E §3); a home root is indexed only at the first search everywhere (Finder §5.1).
  - **Create plan** in the answer of `finder_query`, and `finder_create(query)`: §6, every refusal, "create new" semantics, the index updated at once.
  - **Create row** and its preview; `Mod+Enter` whatever the selection, `Enter` on the row; a folder is then browsed, a file opened.
  - **`file.newInFolder`** (`Mod+Alt+K N`, "File: New File in Folder…"): keymap, palette, File menu.
  - **Current file's folder** (owner, 2026-12-16; Finder §4.4): `Ctrl+G` in the finder and the command `file.goToCurrentFolder` (palette, no default key). Inside the root it browses; outside, the root changes first.
  - **Suggestions** (§9.2): per-root past queries in the app state (200 queries, 50 roots), cleared by "Clear Recently Opened", never logged.
  - E2E scenarios for creating a file and a folder, for a refused path, and for `Ctrl+G` with a file inside and outside the root.
  - Final measurements of §12, startup A/B against `v0.3.0`.
  - Docs: `docs/guide.md` (the finder, its settings, `Mod+Enter` creates, `Mod+Shift+Enter` opens a window, `Ctrl+G`), `npm run docs:shortcuts`.
- Out (don't build): rename, move, delete, a rendered preview, find in files (§1).

## Acceptance criteria

- [x] All the criteria of spec §14, 4, 5, 13 and 14 being new here.
- [x] An existing file is never changed or emptied by a creation, including when it appears between the plan and the creation, and when only the case differs on macOS.
- [x] A path through a symlink leading outside the root is refused **before** any folder is created.
- [x] `todo` → `todo.md`, `todo.txt` unchanged, `img.png` → `img.png.md`, `a/b/` → two folders and nothing opened, `notes/new:12` → `notes/new.md`.
- [x] `Mod+Alt+K N` starts in the current file's folder; on `/` when the file is untitled or outside the root.
- [x] `Ctrl+G`: file inside the root, outside it (with and without a repository, and in a repository that is the home folder), hidden by the rules, untitled with and without an inherited folder. Pressed while rows are pending, it is queued like the other keys.
- [x] A suggestion shows only with the caret at the end; `→` accepts it, `Alt+→` one segment; with none shown, `→` browses.
- [x] Two windows on one root don't lose each other's past queries; nothing typed in the finder is in the logs.
- [x] `npm run ci:local -- --visual` and `npm run e2e` green.

## Tests

- Rust: query to path (each rule of §6), each refusal, symlinks, the race with an existing file, past queries (limits, merge on save, clearing).
- vitest: suggestions, partial acceptance, recording rules (full path from Path mode, the query from Fuzzy), the create row's selection.
- E2E: as in the scope.

## Owner check

The release `.app` is rebuilt with this step. Claude checked the rest (E2E, light theme screenshots); left for you:

- Create notes as you would in real use: a name alone, a path with new folders, a folder, a name that exists already.
- `Mod+Alt+K N` from a file deep in a folder.
- `Ctrl+G` from a file in the root, then from one outside it: is the new root the one you expect?
- Do the grey suggestions help, or get in the way of `→`?
- Read the finder section of `docs/guide.md`.

## Notes and pitfalls

- The prototype checks that the parent is inside the root again after `create_dir_all`. Keep that second check, but the refusal must come from the first one, or folders are left outside.
- The text types decide whether `.md` is added (§2), so `finder.extraExtensions` changes what a name becomes: plan it in Rust only.
- `state.json` merges changes from several windows on save (`Changes` in `state.rs`): the past queries need the same treatment.
- `Ctrl+G` outside the root: reuse `root_for` (`src-tauri/src/windows.rs`) and `holds_home`, and change the root as `set_window_root` does (watcher, registry, window bar). The root is canonical: compare paths in Rust, so a file opened through a symlink counts as inside.
- The created file exists on disk and empty, unlike `pome new.md`: it must not open as "new, unsaved".

## Finish

- Spec edits left in §13: E §4.2 (`Mod+Alt+K N`, `file.goToCurrentFolder`), §4.3 (`Ctrl+G`), §11 (state), and anything the owner's use changed in `FINDER_SPEC.md`.
- Numbers → `MEASUREMENTS.md`. Complete the **Owner check**; rebuild the release `.app`.
- Update `dev/PROGRESS.md`: status, log, follow-ups, next step: **review gate Phase 9**.
- Commit: `feat(app): create files from the finder (step F3)`.
