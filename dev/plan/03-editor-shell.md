# 03 — Editor shell

> Brief for one Claude Code session. Run with: *"Implement `plan/03-editor-shell.md`"*.

## Goal

`pome path/to/file.md:42` (from the dev build) opens a window with the file in a CodeMirror 6 editor, cursor on line 42, and `Mod+S` saves it safely. Editor only, no preview yet.

## Read first

- `EDITOR_SPEC.md` §3 (CLI: only the parts listed below), §4.2 (save: basic atomic save only), §5.4 (font defaults), §12 last bullet (webview defaults disabled), §13.1 "Startup" and "Typing and the editor", §14 (document sources)

## Scope

- In:
  - Rust: parse `argv` as `pome [path[:line[:col]]]` (just one path for now; other options later). Missing file → empty buffer that creates the file on first save. Pass `{ path, text, line, col }` to the frontend with the first page (or a first IPC call; record which).
  - Document model (§14): `{ text, path?, origin: file | untitled | stdin }` on both sides, even if only `file` / `untitled` are used now.
  - Frontend: CodeMirror 6 with `@codemirror/lang-markdown` (GFM), basic setup trimmed to what §5 needs (history, line numbers, active line, bracket matching, multiple selections, search keymap can come later). Monospace `14px`, line height `1.6`, soft wrap on.
  - Save `Mod+S`: Rust command, **basic atomic save** (temp file in the same folder, fsync, rename). Full details (permissions, symlinks, encodings…) are step 07. Untitled → native "Save as" dialog.
  - Window title `file.md — parent-folder`, `●` prefix when dirty; on macOS set the native "edited" state and represented file if Tauri allows it simply (else record for 07).
  - Window shown on the editor's first paint (created hidden in step 01) so there's no white flash.
  - Webview defaults disabled (§12): reload (`F5`, `Mod+R`, `Mod+Shift+R`), print (`Mod+P`), browser find (`Mod+F` — it will be ours), browser zoom, back / forward (keys + mouse buttons 4 / 5), default context menu; devtools only in debug builds.
- Out: views / preview (04), commands & keybinding dispatcher (06), full file handling (07), settings (08), detaching from terminal and CLI install (08).

## Acceptance criteria

- [ ] `npm run tauri dev -- -- README.md:10:3` (or equivalent) opens with cursor at line 10, col 3, scrolled into view.
- [ ] Non-existent path → empty buffer; `Mod+S` creates the file.
- [ ] Save is atomic: Rust unit test that a failing write leaves the original untouched; temp file never left behind.
- [ ] `Mod+R`, `Mod+P`, `Mod+F`, `Mod+wheel`, right-click do nothing harmful.
- [ ] Typing in a 10 000-line file feels instant (just a manual check now; measured in 05).

## Notes and pitfalls

- Disabling webview shortcuts: check what Tauri 2 offers (e.g. the `tauri-plugin-prevent-default` community plugin) versus a capture-phase `keydown` handler; some (reload) must be blocked natively. Record the choice.
- Keep the first bundle small: shell + CodeMirror + markdown mode only (§13.1). Note the bundle size.
- Use `tauri-plugin-dialog` for Save as; `tauri-plugin-fs` is **not** needed: file I/O goes through our own Rust commands.

## Finish

- Manual check list: open file at line, edit, save, reopen, dirty marker, untitled save.
- Commit: `step 03: editor shell`.
