# 08 — Settings, state, CLI install → M1

> Brief for one Claude Code session. Run with: *"Implement `plan/08-settings-state-cli.md`"*.

## Goal

Reach **M1**: the owner types `pome README.md` in any terminal, the app opens (detached) on that file in the right view and position, with their settings applied live, and logs available when something goes wrong.

## Read first

- `EDITOR_SPEC.md` §3 (CLI: detaching, `--view`, `--readonly`, macOS PATH install), §5.7 read-only, §11 (settings, state; session restore is backlog), §13.6 (logs), §13.1 "Startup" (settings read in parallel with webview startup)

## Scope

- In:
  - **Settings**: `settings.json` (JSON with comments) in the OS config folder (`~/Library/Application Support/pome/` etc.). Typed defaults in one module (the app MUST be good with no file). JSON schema generated from that module. Settings so far: `defaultView`, `theme`, `debug.perf`, `files.*` from 07 (final newline, trim, auto save), editor font family / size / line height, soft wrap. Changes apply live (file watched). Command `settings.open` (`Mod+,`) opens it in the editor with JSON highlighting; schema completion / validation if cheap (e.g. a CodeMirror JSON-schema package), else record for later.
  - **State** (app data folder, not user-edited): window geometry, split ratio, recent files (30), **per-file** LRU of 500 entries: view, cursor / selections, scroll, folds, preview scroll. Restored on open (`:line` in the CLI wins for the cursor).
  - Settings and state read on the Rust side in parallel with webview startup and passed with the first page.
  - Read / write failures → one toast, never block.
  - **CLI**: `pome [--view editor|preview|split] [--readonly] [path[:line[:col]]]`, `--version`, `--help`. Returns immediately (detached from the terminal), no terminal output in normal use. Until single-instance (step 23), each invocation may start a new process: acceptable for M1, record it.
  - `--readonly` (and non-writable files): editing disabled, lock in the status bar, banner "Edit anyway" when the file is writable.
  - **macOS "Install `pome` command in PATH"** command (like VS Code's `code`): installs a small launcher in `/usr/local/bin` (or `~/.local/bin` if not writable, with a note), with the admin prompt if needed; and the matching uninstall command.
  - **Logs** (§13.6): rotating 5 × 1 MB in `logs/`; errors, warnings, startup phases, perf timings when `debug.perf`; never document content. Rust panics → backtrace in the log + toast with "Open log folder". The toast component (R §5 style) created here, reused by the preview later.
- Out: session restore / hot exit (backlog), `keybindings.json` (24), `--wait` / `-n` / `-r` / `pome -` / `pome dir/` (23), portable mode (backlog).

## Acceptance criteria

- [ ] With no settings file the app looks and works right; a broken settings file → toast, defaults used.
- [ ] Editing `settings.json` in pome changes font size / theme / default view live.
- [ ] Reopening a file restores view, cursor, scroll, folds; `pome f.md:5` overrides the cursor.
- [ ] From a fresh terminal: `pome README.md` opens it and the prompt returns immediately.
- [ ] Unit tests: settings parsing (comments, unknown keys, wrong types → default + warning), LRU eviction, CLI argument parsing (`path:line:col`, Windows drive letters like `C:\x.md:3`).

## M1 check (owner)

Use pome for real for a few days on macOS. Note annoyances in `docs/FEEDBACK.md`; they feed the briefs of Phase 2 onward, which are written at that point.

## Finish

- Commit: `step 08: settings, state, CLI (M1)`.
