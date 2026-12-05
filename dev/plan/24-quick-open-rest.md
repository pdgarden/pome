# 24 — Quick Open & rest

> Brief for one Claude Code session. Run with: *"Implement `plan/24-quick-open-rest.md`"*.

## Goal

Finish the macOS feature set: **Quick Open** over the window's root (Rust walk, fuzzy, streaming, `:42` / `@`), changing the root, **Open Recent**, user **`keybindings.json`** with `when`, **keep running** after the last window on macOS, and **"Copy diagnostics"**. Closes Phase 5: after its review gate pome is feature-complete on macOS.

## Read first

- `EDITOR_SPEC.md` §4.3 (Quick Open; find in files stays backlog), §4.2 (open recent, last 30; open rules), §3 (`pome dir/` / `pome` show Quick Open), §11 (`keybindings.json`, recent files, "reported once, never block"), §12 (rebindable, conflicts reported in the shortcut reference, layouts), §13.1 (Quick Open loaded on first use; file walks stream, cancelled, cached per root and refreshed by the watcher; keep running; pre-warm is MAY → backlog), §13.6 (diagnostics commands)
- Earlier decisions (`grep "· NN ·" docs/decisions/*.md`): **06** (key matching, `when` subset "enough for `keybindings.json` (24)", last matching binding wins), **08** (settings `DEFS` / JSONC by hand / `set_key`, settings editor with schema completion, recent files in `state.json`, log folder, menu items emit `run-command`), **18** (palette fuzzy score, quick pick, overlays, `F1` reference and conflicts "full report with `keybindings.json` in 24"), **19** (go to heading for `@`), **22** (open rules, tabs, closed tabs list), **23** (window root, choice rules, `Mod+Enter` new window, `quickOpen` hook on `pome dir/`, menus from the registry)
- `docs/MEASUREMENTS.md` (startup, bundles)
- Code: `app/src/quick-pick.ts`, `fuzzy.ts`, `palette.ts`, `goto.ts`, `keybindings.ts` + `keymap.ts`, `shortcuts.ts`, `settings-editor.ts`, `src-tauri/src/settings.rs` / `jsonc.rs`, `state.rs`, `app_commands.rs`, `logs.rs`; the window / root code of 23

## Scope

