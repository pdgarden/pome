# 22 — Tabs

> Brief for one Claude Code session (may need two). Run with: *"Implement `plan/22-tabs.md`"*.

## Goal

A window holds several documents as **tabs**: one CodeMirror view per window with an `EditorState` per tab swapped in, each tab with its own file session, view, positions, banners and preview; a tab bar (`tabBar` setting), the tab shortcuts, reopen closed tab, and background tabs that give back their preview. Everything that opened "a new pome process" or "a second window" until now (`.md` links, `settings.json`, "Open disk version", several paths on the command line) opens a tab instead. Opens Phase 5; windows / single instance build on it in 23.

## Read first

- `EDITOR_SPEC.md` §4.1 (all but the root folder and window geometry: 23), §4.2 (open rules, new / open / close shortcuts, close dialog), §4.4 "Open disk version", §6 (the view is per tab), §7 links to `.md` files (with `#anchor`), §11 ("recently closed tabs", per-file state), §13 (memory: + < 10 MB per background tab), §13.1 ("One CodeMirror view per window", "Background tabs release their preview", caches owned by the window)
- Earlier decisions (`grep "· NN ·" docs/decisions/*.md`): **06** (panes positioned, never moved in the DOM: moving an iframe reloads it; iframe created hidden until theme + first render), **07** (file layer, watcher keyed by window label, own saves by hash, reload diff, crash backup keys, close dialog, "Open disk version" overlay to become a tab), **08** (per-file state, `settings.json` in a second window "until tabs", CLI one file per command, `state.json` merge on write), **15** (`.md` links → new process without the anchor; caches in the shell; `ResourceRoots` per webview label), **16–17** (scroll sync / view switching state), **18** (overlays, quick pick, palette), **19** (cursor history `nav-history.ts`), **21** (compartments, indentation precedence "status bar choice (window)", Zen / zoom are window states)
- `docs/MEASUREMENTS.md` (memory row, startup row)
- Code: `app/src/main.ts` (today one document = window globals: `session`, `fileState`, `editorconfig`, indentation, preview, sync…), `app/src/file-session.ts`, `app/src/file-state.ts`, `app/src/editor.ts` (compartments), `app/src/views.ts` / `layout.ts` / `view-switch.ts`, `app/src/preview.ts`, `app/src/scroll-sync.ts`, `app/src/banners.ts`, `app/src/statusbar.ts`, `app/src/nav-history.ts`, `app/preview/links.ts`; Rust `src-tauri/src/lib.rs` (`Initial`, `open_request`, `initial_document`), `file_commands.rs` (watchers per label), `resources.rs` + `window.rs` (`ResourceRoots`, title), `links.rs` (`open_markdown`), `app_commands.rs` (`open_settings`), `cli.rs`

## Scope

