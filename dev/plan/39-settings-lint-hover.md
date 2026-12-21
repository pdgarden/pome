# 39 — Lint and hover in `settings.json` and `keybindings.json`

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/39-settings-lint-hover.md`"*.

## Goal

Errors show **where the user types**: squiggles in `settings.json` and `keybindings.json` as they type, from step 38's validator, before anything is saved. Hovering a setting's key shows its description, type, default and current value. The error toast stays only for what the user can't see: a file changed **outside pome** (another editor, `git pull`) or problems found at launch. This closes the open follow-up "Settings / keybindings errors have no inline diagnostics".

## Read first

- `dev/spec/EDITOR_SPEC.md` §10 (notifications), §11 (settings, `keybindings.json`), §12 (key strings)
- Earlier decisions: **08** (`app-notice`, toasts), **18** (overlays), **24** (keybindings format, errors as toasts, `user-keys.ts`), **31** (`os` field), step **37** and **38**: `grep "· 08 ·\|· 24 ·\|· 31 ·" dev/notes/decisions/*.md`, and the current phase in `DECISIONS.md`
- Code: `app/src/settings-validate.ts` (38), `app/src/settings-editor.ts`, `app/src/user-keys.ts` (+ test: command and key checks), `app/src/keybindings.ts` (key string parsing, `when` parser), `app/src/main.ts` (`applySettings`, settings / keybindings toasts, `completionFor`, `context()`), `src-tauri/src/keybindings.rs` (`parse`, element lines), `src-tauri/src/app_commands.rs` (watcher, `settings-changed`)

## Scope

- In:
  - `@codemirror/lint` in the lazy settings chunk: diagnostics from `validate` (debounced ~300 ms), errors red, unknown keys as warnings; the gutter marker optional (pick what reads best, record it).
  - `keybindings.json` lint, per entry: syntax, not an array / not an object, missing or bad `key` (VS Code syntax, chords), unknown command id (a leading `-` allowed, `""` allowed), unknown or malformed `when` (context keys from the same list completion uses), bad `os`, unknown fields, `args`. Reuse `user-keys.ts` / `keybindings.ts` checks so lint and the applied result agree.
  - Hover (`hoverTooltip`) on a setting key: description (its inline code shown as code), type or values with their labels, default, current applied value (and "invalid, default used" when the value is wrong). On a command id in `keybindings.json`: its title and default key.
  - **Toast only from outside**: the settings / keybindings problems toast (37's handle) is shown when the file changed outside pome or at launch, with "Open settings" / "Open keyboard shortcuts"; a save from pome shows none (the squiggles say it), and it is removed once the file is valid whatever made it valid. Rust tells which by comparing the changed content with the last content pome wrote (save or `update_setting`), not by timing.
  - The `settings.json` tab opened while problems exist shows them at once.
- Out (later steps, don't build): completion changes (40), quick pick (41), default settings tab (42), quick fixes / code actions (backlog).

## Acceptance criteria

- [ ] A wrong value is underlined while typing, before any save; fixed text clears it; the message equals the Rust warning.
- [ ] `keybindings.json`: `"command": "no.such"`, `"when": "editorFocuss"`, `"key": "cmd+"`, `"os": "bsd"` each underlined on their value; a valid file shows nothing.
- [ ] Hover on a key and on a command id shows the tooltip in every theme, readable at 600 px wide.
- [ ] Saving a bad value from pome: no toast. Writing a bad value with another editor (or `echo >>`): one toast with "Open settings"; fixing it anywhere removes it. A bad file at launch: one toast.
- [ ] Main bundle unchanged (lint and hover only in the lazy chunk); opening `settings.json` stays within the startup budget of §13.
- [ ] `npm run ci:local` green.

## Tests

- vitest on `EditorState`: diagnostics for settings and keybindings cases, positions, debounce; hover content for a key, an enum, a command id.
- Rust: "changed outside" detection (own write vs foreign write vs launch).
- E2E: a scenario editing `settings.json` from outside → toast; from pome → none.

## Owner check

- Type a wrong value in `settings.json` and in `keybindings.json`: squiggle before saving; hover a key.
- Change `settings.json` from another editor with a mistake: toast, "Open settings" goes to it; fix it there: toast gone.
- Quit pome, put a mistake in `settings.json` with another editor, launch: one toast (not scripted).
- In your theme, with the real pointer: the squiggle and tooltip read well (checked by Claude in the four themes at 600 px in Playwright's WebKit, not in the app).
- `"when": "editorFocuss"` is a warning: the entry still applies. OK for you?

## Notes and pitfalls

- The lint source runs on every change: keep it on the Lezer tree / one pass, no work on the main bundle path.
- `when` keys: some are dynamic (`view == split`); accept the operators of decision 06 and check only the key names.
- Diagnostics must not reach a Markdown tab: the extension lives in the JSON language of the config files only.
- Remove the "inline diagnostics: later" comment and the open follow-up line in `dev/PROGRESS.md`.

## Finish

- Spec: E §10, §11 already describe the target; fix the wording if needed, one `DECISIONS.md` line per choice (gutter, debounce, outside-change detection).
- Complete the **Owner check**; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log, remove the inline diagnostics follow-up, next step 40.
- Commit on `feat/settings`: `feat(settings): squiggles and hover in settings and keybindings files (step 39)`.
