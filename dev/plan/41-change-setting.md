# 41 — "Preferences: Change Setting…" quick pick

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/41-change-setting.md`"*.

## Goal

The settings UI: one quick pick lists every setting with its current value and description, fuzzy-filtered and grouped by section. A boolean flips on `Enter`, an enum opens a sub-pick, a number or text opens an input checked by the validator; the change is written into `settings.json` keeping its comments, and applies at once. No form page (owner, 2026-12-21).

## Read first

- `dev/spec/EDITOR_SPEC.md` §10 (palette, quick picks), §11 (settings: Change Setting)
- Earlier decisions: **08** (`jsonc::set_key`, `update_setting`), **18** / **19** (quick pick, items as a function of the query), **27** (fuzzy ties), **P2** (theme quick pick, toggles writing the file), steps **38**, **40**: `grep "· 18 ·\|· 19 ·\|· 27 ·\|· P2 ·" dev/notes/decisions/*.md`, and the current phase in `DECISIONS.md`
- Code: `app/src/quick-pick.ts`, `app/src/palette.ts`, `app/src/main.ts` (`chooseTheme`, `setPreviewSetting`, command registration near `settings.open`), `app/src/settings-validate.ts`, `src-tauri/src/app_commands.rs` (`update_setting`), `src-tauri/src/jsonc.rs`, `src-tauri/src/menu.rs`

## Scope

- In:
  - Command `settings.change`, "Preferences: Change Setting…", in the palette and the app menu's settings items (next to Open Settings), no default key (bindable).
  - Rows: section title rows (not selectable) in schema order, then each setting: its key (or a readable name from it), current value on the right (modified ones marked), description below or as detail. With a query, sections give way to a fuzzy-ranked flat list matching key, words of the description and values.
  - Boolean: `Enter` flips it, the pick stays open on that row showing the new value (so several toggles in a row work); `Esc` closes.
  - Enum: a sub-pick of the values with their labels, the current one marked, the default noted; `Enter` writes; `Esc` back to the list.
  - Number, text, list (`editor.rulers`, `cycleViews`, `finder.extraExtensions`): an input prefilled with the current value (JSON for lists), checked live by the validator, the message shown under it; `Enter` writes only a valid value.
  - Writing: `update_setting` (comment-keeping, through symlinks, 37). A key given in a nested object (`"preview": { "toc": … }`) is edited there, not duplicated at the root: extend `jsonc` if needed.
  - If `settings.json` is open and dirty, ask before writing (or write and reload the tab when clean): pick one, record it.
- Out: Reset (43; leave room for its action), Open Default Settings (42), toggle commands (44).

## Acceptance criteria

- [ ] Every setting is listed; filtering `wrap` finds `editor.softWrap` and `editor.wrapColumn`; values shown are the applied ones.
- [ ] Toggle three booleans in a row without reopening; an enum through its sub-pick; `editor.fontSize` to `200` refused with the range message; `editor.rulers` to `[80, 100]` accepted.
- [ ] The file keeps its comments and order; a nested key is edited in place; a symlinked file stays a link.
- [ ] Keyboard only, every theme, 600 px wide window; screen reader labels on rows.
- [ ] Main bundle ≤ +1 KB (the pick in a lazy chunk); opening it < 50 ms after the first time.
- [ ] `npm run ci:local` green.

## Tests

- vitest: rows from a schema + values (sections, modified marks), filtering, the flip / sub-pick / input flows on a fake writer, validation messages.
- Rust: `jsonc` editing a nested key, adding a key to an empty object / a file with only comments.
- E2E: change a boolean and an enum through the pick; the file on disk has them.

## Owner check

- Use "Change Setting…" for a day instead of editing the file: which 5–10 settings did you change? (They decide the toggles in 44.)
- A dirty `settings.json` open while you change a setting from the pick: it asks first to save it or show it. Is asking once, when the pick opens, right for you?
- The rows show the keys (`editor.softWrap`), the selected one its whole description: easy to read and to find things in?
- With VoiceOver (if you use it): a row is read as "key: value, modified. description", and a flipped boolean is said again.

## Notes and pitfalls

- The quick pick may need non-selectable rows and a "stay open after Enter" mode: extend it without changing the palette's behavior.
- Values like `editor.fontFamily` are long: truncate in the row, full in the input.
- The theme already has its own pick (`theme.choose`); here `theme` uses the generic enum sub-pick (live preview of themes is not required).

## Finish

- Spec: E §11 (Change Setting) if the code taught otherwise; `DECISIONS.md` lines (dirty file rule, quick pick changes).
- `npm run docs:shortcuts` if titles changed the sheet.
- Complete the **Owner check**; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log, follow-ups, next step 42.
- Commit on `feat/settings`: `feat(settings): change setting quick pick (step 41)`.
