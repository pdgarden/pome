# 23 — Windows & CLI

> Brief for one Claude Code session (may need two). Run with: *"Implement `plan/23-windows-cli.md`"*.

## Goal

One pome process serves every window: several windows each with a **root folder**, a **single instance** that receives `pome …` from any terminal and opens the file in the right window in < 150 ms, the rest of the command line (`-n`, `-r`, `pome dir/`, `pome`, `pome -`, `--wait` with its exit codes), remembered geometry (maximized too), dragging a tab out to a new window, and the full native menu bar. Ends "one process per `pome` command" (decision 08).

## Read first

- `EDITOR_SPEC.md` §3 (all), §4.1 (root folder, window title, geometry, drag a tab out), §4.2 (`Mod+Shift+N`, close window / quit dialog), §10 (menus), §11 (state: geometry; session restore stays backlog), §13 (target "`pome file.md` with the app already running < 150 ms"), §13.1 "Startup" (settings / state read in parallel), §4.3 first lines (root used by Quick Open, built in 24)
- Earlier decisions (`grep "· NN ·" docs/decisions/*.md`): **03** (title / proxy icon via `objc2-app-kit`), **05** (window focused after `show()`), **07** (close dialog, menu Quit closes windows one by one, Dock Quit doesn't ask), **08** (CLI parsed by hand, detach via `open -n -a`, install launcher, state geometry rules + merge on write, app menu items emit `run-command`), **15** (`.md` links, `cli::detach`), **22** (tab model, `open_documents`, watchers / resource roots per document, close-window dialog)
- `docs/MEASUREMENTS.md` (startup and "`pome file.md` with the app running" rows)
- Code: `src-tauri/src/cli.rs`, `lib.rs` (`run`, `Initial`, `MAIN_LABEL`, `restore_geometry` / `record_geometry`, `install_menu`), `state.rs` (geometry), `links.rs`, `install.rs`; frontend `main.ts` (start-up, window commands), the tab modules of 22, `statusbar.ts`

## Scope

- In:
  - **Multi-window**: `window.new` `Mod+Shift+N` (empty untitled tab, rooted at the active window's root), windows labelled `w-N` built from Rust with the same initial request path as the first; each window's frontend is the same page. Window list in Rust (label, root, focus order) for the choice rules. New windows cascade from the last focused one; on macOS the app activates and the window gets focus (decision 05).
  - **Root folder** per window (§4.1): the git repository root containing the first file opened in it (walk up for `.git`), else that file's folder, else the cwd of the command (or the folder given by `pome dir/`). Shown in the status bar (folder name, full path in the tooltip; click → reveal in Finder until Quick Open's "Open other folder…" in 24). Untitled documents' image root and "Copy relative path" use it.
  - **Single instance + forwarding**: the CLI process (release, detached or not) tries to reach the running app over a local socket in the app data folder (Unix domain socket on macOS / Linux; Windows named pipe can wait for 26 but keep the transport behind one module); if there is one, it sends `{cwd, args, stdin?}` and exits (or waits, `--wait`); if not, it becomes the app. Pick the mechanism (own socket vs `tauri-plugin-single-instance`, which has no reply channel for `--wait`) and record. Relative paths resolved against the caller's cwd. Stale socket (crashed app) → removed, start normally. Target: `pome file.md` with the app running → editable tab < 150 ms (measure with `bench/measure-macos.mjs`, add a `forward` mode).
  - **Window choice** (§3): the last focused window whose root contains the file; else a new window. `-n` / `--new-window` → new window; `-r` / `--reuse-window` → last focused window whatever its root. A file already open in a tab focuses that tab and its window (cursor moved if `:line`). Several files of one command go to one window (the one chosen for the first). `.md` links from the preview / editor follow the same rules (22 opened them in the current window).
  - **`pome dir/`** and **`pome`** (no path): an empty window rooted at `dir/` (or the cwd), one empty untitled tab; Quick Open shown on open comes with 24 (leave a hook: the request carries `quickOpen: true`).
  - **`pome -`**: stdin read by the CLI process (to EOF, size cap e.g. 50 MB with an error past it), opened as a dirty untitled tab with that text (it isn't saved anywhere, as in VS Code). Encoding: UTF-8, invalid → lossy with a warning toast.
  - **`--wait`** (`-w`): the CLI process stays attached (no detach, no terminal output) until every tab opened by this command is closed; exit `0` when all closed (saved or not), `1` when a file can't be opened, `2` when the app quits with tabs still open (§3). `pome - --wait` waits on the stdin tab. Works whether the app was running or started by this command. `EDITOR="pome --wait" git commit` works.
  - **Geometry**: size / position / maximized state of the last closed window remembered (`state.json`), new windows restore it (cascade when another window is at the same place); maximized restored as maximized (open follow-up); a title bar off-screen is ignored (decision 08).
  - **Drag a tab out** of the window (released outside its bounds) → that document moves to a new window at the drop point, with its full state (text, undo history doesn't need to survive: record; cursor, folds, view, dirty buffer **must** survive). Dragging onto another window's tab bar stays backlog.
  - **Quit**: menu Quit / `Cmd+Q` and the **Dock's Quit** ask once, listing the dirty documents of all windows (open follow-up "Dock Quit doesn't ask"): intercept `RunEvent::ExitRequested` / `applicationShouldTerminate`. `--wait` callers get exit 2.
  - **Native menus** (§10, macOS): App, File, Edit, Selection, View, Go, Window, Help, built in Rust from the command registry's ids and titles (frontend sends the menu model with the effective key labels, or Rust reads a static list: pick and record). Items run the command in the focused window (decision 08: keys stay with the dispatcher, menu shows them as accelerators without registering them twice). Items disabled when their `when` is false in the focused window if cheap, else always enabled and the command no-ops (record). Window menu lists the windows.
  - **CLI parsing**: `-n`, `-r`, `-w` accepted (no more "not supported yet"); `--help` updated; combined short flags (`-nw`) as in `code`.
  - **Dev command** (open follow-up): `npm run tauri dev -- -- file.md` passes cargo's `--no-default-features` to pome → fix the command or `CLAUDE.md`.
- Out (later steps / backlog, don't build): Quick Open, open recent, "Open other folder…", keep running after the last window (24); pre-warmed window (backlog, MAY); hot exit / session restore (backlog); Windows named pipe and Linux specifics (26); drag a tab onto another window (backlog).

## Acceptance criteria

- [x] With pome running: `pome other.md` from a terminal opens it in < 150 ms (median of 10, recorded), in the window whose root contains it, else a new window; one `pome` process in Activity Monitor.
- [x] `-n` / `-r` override; a file already open focuses its tab and moves to `:line`.
- [x] `pome dir/` and `pome` open an empty window rooted there; the status bar shows the root.
- [x] `echo '# hi' | pome -` opens an untitled tab with that text.
- [x] `EDITOR="pome --wait" git commit` opens the message, closing the tab finishes the commit; exit codes 0 / 1 / 2 checked (scripted).
- [x] Two windows: closing one, quitting with dirty tabs in both → one dialog; Dock Quit asks too.
- [x] A maximized window comes back maximized; a new window doesn't open exactly over the existing one.
- [x] Dragging a dirty tab out makes a new window with the same text, cursor, folds, view.
- [x] Every menu item runs its command in the focused window; shortcuts shown match the keymap.
- [x] A crashed app (killed) leaves no stale socket problem: the next `pome` starts normally.
- [x] Cold start not regressed (A/B vs step 22 under load: same; < 500 ms idle re-measured at the Phase 5 gate).
- [x] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` / lint clean.

## Tests

Rust: CLI parsing (`-n`, `-r`, `-w`, combined, `-`, dir, several paths, `path:line:col`), forwarding message round trip (serialize / resolve relative paths against the sent cwd), window choice rules (roots nested, none, `-n`, `-r`, already-open file), root detection (git root, plain folder, untitled), `--wait` bookkeeping (tabs per request, exit codes on close / error / quit), stale socket handling, geometry cascade / off-screen. Scripted (`bench/` or a small node script): `--wait` exit codes against the release build.

## Owner check

- Use pome from several terminals and folders for a while; check which window each file lands in; `-n` / `-r`.
- `git commit` with `EDITOR="pome --wait"`; `echo … | pome -`; `pome .` in a repo.
- Maximize, quit, reopen; two windows; Dock Quit with unsaved work.
- Drag a tab out of the window.
- Walk the menus.

Checked by Claude in the release `.app` (2026-12-01, scripted, own instance `POME_INSTANCE=t1` and the default one): forwarding (one process; a file under a window's root joins it, else a new window; `-r`; an open file focuses its window and moves to `:line`); `pome dir/` (root in the status bar); `echo … | pome -`; `GIT_EDITOR="pome --wait" git commit` (exit 0), unreadable file (exit 1), quit while waiting (exit 2); one quit dialog for dirty tabs of several windows (menu Quit and a Dock-style quit event; Cancel keeps the app); killed app → next `pome` starts (stale socket); maximized restored; drag a dirty tab out (text, dirty, cursor); menus: each item / key fires once (`Cmd+N`, `Cmd+Z`, Edit → Undo, File → New / Close Tab, View → Preview), Window menu lists the windows (fixed: accelerators now set in place); `forward` < 150 ms; dev command (`-- -- --`).

Left to the owner — **passed by the owner 2026-12-02** (all of `owner-check-23` incl. Switch Window, `Ctrl+W`, next-window shortcut; window choice OK, AZERTY labels kept, maximized new windows OK):
- Daily use from several terminals: does the window choice feel right? (`-n` / `-r` when it doesn't.)
- The **real** Dock icon → Quit with unsaved work (Claude sent the same quit event by PID, not a Dock click).
- Drag a tab out with **folds** and Preview / Split view (Claude checked text, dirty state and cursor).
- Walk all the menus once; shortcuts shown are your AZERTY keys (e.g. `Cmd+&` for Editor): say if you'd rather see the US labels.
- A maximized last window makes new windows open maximized over it (as VS Code): OK?

## Notes and pitfalls

- macOS: `open -n -a pome.app --args …` (decision 08) starts a **new** instance each time; with single instance the CLI must forward **before** any `open`, and only call `open` (without `-n`) when no instance answers, so LaunchServices still activates the app. Measure that the forward path skips webview creation entirely.
- The forwarding process must not create a Tauri app (no window, no Dock icon flash): check for the socket at the top of `main`.
- Socket path length limits (~104 bytes on macOS): the app data path may be long; use a short name or `$TMPDIR` with the user id, and permissions `0600`.
- `--wait` and detaching: the waiting process keeps the terminal; everything else still detaches.
- The settings / state services are already process-wide; `state.json` merge-on-write (decision 08) can stay (harmless with one process) or be simplified: record.
- Menus in Tauri 2: `Menu::with_items`, `on_menu_event`; predefined Edit items (copy / paste / undo) must not double-fire with CodeMirror's keys: make them run pome commands.

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md` (why, link). Technical choice → `docs/DECISIONS.md` only.
- Numbers → the `docs/MEASUREMENTS.md` table (in place) + raw rows in `docs/archive/measurements-history.md`.
- Complete the **Owner check** section above with what wasn't checked.
- Update `PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step.
- Commit: `step 23: windows & CLI`.