- In:
  - **Quick Open** `Mod+P` (`file.quickOpen`, lazy chunk): lists markdown files (`.md .markdown .mdown .mkd`; record whether `.txt` is included) under the window's root, fuzzy matched on the relative path (palette scoring extended for paths: bonus on the file name, path separators as word starts), matched characters highlighted. Empty query: recently opened files first (from `state.json` recent), then the rest. Open tabs listed first, marked. `Enter` opens in a tab (§4.2 rules), `Mod+Enter` in a new window. `name:42` / `name:42:7` opens at that line. A query starting with `@` = go to heading of the current file (reuse 19's heading list). Footer entry **"Open Other Folder…"** (native folder dialog) changes the window's root (status bar updates, list reloads). `pome dir/` / `pome` open with Quick Open shown (23's hook).
  - **Rust walk**: `ignore` crate (`.gitignore`, `.ignore`, global excludes), hidden folders and `node_modules` skipped, symlink loops safe, capped at **50 000** files, results streamed to the window in batches (Tauri channel), a new query never restarts the walk (filtering is in the frontend; the walk is per root). The list is **cached per root** and refreshed by a recursive watcher on the root (debounced; created on first Quick Open, dropped when no window uses the root). Measure: first results on this repo and on a large tree (e.g. a 50 000-file folder generated under `bench/`), filter time per keystroke (< 16 ms for 50 000 paths).
  - **Open Recent** `Mod+R` (`file.openRecent`): quick pick of the last 30 files (missing ones dropped), most recent first, path shown relative to home. Same list in the File → Open Recent menu (23's menus), with "Clear Recently Opened".
  - **`keybindings.json`** (§11) in the settings folder, VS Code format `[{ "key", "command", "when", "args"? }]`, JSONC; a `"-command.id"` entry removes a default binding; `""` command unbinds the key. Opened by `Preferences: Open Keyboard Shortcuts (JSON)` (palette and menu only, no default key), created on first open with a commented header and an example, schema completion of command ids and `when` keys (reuse the settings editor's JSON schema path). Loaded at startup by Rust with the settings, watched, applied live to the dispatcher and to CodeMirror's editing keymap (`editor-keys.ts`), errors reported once (toast with the line) and the bad entries skipped. Key strings in VS Code syntax (`cmd+shift+p`, `ctrl+k ctrl+s` chords) parsed to pome's. The `F1` reference shows user bindings, marks overridden defaults and lists **conflicts** (decision 18 rule). Menus show the effective accelerators.
  - **Keep running** (setting `app.keepRunning`, default `true` on macOS, `false` elsewhere): closing the last window keeps the process (Dock icon stays, menu bar works: `Mod+N`, `Mod+O`, Open Recent; a new window is rooted at the last closed window's root); clicking the Dock icon with no window opens a new one; the next `pome file.md` is a warm start (measure: should meet the < 150 ms target of 23). Quit still asks for dirty documents (23).
  - **Diagnostics** (§13.6): `Developer: Copy Diagnostics` → clipboard text: pome version, OS + version, architecture, webview version, settings that differ from their defaults (keys and values, no paths of documents), keybindings count, log folder path. `Developer: Open Log Folder` exists (08): check it's in the Help menu.
  - **Open follow-ups to look at**: settings / keybindings errors as inline diagnostics in the JSON editor (lint markers from the Rust validation) if cheap, else leave in **Open follow-ups**; startup bimodality (~450 / ~550 ms): 30 minutes of profiling (`debug.perf` startup phases); fix if the cause is clear, else record what was found.
- Out (backlog, don't build): find in files (SHOULD), pre-warmed hidden window (MAY), session restore and hot exit (SHOULD), portable mode (MAY), a keybindings UI editor (only the JSON file is spec'd).

## Acceptance criteria

- [ ] `Mod+P` in this repo lists its markdown files (not `node_modules`, `target`, `vendor` if gitignored, hidden folders); typing `edspec` ranks `EDITOR_SPEC.md` first; highlights shown.
- [ ] 50 000-file tree: first results < 200 ms, filtering stays under one frame, cap respected (recorded).
- [ ] `name:42` opens at line 42; `@` lists headings; `Mod+Enter` opens a new window; "Open Other Folder…" changes the root and the status bar.
- [ ] A file created in the root appears in Quick Open without reopening the window.
- [ ] `pome dir/` shows Quick Open.
- [ ] `Mod+R` lists recent files; the menu shows the same list; clearing works.
- [ ] `keybindings.json`: rebinding `file.save` to another key, removing a default with `-`, a `when` clause, a chord — each works live without restart; a broken entry → one toast, the rest still applies; `F1` shows the override and a deliberate conflict.
- [ ] With keep running on: close the last window, `pome file.md` opens a window warm (time recorded); Dock click opens a window.
- [ ] "Copy diagnostics" output contains no document path or content.
- [ ] Main bundle growth < ~5 KB (Quick Open and keybindings editor lazy); startup < 500 ms median.
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` / lint clean.

## Tests

Rust: walk (gitignore, hidden, `node_modules`, cap, symlink loop) on temp trees; cache invalidation on create / delete / rename; `keybindings.json` parsing (JSONC, removal, unbind, wrong types, unknown command → warning); diagnostics text (no paths of documents). vitest: path fuzzy scoring (file-name bonus, separators, ordering ties, recent first on empty query, open tabs first), `:line:col` and `@` query parsing, VS Code key string → pome key (modifiers, chords, platform `cmd` / `ctrl`), user bindings merged with defaults (override, removal, `when`, last wins), conflict detection with user entries.

## Owner check

- Use Quick Open in a few real folders (a big repo too); `:42`, `@`, `Mod+Enter`, "Open Other Folder…".
- Open Recent from `Mod+R` and the menu.
- Write a `keybindings.json` with a few overrides you'd actually want; check `F1`.
- Close the last window, then `pome file.md` and the Dock icon.
- "Copy diagnostics" and paste it somewhere.

Checked by Claude on the release `.app` (scripted, 2026-12-02): `pome dir/` shows Quick Open; `edspec` → `EDITOR_SPEC.md` first with highlights; `name:42`, `@` headings, `Mod+Enter` new window; a file created in the root appears without reopening; Open Recent menu = the `Mod+R` list; `keybindings.json` live: rebind, `-` removal, chord, `when: previewFocus`, a bad entry and an unknown command → one toast with lines, the rest applied, reference shows user / removed / conflict rows; Copy Diagnostics has no document path; keep running → warm `pome file.md` (bench). Measurements in `docs/MEASUREMENTS.md`.
**Not checked by Claude** (left to the owner) — **passed by the owner 2026-12-02** (all of `OWNER_CHECK_24`): "Open Other Folder…" (native dialog), "Clear Recently Opened" (would wipe your real list), Dock click with no window, `F1` itself (macOS took the key on this Mac: opened Spotlight; the reference was opened from the palette), menus with a real `keybindings.json` (accelerators).

## Notes and pitfalls

- Quick Open must not freeze on a huge or slow tree (network volume): walk on a thread, stream, cancel when the window closes or the root changes.
- The fuzzy filter runs in the frontend on up to 50 000 strings per key: precompute lowercase paths, early-exit on missing characters, sort only the top N (e.g. 200) shown.
- The recursive watcher on a big root costs file descriptors on macOS (FSEvents is fine; `notify` uses FSEvents there): one per root, not per window.
- User keybindings must go through the same matcher as defaults (decision 06, §12 layouts); `args` only for commands that take them (none yet: ignore with a warning).
- "Keep running" with no window: commands from the menu need a target; window-less commands (new window, open, quick open, open recent, settings) create one.

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md` (why, link). Technical choice → `docs/DECISIONS.md` only.
- Numbers → the `docs/MEASUREMENTS.md` table (in place) + raw rows in `docs/archive/measurements-history.md`.
- Complete the **Owner check** section above with what wasn't checked.
- Update `PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step (**Review gate Phase 5**).
- Commit: `step 24: quick open & rest`.