- In:
  - **Tab model** (do this first; if the session ends, stop here with the app working on one tab): a `Tab` (or `DocumentTab`) object owning what is per document today in `main.ts`: `FileSession`, its `EditorState` (cursors, undo, folds), scroll snapshot, file state, `.editorconfig` / detected / chosen indentation, view (§6), preview + scroll sync state, banners, large-file pause, backup key, read-only / "Edit anyway". The window owns: the one `EditorView`, the panes / layout ratio, theme, zoom, Zen, settings, the find panel and its history, palette, status bar, preview caches. Switching = save the outgoing tab's state (`view.state`, `scrollSnapshot()`), `view.setState(incoming)`, restore its scroll, reapply its view and status. Settings that reconfigure compartments apply to the active state at once and to the others on activation (e.g. a settings generation number per tab). Measure the switch time (perf line `tab · switch · N ms`).
  - **Rust per document**: documents are opened by a command (e.g. `open_documents(paths)` → `Opened[]`, same `open_request` logic: backup restore, `.editorconfig`, read-only), not only by `initial_document`. Watchers keyed by window **and** document (watch on open, unwatch on close); own-save hashes per document. `pome-file://` resource roots per document, so an iframe can't load images from another tab's folder (e.g. a tab id in the URL path, roots keyed by `(webview, tab)`): pick and record. Title, "edited" dot and proxy icon follow the active tab (as in VS Code).
  - **Preview per tab**: each tab that has a rendered preview owns an iframe inside the preview pane (hidden when inactive, never moved: decision 06). Only the **3 most recently used** tabs keep theirs; older ones are destroyed and re-rendered from the text on activation (target < 100 ms for `mixed-2000`, caches warm, measure). Their scroll / pending line kept as the fractional source line (decision 08).
  - **Opening** (§4.2): a file opens in a new tab after the active one, unless already open (focus that tab, move the cursor if a line is given) or the active tab is an empty unmodified untitled buffer (replaced). Commands: `file.new` `Mod+N` (untitled tab), `file.open` `Mod+O` (native dialog, filters `.md .markdown .mdown .mkd .txt`, all files allowed, several files → several tabs), `file.close` `Mod+W` (closing the last tab closes the window), `window.close` `Mod+Shift+W`, "Reveal in Finder", "Copy path" / "Copy relative path" (relative to the file's folder until the window root of 23) if not already there. Several paths on the command line → one tab each (cli.rs no longer ignores them).
  - **Closing**: a dirty tab asks Save / Don't Save / Cancel (existing dialog); closing the window / quitting asks **once** with all dirty documents of the window listed (§4.2). A closed tab's crash backup is removed only after a clean close.
  - **Tab bar** at the top of the window: setting `tabBar` `auto` (default: hidden with one tab) / `always` / `never`; label = file name (untitled: `Untitled-N`), disambiguated by the shortest distinct parent path (`a/README.md`, `b/README.md`); full path in the tooltip; dirty dot replaces the close button (hover shows close); read-only lock. Overflow: tabs shrink to a minimum width, then the bar scrolls horizontally (wheel, active tab kept in view) with a dropdown button listing all tabs. Drag to reorder (pointer events, no HTML5 drag image needed). Middle-click closes. Context menu (app menu, not the webview's): Close, Close Others, Close to the Right, Close Saved, Copy Path, Reveal in Finder. Theme tokens, focus ring, keyboard reachable through commands; reduced motion: no animation.
  - **Tab shortcuts** (§4.1 table, platform columns, all registered commands): next / previous (`Cmd+Shift+]` / `[`, `Ctrl+PageDown` / `PageUp`), MRU `Ctrl+Tab` / `Ctrl+Shift+Tab` (holding `Ctrl` keeps cycling: a small list overlay while held, commit on `Ctrl` release, `Esc` cancels), go to tab 1…9 (`Ctrl+1…9` macOS on the physical digit, `Alt+1…9` elsewhere; 9 = last tab as in VS Code), move tab left / right, reopen closed tab `Mod+Shift+T`. `Ctrl+Tab` must reach the dispatcher from the editor and the preview iframe (CodeMirror / WebKit focus traversal).
  - **Reopen closed tab** with its state: a stack (in memory, ~20) of closed tabs (path, view, selections, folds, scroll); an untitled tab closed with "Don't Save" isn't kept. The list is also saved as `state.json` "recently closed tabs" (§11) for 24's open recent.
  - **Cross-file navigation**: `.md` links in the preview and `Mod+Click` / follow link in the editor open the file in a tab of this window, **with its `#anchor`** (heading slug → scroll the preview / move the editor cursor to the heading); cursor back / forward (`nav-history.ts`) cross tabs: a stop records the tab, going back to a closed file reopens it. Window choice for files outside this window is 23 (until then: this window).
  - **Replacements**: "Open disk version" opens a read-only tab (`file.md (on disk)`) instead of the overlay; `settings.json` (`Mod+,`) opens as a tab in the current window (JSON language + schema completion as today), and the `settings` window label goes.
  - Settings in `DEFS`: `tabBar`. Per-file state saved for every tab on switch / close (not only the active one).
- Out (later steps / backlog, don't build): new windows, window choice rules, drag a tab out to a new window, single instance, `--wait` (23); Quick Open, open recent UI (24); drag a tab onto another window (backlog, SHOULD); hot exit and session restore (backlog); pinned / preview tabs (not in spec).

## Acceptance criteria

- [ ] `pome a.md b.md c.md` opens one window with three tabs; with one tab and `tabBar: auto` there is no bar.
- [ ] Each tab keeps its own cursor, selections, undo history, folds, scroll, view (Editor / Split / Preview), banners and preview scroll across switches; typing in one never marks another dirty.
- [ ] Tab switch (editor only) < 16 ms; reactivating a tab whose preview was released renders in < 100 ms on `mixed-2000` (perf log); only 3 iframes alive with 6 tabs open.
- [ ] Every shortcut of the §4.1 table works from the editor and from the preview; `Ctrl+Tab` held cycles MRU; reopen closed tab brings back cursor and folds.
- [ ] Two `README.md` tabs show `a/README.md` / `b/README.md`; 20 tabs overflow into a scrolling bar with the list dropdown; drag reorder; middle-click; every context menu item.
- [ ] Close a dirty tab → dialog; `Mod+Shift+W` with two dirty tabs → one dialog listing both; closing the last tab closes the window.
- [ ] A `.md` link with `#section` opens a tab at that heading; back returns to the first file; external change on a background tab reloads it (clean) or shows its banner when activated (dirty).
- [ ] Images of a background tab's folder can't be loaded by another tab's preview (resource roots test).
- [ ] Memory: + < 10 MB per extra background tab (measure 1 vs 6 tabs of `mixed-2000`, Editor view; record).
- [ ] Startup on `mixed-2000` not regressed (< 500 ms median); main bundle growth recorded (tab bar UI lazy if it can be: it's hidden with one tab).
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` / lint clean.

## Tests

vitest: tab list model (open after active, focus existing, replace empty untitled, close → next active = MRU / right neighbour as VS Code, move, go to 1…9, MRU order and cycling), label disambiguation (same names, nested, untitled), closed-tab stack, `EditorState` swap keeps undo / selection / folds per tab (two states, one view), settings generation applied on activation, preview MRU-3 eviction, cross-tab nav history. Rust: `open_documents` (several, missing file, backup), watcher per (window, document) and unwatch on close, resource roots per tab (other tab's folder → 403), CLI several paths.

## Owner check

- Open several files from the terminal and with `Mod+O`; work across tabs for a while (edit, undo, fold, switch views per tab).
- Try every tab shortcut, `Ctrl+Tab` held, reopen closed tab.
- Two files with the same name; many tabs (overflow, dropdown, drag reorder, middle-click, context menu).
- Follow a `.md#anchor` link in the preview, then back / forward.
- Change a background tab's file in another editor; close a window with dirty tabs.
- `Mod+,` and "Open disk version" now open as tabs.

Checked by Claude (release build, real HID mouse / key events): tab bar shown from the 2nd tab, `a/README.md` / `b/README.md` labels, click activates, `.md#anchor` link from the preview → tab at the heading, Back ×2 → the first file, `Ctrl+Tab` held from the editor and from the preview (list, release switches, `Esc` cancels), `Ctrl+PageDown` from the preview (no page scroll), close + `Mod+Shift+T` (place, view, scroll back), context menu items shown, `settings.json` as a tab; switch / re-render / memory numbers (`MEASUREMENTS.md`).
**Not checked by Claude — passed by the owner 2026-12-01:** overflow with ~20 tabs (shrink, wheel scroll, list button), drag to reorder, middle-click, each context menu action (Close Others / to the Right / Saved, Copy Path, Reveal), `Ctrl+1…9` and move left / right (`Cmd+Shift+PageUp/Down`), "Open disk version" from the dirty-file banner, closing a window with two dirty tabs, VoiceOver on the tab bar, the tab bar in dark theme, startup on an idle machine.

## Notes and pitfalls

- `view.setState` drops view plugin instances and the DOM scroll: anything kept in a `ViewPlugin` that must survive (find highlights, completion, display layers) is rebuilt; keep per-document data in `StateField`s. Re-measure after the swap before restoring the scroll snapshot.
- Compartment contents live in each `EditorState`: a setting change must not reconfigure every background state at once (cost) nor be lost (generation check on activation).
- The find panel query is per window (shared history); its matches recompute for the new state on switch.
- The large `main.ts` is the main risk: move per-document code out (e.g. `tab.ts`, `tabs.ts`, `tab-bar.ts`) rather than threading a `tab` argument through every global; keep commands reading "the active tab".
- Crash backups are already per document key (`f-<hash>` / `u-<id>`): several untitled tabs each need their own id; at launch only the latest untitled backup is restored today (decision 07): restore **all** untitled backups as tabs now that tabs exist, and record.
- State writes: per-file state of a tab is saved on deactivate / close, not just on blur.
- `Ctrl+1…9` on macOS: match `Digit1…9` (decision 06), and make sure CodeMirror doesn't take them.
- Order of work: tab model + Rust per document → opening / closing → preview per tab → tab bar → shortcuts / reopen → links / nav history → replacements. Each is shippable; stop at a boundary if the session runs out (status `in progress`).

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md` (why, link). Technical choice → `docs/DECISIONS.md` only.
- Numbers → the `docs/MEASUREMENTS.md` table (in place) + raw rows in `docs/archive/measurements-history.md`.
- Complete the **Owner check** section above with what wasn't checked.
- Update `PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step.
- Commit: `step 22: tabs`.
