# 44 — Common toggles, docs

> Brief for one Claude Code session (half). Run with: *"Implement `dev/plan/44-toggles-docs.md`"*.

## Goal

The settings changed most often get their own command, in the palette and the View menu, like the theme, word wrap and scroll sync already do. The user guide and the shortcuts sheet cover the phase. Then the review gate and `0.5.0`.

## Read first

- `dev/spec/EDITOR_SPEC.md` §5.4 (display), §10 (menus), §11 (settings: toggles), `RICH_SPEC.md` §10 (`rich.revealAll`)
- Earlier decisions: **11** / **12** (`setPreviewSetting`: apply, toast, write), **16** (`view.toggleScrollSync`), **21** (display settings), **P2** (theme toggles write the file), steps **41**, **43**: `grep "· 11 ·\|· 12 ·\|· 16 ·\|· 21 ·\|· P2 ·" dev/notes/decisions/*.md`, and the current phase in `DECISIONS.md`
- `dev/notes/FEEDBACK.md`: the owner's answer to 41's Owner check (which settings they change)
- Code: `app/src/main.ts` (`view.toggleWordWrap`, `toggleScrollSync`, `setPreviewSetting`), `src-tauri/src/menu.rs`, `docs/guide.md`, `scripts/` shortcuts sheet generator

## Scope

- In:
  - Commands writing the setting (as `view.toggleWordWrap` does), palette + View menu, no default key (bindable):
    - `view.toggleLineNumbers` "View: Toggle Line Numbers" (`editor.lineNumbers`);
    - `view.toggleHeadingSizes` "View: Toggle Heading Sizes" (`editor.headingSizes`);
    - `view.toggleWhitespace` "View: Toggle Whitespace" (`editor.renderWhitespace`: `all` ↔ `trailing`, the default; from `none` or `boundary` it goes to `all`);
    - `rich.toggleRevealAll` "Rich: Toggle Reveal All Markers" (`rich.revealAll`, when Rich is enabled).
  - Any other setting the owner named in 41's Owner check, if it's a boolean or a small enum; others stay in the Change Setting pick.
  - View menu items show their state (check marks) if the menu supports it cheaply; otherwise the title is enough.
  - `docs/guide.md`: a Settings section (the file, `Cmd+S` applies, squiggles and hover, Change Setting, Default Settings, Show Modified / Reset, toggles, symlinked dotfiles); `npm run docs:shortcuts`.
- Out: the Appearance panel (theme, font and size with a live preview: not this phase unless the owner asks), a settings form page, per-folder settings.

## Acceptance criteria

- [ ] Each toggle flips the setting live, writes the file keeping comments, and is undone by running it again; Rich toggle absent with `rich.enabled` off.
- [ ] Guide and shortcuts sheet updated; the stale-sheet test passes.
- [ ] `npm run ci:local -- --visual` and `npm run e2e` green.

## Tests

- vitest: each toggle's next value (whitespace cycle included), `when` of the Rich toggle.
- E2E: one toggle from the palette, the file on disk changed.

## Owner check

- Each toggle from the palette and the View menu; bind one in `keybindings.json`.
- View menu: the checkmarks follow each toggle, and a change made in `settings.json` or Change Setting; with two windows open too.
- In Rich, "Line Numbers" changes nothing on screen: the status bar says "Line numbers: on (in the Editor)". Clear enough?
- `"rich.enabled": false`: Rich and Reveal All Markers leave the View menu and the palette; back to `true`, both return in their place.
- Read the guide's Settings section (**Help → pome Guide**).

## Finish

- Spec: E §11 (toggle list) if it changed (owner's picks); `DECISIONS.md` lines.
- Complete the **Owner check**; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log, follow-ups, next step **Review gate Phase 9.5**.
- Commit on `feat/settings`: `feat(settings): common toggles, settings guide (step 44)`.
