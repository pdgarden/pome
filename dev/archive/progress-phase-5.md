# Archive — PROGRESS.md steps table and log, Phase 5 (as of 2026-12-02)

Verbatim copy, moved out of `PROGRESS.md` at the Phase 5 gate. Not read at session start.

## Steps

| # | Step | Brief | Status | Date | Commit |
|---|---|---|---|---|---|
| — | *Write Phase 5 briefs (22–24)* | | done | 2026-11-30 | `phase 5 briefs` |
| 22 | Tabs | `plan/22-tabs.md` | done | 2026-11-30 | `step 22: tabs` |
| 23 | Windows & CLI | `plan/23-windows-cli.md` | done | 2026-12-01 | `step 23: windows & CLI` |
| 24 | Quick Open & rest | `plan/24-quick-open-rest.md` | done | 2026-12-02 | `step 24: quick open & rest` |
| — | **Review gate Phase 5**: feature-complete on macOS | | todo | | |

## Log

- 2026-12-02 — **Step 24 — Quick Open & rest** (2 sessions): Quick Open (`quick_open.rs` walk per root, cached + watched; `path-fuzzy.ts`, `:line:col`, `@`, `Mod+Enter`, Open Other Folder), Open Recent (`Mod+R` + menu), `keybindings.json` (live, removal / unbind / chords / `when`, `F1` user / removed / conflict rows), keep running + window-less menu commands, Copy Diagnostics. Startup: preview starts after the editor's first paint (bimodality gone). Warm new window ~300 ms (> 150 target), inline JSON diagnostics → follow-ups. Owner check passed (2026-12-02).
- 2026-12-02 — **Step 23 follow-up** (owner feedback, check 23 in progress): "Switch Window…" (`Ctrl+W` macOS, Window menu, palette) + status bar `⧉ n windows` item; no Dock badge; macOS "Move focus to next window" shortcut now works (`window_cycle.rs`, the webview swallowed it).
- 2026-12-01 — **Step 23 — windows & CLI** (2 sessions): single instance over a Unix socket (`instance.rs`: forward, `--wait` exit codes, stale socket), windows `w-N` with roots and choice rules (`windows.rs`, `requests.rs`), CLI `-n -r -w -nw - dir/`, one quit dialog incl. Dock Quit (`quit.rs`), native menus with keymap accelerators (`menu.rs`), geometry + maximized, drag a tab out; `bench … forward`. Fixed in the app: Window menu list, maximized lost on Quit. Undo history doesn't move with a dragged-out tab. Owner check passed (2026-12-02).

- 2026-12-01 — **Step 22 follow-ups** (owner feedback): a followed `.md` link opens in the source tab's view (beats the remembered one); a new untitled tab saves by default in the active tab's folder.
- 2026-11-30 — **Step 22 — tabs** (2 sessions): one `EditorView` + an `EditorState` per tab (`tab.ts`, `tab-list.ts`), documents by id in Rust (`open.rs`: watchers, resource roots, render streams per doc), preview per tab (3 MRU kept), lazy tab bar (`tabBar`, disambiguated labels, overflow list, drag, middle-click, native context menu), all §4.1 shortcuts incl. `Ctrl+Tab` list, reopen closed, `.md#anchor` → tab, back / forward across tabs, disk version and `settings.json` as tabs, all untitled backups restored. Fixed in the app: an accessibility press on a tab hit its close button. Owner check passed.
- 2026-11-30 — **Phase 5 briefs** 22–24 written (tabs; windows, single instance & CLI; Quick Open, keybindings, keep running). Follow-ups assigned to 22–24.
