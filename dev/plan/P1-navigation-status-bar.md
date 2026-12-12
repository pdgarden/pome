# P1 — Tabs & windows navigation, status bar

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/P1-navigation-status-bar.md`"*.

## Goal

Moving between tabs and windows with the left hand, and two small status bar / settings requests from the owner's use of `v0.2.0` (`dev/notes/FEEDBACK.md` → "Rich gate use (2026-12-11)"): `Mod+1` / `Mod+2` previous / next tab, a **window bar** bottom left with `Mod+3` / `Mod+4` previous / next window, the selection's characters and lines in the status bar, and the auto save delay as a setting. First step of Phase 8.5 (polish → `0.3.0`).

## Read first

- `dev/spec/EDITOR_SPEC.md` §4.1 (tab shortcuts, root folder, Switch Window…), §4.2 (auto save), §6 (view keys table), §10 (status bar), §11 (settings), §12 (digits on the physical key)
- `dev/spec/RICH_SPEC.md` §3 (`Mod+1` mentions)
- Earlier decisions: **22** (tabs, `stepTab`), **23** (windows, single instance, `Windows` order, Switch Window, status bar `⧉ n windows`), **gate G1** (view keys `Mod+1` / `Mod+2`, compact switcher, native popup menu), **36** (auto save waits on a completion popup): `grep "· 23 ·\|· gate G1 ·\|· 36 ·" dev/notes/decisions/*.md`
- Code: `app/src/keymap.ts`, `app/src/statusbar.ts` (+ its CSS), `app/src/main.ts` (`stepTab`, `window.switch`, `list_windows`, status state), `src-tauri/src/windows.rs`, `src-tauri/src/window.rs`, `app/src/autosave.ts`, `src-tauri/src/settings.rs`, native menus (`menu-keys.ts`, the Rust menu builder), `e2e/macos/views.mjs`, `e2e/macos/rich-views.mjs`, `e2e/memory-macos.mjs`, `docs/guide.md`

## Scope

- In:
  - **Tab keys**: `Mod+1` = `tab.previous`, `Mod+2` = `tab.next` (left → right order of the tab bar, wrapping as today's `stepTab`; with one tab, nothing). The view keys `Mod+1` Rich / `Mod+2` Preview lose their default (still palette / View menu / switcher commands, bindable in `keybindings.json`). `Mod+;` cycle views stays the view key. `Ctrl+1…9` go to tab unchanged.
  - **Window bar** (owner's choice: root folder names), bottom left of the status bar, replacing both today's root item and `⧉ n windows`:
    - one item per window of the process, named by its **root folder** name, disambiguated like tab labels (shortest distinct parent path) when two roots share a name; a window without a root shows its active tab's file name (or `Untitled`);
    - **stable left → right order**: the order the windows were opened (not most recently focused); a closed window leaves the list, a new one goes at the end;
    - the current window marked (accent underline or bold, as the active tab), others muted; a click on another one focuses it; a click on the current one keeps today's root action (reveal the root); tooltip = full root path (+ the window's title);
    - with one window: just its root, as today; **too many to fit** (decided 2026-12-11): items shrink with an ellipsis down to a minimum width (~8 characters), then the bar shows a window of items around the current one, always visible, with `‹ n` / `n ›` counts of the hidden ones on each side; a click on a count opens Switch Window…; the bar never takes more than about a third of the status bar (the right-side items keep their room);
    - every window's bar updates when a window opens, closes, changes root or its active file changes (for the no-root fallback): one Rust event to all windows.
  - **Window keys**: `Mod+3` = `window.previous`, `Mod+4` = `window.next` (new commands, the bar's order, wrapping; with one window, nothing). Window menu items "Previous Window" / "Next Window" with these keys. Switch Window… (`Ctrl+W`, MRU quick pick) and macOS's ``Cmd+` `` unchanged.
  - **Selection info**: with a non-empty selection, the status bar shows `n chars, m lines` (sums over all selections; characters as code points, line breaks counted; lines touched by a selection, a range ending at column 0 not counting its last line), **bottom left**, after the window bar; nothing without a selection. In Preview view (editor hidden), not shown. Kept cheap: computed on selection change only (no full-document pass).
  - **Auto save delay**: setting `files.autoSaveDelay` (milliseconds, default `1000`, VS Code's name; schema range 200–60000, out of range → warning + default), used by `afterDelay`; live. The popup wait of 36 stays.
  - **Docs / spec**: E §4.1 (tab shortcuts table, window bar and window keys replacing the `⧉ n windows` sentence), §4.2 (auto save delay), §6 (view keys table: Rich / Preview without default key), §10 (status bar items), §11 (`files.autoSaveDelay`), Rich §3 (`Mod+1`); `docs/guide.md` (views table, tabs and windows, settings), `npm run docs:shortcuts`.
- Out (later steps / backlog, don't build): the theme list / toggles (P2), the emoji popup (P2), dragging a tab onto another window's bar (backlog), reordering windows in the bar, word count of the selection (E §10 lists it; not asked, leave as is).

## Acceptance criteria

- [ ] `Cmd+1` / `Cmd+2` move to the previous / next tab (AZERTY too: physical digits); no view changes on them; the View menu and the switcher menu show no `⌘1` / `⌘2` for Rich / Preview; a `keybindings.json` entry `{"key": "cmd+1", "command": "view.rich"}` still works.
- [ ] With three windows on three roots, each window's bar lists the same three names in the same order, its own marked; `Cmd+3` / `Cmd+4` walk them in that order and wrap; closing the middle one updates the other bars at once.
- [ ] Two roots named `docs` show as `a/docs`, `b/docs`.
- [ ] Selecting text shows `n chars, m lines` bottom left (multi-cursor: sums), cleared when the selection empties.
- [ ] `"files.autoSaveDelay": 3000` with `files.autoSave: afterDelay` saves ~3 s after the last keystroke; `50` warns and uses 1000.
- [ ] `npm run ci:local` green (shortcuts sheet regenerated), the E2E scenarios touching `Cmd+1` / `Cmd+2` updated and passing (`npm run e2e`).

## Tests

- vitest: window label disambiguation (pure function, shared with tab labels if possible); window order next / previous with wrap; selection info (multi-range, CRLF, astral characters, range ending at line start, empty); status bar rendering of the window bar (happy-dom); keymap defaults (`Mod+1` / `Mod+2` / `Mod+3` / `Mod+4` bound to the new commands, no view binding).
- Rust: window list in opening order across focus changes; the change event fires on open / close / root change; `files.autoSaveDelay` schema, range, default.
- E2E: `views` / `rich-views` switch views through the palette or bound keys (not `Cmd+1` / `Cmd+2`); add the tab keys to an existing tabs scenario, and a two-window `Cmd+3` / `Cmd+4` check if one opens several windows already (else note it in Owner check). `e2e:memory`'s own digit bindings keep working.

## Owner check

- Open three tabs: `Cmd+1` / `Cmd+2` walk them left / right and wrap; views still reachable from the switcher (and `Mod+;`).
- `pome -n` in three folders (two with the same folder name): the bar in each window, the marked current one, `Cmd+3` / `Cmd+4`, a click on another window, a click on the current one (reveal root); close one window.
- The bar's look with a long root name and with 6+ windows (the `‹ n` / `n ›` counts, a click on one).
- Select a word, a few lines, then with several cursors: the counts bottom left.
- `"files.autoSave": "afterDelay"` + `"files.autoSaveDelay": 5000`.

### Not checked by Claude (P1, 2026-12-11)

- **Window keys / bar with several real windows**: no E2E scenario opens several windows; the bar's logic, order and labels are unit-tested (vitest, Rust), the keys were not pressed across real windows. Please run the `pome -n` check above.
- **Overflow look** (6+ windows, long root names, `‹ n` / `n ›`): computed from an estimated 8-character width, never seen on screen.
- Menus: **Window → Previous / Next Window** show `⌘3` / `⌘4`, **Go → Next / Previous Tab** `⌘2` / `⌘1`, View items no digit (from the accelerator test, not looked at).

## Notes and pitfalls

- `Windows::order()` is MRU (Switch Window needs it): add an opening sequence number (or a second list) rather than changing it.
- The status bar update is keyed on `JSON.stringify` of its state: the window list is part of it; keep the event payload small (labels, names, roots).
- Digits are physical keys (§12): `Mod+3` is `⌘⇧"` on AZERTY, fine; check macOS reserves nothing for `⌘3` / `⌘4` in pome's menus (`⌘⇧3` / `⌘⇧4` screenshots are `Shift` variants, not matched).
- Native menu accelerators come from the effective keymap: the View items lose `⌘1` / `⌘2` by themselves if they read it; check the tab items show them.
- Old users' `keybindings.json` that relied on `Mod+1` = Rich: nothing to migrate (they get the tab keys); mention in the changelog.
- Characters as code points: `[...text].length` per range is fine on selections; don't stringify a whole-document selection more than once per update (`Cmd+A` on a 2 MB file).

## Finish

- Behavior changed vs the spec → edit the spec sections above + one line each in `dev/notes/DECISIONS.md`. Technical choices → `DECISIONS.md` only.
- Complete the **Owner check** section with what wasn't checked; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log 1–2 lines, open follow-ups, next step P2.
- `npm run ci:local`, then commit on `feat/phase-8.5`: `feat(app): tab and window keys, window bar, selection info, auto save delay (step P1)`. Don't push.
