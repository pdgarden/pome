# 06 — Commands, keys, views, theme

> Brief for one Claude Code session (may need two). Run with: *"Implement `plan/06-commands-views-theme.md`"*.

## Goal

The architectural backbone of the UI: every action is a named command triggered by a layout-aware keybinding dispatcher; the three views with a draggable split; focus between panes; one app-wide theme; a minimal status bar. Later steps only add commands, panes and status items.

## Read first

- `EDITOR_SPEC.md` §6 (views, except "switching view keeps the position", which is step 17), §7 (keyboard forwarding cost, shortcuts scope), §10 (status bar, theme), §12 (all), §14 (command registry, pane layout)
- `dev/reference/mdv/header.html` (how mdv forces a theme before paint)

## Scope

- In:
  - **Command registry**: `registerCommand({ id, title, run, when? })`; menus, palette (step 18), keybindings and CLI all call commands by id. Existing actions (save, save as) become commands.
  - **Context keys** for `when`: `editorFocus`, `previewFocus`, `view == editor|split|preview` (more later).
  - **Keybinding dispatcher** (§12), one place for app shortcuts:
    - letters / punctuation matched on `KeyboardEvent.key`, letters fall back to `code` for non-Latin layouts; digits matched on `code` (`Digit1`…);
    - AltGr rule: on Windows / Linux, `Ctrl+Alt+key` producing a printable character is text, never a shortcut (implement now, tested in 26);
    - two-key chords with prefix `Mod+Alt+K` and a status bar hint after the first key;
    - default keymap as data (later overridable by `keybindings.json`, step 24); coordinate with CodeMirror's keymap (record the precedence rule: e.g. app commands at window capture phase only for non-editing commands, editing commands stay in CodeMirror but are also registered as commands).
  - **Iframe forwarding**: every key event in the preview that is not a preview shortcut goes to the dispatcher (§7).
  - **Pane tree** (§14): window layout = small tree of panes (`editor`, `preview`); v1 layouts: Editor / Split / Preview; orientation flag for side-by-side ↔ stacked; swap sides.
  - **Views** (§6): `Mod+1/2/3`, palette-only commands (cycle, swap, toggle orientation — palette UI is 18, register the commands now); default view `split` if window ≥ 1100 px else `editor`; preview not rendered at all in Editor view, rendered on switch.
  - **Split divider**: drag, double-click resets 50 %, min 320 px per pane, dragging below collapses (switches view); ratio kept in memory (persisted in 08).
  - **Focus**: one focused pane, accent top border in Split, `F6` / `Shift+F6`, click to focus.
  - **Theme** (§10, R §3): `auto` / `light` / `dark` for chrome, editor (GitHub light / dark CodeMirror themes from shared tokens) and preview (port mdv's media-rewrite trick into the iframe, applied before first paint); status bar toggle; command `theme.cycle`.
  - **Status bar** (24 px): `Ln x, Col y` / `n selections`, view switcher (3-state), theme toggle, dirty / read-only indicator, chord hint. Others later.
- Out: palette UI (18), shortcut reference (18), settings persistence (08), view switch keeping position (17), preview single-key shortcuts (14).

## Acceptance criteria

- [ ] All current actions are commands; no keyboard handling outside the dispatcher (except CodeMirror's editing keymap and preview's own keys later).
- [ ] `Mod+1/2/3` work with focus in editor **and** preview.
- [ ] Unit tests (vitest) of the dispatcher with synthetic events: US, French AZERTY (`Mod+/` = `Mod+Shift+:`, digits via `code`), Russian layout (`Mod+S` via `code`), AltGr rule, chords, `when` contexts.
- [ ] Theme switches live everywhere, no flash of the wrong theme at startup in a forced theme.
- [ ] Divider: min widths, collapse, double-click reset.

## Notes and pitfalls

- This is risk 3 of §16 (forwarding and focus). If it feels wrong, record it and fix it here: Phase 2 leans on it.
- Don't pull in a UI framework for the status bar / panes: plain DOM modules.

## Finish

- Manual check list: views from each pane, F6, theme cycling (OS theme change in auto), AZERTY shortcuts if available.
- Commit: `step 06: commands, keys, views, theme`.
