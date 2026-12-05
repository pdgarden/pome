# 07 — Files done right

> Brief for one Claude Code session (may need two). Run with: *"Implement `plan/07-files.md`"*.

## Goal

pome never loses or corrupts user text: robust atomic save, honest encodings and line endings, external changes handled, dirty documents protected on close, and unsaved changes surviving a crash. Prerequisite for using it daily (M1).

## Read first

- `EDITOR_SPEC.md` §13 targets row "Open a 10 MB file", §4.2 (save details, encoding, line endings, on-save options, closing dirty, hot exit: **only the crash backup part**, auto save), §4.4 (external changes), §5.2 (undo history must survive reload and save), §13.2, §13.4 "Rust app side"

## Scope

- In (Rust, `src-tauri/src/files/` or a separate `pome-files` crate if cleaner):
  - **Atomic save**: temp in the same folder → fsync → rename; write through symlinks to the target; keep permissions and, where possible, owner; on macOS keep extended attributes; **hard links** (nlink > 1) → write in place; folder not writable but file is → in-place write. Windows specifics (`ReplaceFileW`, locked-file retry) behind `cfg(windows)` stubs with a TODO for step 26.
  - **Encodings** (`encoding_rs`): UTF-8 with / without BOM (BOM preserved), UTF-16 LE / BE with BOM. Invalid UTF-8 → open read-only with a warning; command "Reopen with encoding…" (list of common encodings) → editable, saved back in that encoding. No auto-detection.
  - **Line endings**: detect LF / CRLF; mixed → majority on save; status bar item to change.
  - **On save**: ensure final newline (default on), trim trailing whitespace (default off; when on, keep runs of 2+ spaces after text).
  - **Watching** (`notify`, watch the parent folder): pome's own saves ignored (hash / mtime recorded at save). Clean buffer → silent reload keeping cursor, selections, folds, scroll via a diff-based remap (CodeMirror change set from a text diff, so **undo history survives**). Dirty → non-blocking banner: `Reload` / `Keep mine` / `Open disk version` (read-only buffer; until tabs exist (22), open it in a new window or a read-only overlay: record the choice). Deleted / moved → banner "File deleted on disk", buffer dirty, save recreates.
  - **Closing a dirty window / quitting**: dialog Save / Don't save / Cancel.
  - **Crash backup**: frontend sends the dirty text ≤ 2 s after the last change; Rust writes it to the app data folder (`backups/`, keyed by path or untitled id) atomically; removed on save or clean close. At launch, a backup newer than / different from the file is restored as a dirty buffer with a banner "Restored unsaved changes". (Restoring on normal quit = hot exit → backlog.)
  - **Large file** (§13, decided in step 05): above 5 MB the preview is not rendered; the preview pane shows "Preview paused (large file) — Render anyway" (button renders once, then live as usual). The editor stays responsive on `bench/docs/large-200k.md` (step 05: the full preview apply froze the UI 8–15 s).
  - Auto save setting values (`off`, `on focus change`, `after delay`): implement the logic, wired to settings in 08.
- Out: tabs, multiple documents per window (22), session restore (backlog), Windows / Linux specifics beyond stubs (26).

## Acceptance criteria

- [ ] Rust unit tests (temp dirs): atomic save, symlink target updated and link kept, hard link kept shared, permissions kept, xattr kept (macOS), read-only folder fallback, BOM round-trip, UTF-16 round-trip, invalid UTF-8 → read-only flag, CRLF preserved, mixed → majority, final newline, trim rule with 2 spaces.
- [ ] Watcher tests: own save not reported; external write on clean buffer → reload event; atomic rename-over by another tool detected.
- [ ] Manual: `bench/docs/large-200k.md` (`node bench/gen-docs.mjs`) opens editable < 1 s with the "Preview paused" banner, typing stays smooth; "Render anyway" renders it.
- [ ] Manual: external edit (e.g. `echo >> file`) while clean → reloads in place, undo still works; while dirty → banner; `kill -9` the app while dirty → relaunch restores the text.

## Notes and pitfalls

- macOS: editors like vim or VS Code save via rename; watch the folder, filter on the file name, and debounce bursts.
- Make the file layer independent of Tauri (plain Rust API + thin commands) so it's unit-testable and reusable.
- Never write a backup or temp file containing user text outside the app data folder or the document's own folder.

## Finish

- Commit: `step 07: robust files`.
