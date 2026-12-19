# F2 — Finder popup

> Brief for one Claude Code session (may need two). Run with: *"Implement `dev/plan/F2-finder-popup.md`"*.

## Goal

The finder on screen: `Mod+P` opens it on the window's root, with its four modes, columns, preview and keys, and Quick Open is removed. At the end the owner can use it all day for everything Quick Open did, plus browsing. Creation comes in F3.

## Read first

- `dev/spec/FINDER_SPEC.md` §3, §4, §7, §8, §9 (without §9.2), §11, §12, §13, §17
- `dev/spec/EDITOR_SPEC.md` §3, §4.1–4.3, §5.6, §10 (overlays, theme tokens), §12 (key matching, layouts)
- Earlier decisions: **06** (dispatcher, layouts), **18** (overlays, quick pick), **19** (go to heading), **23** (menus: the page sees keys first), **24** (Quick Open, window-less commands), **F1**: `grep "· 06 ·\|· 18 ·\|· 19 ·\|· 23 ·\|· 24 ·" dev/notes/decisions/*.md`, and the current phase in `DECISIONS.md`
- Code: `app/src/main.ts` (window `keydown` capture listener, `overlayFocused`, `openQuickOpen`, `openOtherFolder`, `openRecent`, `openTargets`), `keybindings.ts`, `quick-pick.ts`, `quick-open.ts`, `goto.ts`, `shell.css`, `src-tauri/src/links.rs` (`reveal_path`), `requests.rs` (`pome dir/`), `menu.rs`
- Code to port: `dev/reference/finder/src/finder/`

## Scope

- In, **first**: the keys (spec §17, second risk). While the finder is open its handler sees every key before the dispatcher, in the window's capture listener. Prove it on macOS with a real `keybindings.json` and the native menus before building the rest.
- In:
  - `app/src/finder/` as a lazy chunk: `popup.ts`, `logic.ts`, `icons.ts`, `finder.css`.
  - The four modes, line suffix, `@` headings, mode label, root in the header, `open` tags.
  - Path columns, narrow-window fallbacks, preview column with its 50 ms debounce and cache, footer, empty and error messages.
  - Every key of §9 and completion (§9.1), except the create action of `Mod+Enter` (below) and suggestions (§9.2). Mouse.
  - Opening (§7): tab, new window with `Mod+Shift+Enter`, folder, heading; All files with `Ctrl+.`; `finder_open_external(path)` in Rust, which opens with the default app or reveals an executable.
  - Root change (`Mod+O`, click on the root), then the finder again on the new root.
  - Live refresh on the index event, keeping the selection on the same path.
  - `file.quickOpen` (id kept) opens it on `/`: palette title, `menu.rs` label, `pome dir/`, window-less launch.
  - **Removed**: `quick-open.ts`, `path-fuzzy.ts` and their tests, `quick_open.rs` (`set_window_root` moves out), the `quick_open_*` commands. `recentPick` and `tilde` move out first: Open Recent keeps the quick pick and its `Mod+Enter`.
  - `e2e/macos/quick-open.mjs` rewritten for the finder; the `quickopen` mode of `bench/measure-macos.mjs` follows the new log lines.
- Out (F3, don't build): the create row and creation, `file.newInFolder`, past-query suggestions, the user guide. Until F3, `Mod+Enter` in the finder does nothing.

## Acceptance criteria

- [ ] Spec §14 criteria 1, 2, 3, 6, 7, 8, 9, 10, 11, 12.
- [ ] With the finder open, none of `Ctrl+W`, `Mod+P`, `Mod+O`, `Ctrl+N`, `Ctrl+H`, `Ctrl+K`, `Ctrl+J` triggers a pome command, a menu item or a WebKit text action, including when `keybindings.json` binds them to something else. With it closed, they all work as before.
- [ ] A key chord started before the finder opens doesn't swallow its first key.
- [ ] Typing fast never shows the results of an older query.
- [ ] A file named `<img src=x>.md` shows as text everywhere (rows, preview, errors).
- [ ] `Esc` gives the focus and cursor back to the pane that had them, the preview included.
- [ ] Opening it from the palette, the menu, `pome dir/` and with no window open works.
- [ ] Every color theme reads well; a 600 px wide window shows no overflow.
- [ ] §12 targets for opening, keystrokes and preview in `MEASUREMENTS.md`; main bundle ≤ +1 KB (it should shrink); startup unchanged.
- [ ] `npm run ci:local -- --visual` and `npm run e2e` green.

## Tests

- vitest: the list of spec §14 → Tests, minus segments that belong to F3 (suggestions); Open Recent after its move.
- Rust: `finder_open_external` (default app vs reveal: execute bit, executable extensions, a missing file), without launching anything.
- E2E: `pome dir/` shows the finder; browse a folder, reveal, fuzzy open, `name:12`; a gitignored file absent.

## Owner check

Use it for a few days before F3 if you can: muscle memory is the main risk (spec §17).

- `Mod+P` then a name filters the root folder; `Ctrl+U` first searches everywhere (decision 11). Does it get in the way?
- Browse with `Ctrl+J` / `K` / `L` / `H` and with the arrows, on your keyboard layout; `Ctrl+.` too.
- Open a PDF or an image through All files; check a script is revealed, not run.
- `Mod+Shift+Enter`, `@`, `Mod+O`, the root in the header.
- Your own `keybindings.json` and Karabiner rules with the finder open.

Checked by Claude in the real app: the keys against a `keybindings.json` that rebinds them, `open` tags through a symlink, hidden folders typed in full, live refresh and settings, an executable revealed, `@`, `Mod+O`, the menu, no window open, GitHub and Solarized (light, dark), windows 600 and 480 px wide.

Left for Claude (each takes over the keyboard and the front window, so only when the owner agrees):

- [ ] `npm run e2e`, all scenarios (`finder` passed; `finder-keys` got a 500 ms wait before its last check, `Ctrl+H` closing the window once the finder is closed, and wasn't run since).
- [ ] Startup A/B against the commit before F2.
- [ ] Opening from the palette; a chord pending when the finder opens.
- [ ] Possible focus bug: Split, about 1 s after launch, `F6`, `Cmd+P`, `a`, `Esc`, `d`: the theme didn't change in 3 of 5 runs, then 1 of 8 (another script of the same keys: never in 24). The Mac was in use during some of them. Next: the same keys without probes between them, with and without the finder.

## Notes and pitfalls

- The dispatcher also receives keys from the preview iframe (`pomeApp.previewKey`). The finder takes the focus, but a key pressed while it loads can still arrive there.
- `ctrlHeld` and `zenKey` run in the same capture listener: `Esc` in the finder must not count towards leaving Zen.
- Keys typed between `Mod+P` and the first render (lazy chunk, first use) must not go into the document.
- Cancel the dispatcher's chord when the finder opens.
- `Ctrl+.` is matched on the character produced, not on `e.code` as in the prototype.
- The prototype sends paths as typed by the user's own file system: macOS may return decomposed accents (`é` as two characters). Compare and highlight accordingly.
- Open tabs carry absolute paths and the root is canonical: compare canonical paths, or a file opened through a symlink loses its `open` tag.

## Finish

- Spec edits of §13: E §1, §3, §4.1, §4.2, §4.3, §5.6, §13, §13.1. One line each in `DECISIONS.md` where a behavior was decided.
- `npm run docs:shortcuts`. The guide is in F3, but fix any sentence there that became wrong.
- Complete the **Owner check**; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log, follow-ups, next step F3.
- Commit: `feat(app): finder popup replaces quick open (step F2)`.
