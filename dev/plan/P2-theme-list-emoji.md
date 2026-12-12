# P2 — One color theme list, emoji popup

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/P2-theme-list-emoji.md`"*.

## Goal

Two owner requests from `v0.2.0` use (`dev/notes/FEEDBACK.md` → "Rich gate use (2026-12-11)"): the theme becomes **one list** of color themes instead of a mode (`auto` / `light` / `dark`) plus a palette per appearance, with old settings migrated and the toggles rebuilt around the list; and typing a `:` shortcode opens a **popup of matching emoji**. The theme change breaks the settings format, hence `0.3.0`.

## Read first

- `dev/spec/EDITOR_SPEC.md` §5.3 (completion, insert picker trigger rules), §8.1 (dialect: shortcodes), §10 (theme, status bar, completion popup look), §11 (settings: warnings, toggles writing the file)
- `dev/spec/RENDERING_SPEC.md` §3 (theme), §16 (`d`), §17 (persisted `theme` key)
- Earlier decisions: **06** (theme mode, first paint), **26** (Solarized palettes, `theme.light` / `theme.dark`, `data-palette`), **27** (insert picker trigger rules, lazy chunk), **33** (emoji from the render's table, `emoji_shortcodes`), **gate G1** (native popup menu for the switcher), **gate G4** (completion popup look): `grep "· 06 ·\|· 26 ·\|· 27 ·\|· 33 ·\|· gate G" dev/notes/decisions/*.md`
- Code: `app/src/theme.ts`, `app/preview/theme.ts`, `app/preview/print.ts`, `app/src/main.ts` (`setTheme`, `choosePalette`, `theme.*` commands, settings apply), `app/src/statusbar.ts`, `app/src/keymap.ts`, `src-tauri/src/settings.rs` (schema, parse, write-setting keeping comments), the native title bar theme code, `app/src/insert-trigger.ts`, `app/src/completion.ts` / `md-complete.ts`, `src-tauri/src/preview.rs` (`emoji_shortcodes`), `e2e/visual/*.spec.mjs` (`setTheme` calls), `docs/guide.md`

## Scope

- In — **theme list** (owner's choices, 2026-12-11):
  - Setting **`theme`**: `system` (default: GitHub light / GitHub dark following the OS, live) | `github-light` | `github-dark` | `solarized-light` | `solarized-dark`. `theme.light` / `theme.dark` and the values `auto` / `light` / `dark` are removed.
  - **Migration** of an existing `settings.json`, once, at settings load (Rust, where the file is parsed): `auto` (or no `theme`) with both palettes `github` (or absent) → `system`; `light` → `<theme.light>-light`; `dark` → `<theme.dark>-dark`; `auto` with a Solarized palette → the entry of the OS appearance at migration time (`system` can't express it) and a toast saying so. The file is rewritten keeping comments (the existing write-setting path), `theme.light` / `theme.dark` lines removed; if it can't be written, the translation applies in memory and the usual error toast shows. No unknown-key warning for the old keys during migration.
  - Internally the entry still resolves to (appearance, palette): `<html data-theme data-palette>`, the CSS tokens, the preview's `setTheme`, hljs / Mermaid themes and the native title bar stay as they are; no CSS change expected.
  - **Toggles** (owner's choice: menu + cycle): status bar item `Theme: GitHub Dark` (`Theme: System` for `system`), a click opens a native popup menu of the five entries, current one checked (as the view switcher, gate G1); `theme.cycle` ("Theme: Next Color Theme", `Mod+Alt+K T`, preview `d`) steps through the list in order `system → github-light → github-dark → solarized-light → solarized-dark → system`, writing the setting; "Theme: Choose Color Theme…" quick pick; `theme.auto` / `theme.light` / `theme.dark` / `theme.choosePalette` replaced (a `keybindings.json` naming them gets the usual unknown-command report).
  - The preview's own persisted `theme` key (RENDERING §17, if pome still reads it) follows or is dropped: the app's setting is the only source.
  - Print keeps forcing GitHub light.
- In — **emoji popup**:
  - Typing `:` followed by **2+ shortcode characters** (`[a-z0-9_+-]`) opens a completion popup of matching emoji: glyph + `:name:`, names starting with the filter first, then containing it, shorter first; up to ~50 rows. `Enter` / `Tab` replace `:filter` with `:name:` (decided 2026-12-11: the shortcode, not the glyph: the render, Rich and GitHub draw it, the file stays ASCII and diffs stay readable); `Esc`, a space or no match leave the text; typing the closing `:` of a complete known shortcode just closes the popup.
  - **Trigger rules as the insert picker**: single cursor; not in code spans, fenced / indented code, math, raw HTML, front matter, link destinations / autolinks / bare URLs; never on paste or undo; the `:` must not follow a letter or digit (`http:`, `12:30`, `a:b` don't open it).
  - Setting `editor.emojiSuggest` (default `true`; also off when `editor.suggest` is off).
  - **Table loaded on first use**: one new Rust command returning every `(shortcode, glyph)` of the render's table (the `emojis` crate comrak uses, as `emoji_shortcodes`), fetched once per window on the first trigger, the popup code in a lazy chunk. No table in the main bundle (main growth ≤ ~1 KB).
  - Popup look: the completion popup of E §10 (gate G4), glyph in place of the insert picker's drawn icon.
- In — **docs / spec**: E §10 (theme list, toggles, status bar item), §11 (`theme`, `editor.emojiSuggest`), §5.3 (emoji popup), RENDERING §3, §16, §17; one `DECISIONS.md` line each; `docs/guide.md` (themes, settings example at line ~90, emoji); `npm run docs:shortcuts`; changelog `BREAKING CHANGE` footer.
- Out (backlog / later, don't build): user theme files (backlog), a separate light / dark pair for `system` (owner picked GitHub only), emoji by description search (only shortcodes), inserting the glyph instead of the shortcode, emoji in the slash menu.

## Acceptance criteria

- [ ] A settings file with `"theme": "dark", "theme.dark": "solarized"` opens as Solarized dark and is rewritten to `"theme": "solarized-dark"` with its comments kept; `"theme": "auto"` alone becomes `"system"`; no warnings after migration.
- [ ] `system` follows a live OS appearance change; each of the four entries looks exactly as its old (mode, palette) pair did (visual baselines unchanged).
- [ ] Status bar click → menu of five, checked current; `Mod+Alt+K T` and `d` (preview focused) step through the list in order and write the setting.
- [ ] Typing `:tad` opens the popup with 🎉 `:tada:` first; `Enter` gives `:tada:`; `http://x`, `12:30`, `` `:tad` `` and a pasted `:tada` don't open it; `editor.emojiSuggest: false` disables it.
- [ ] Main bundle growth noted in `MEASUREMENTS.md`; `npm run ci:local -- --visual` green; `npm run e2e` green.

## Tests

- Rust: migration table (each old combination, missing keys, comments kept, unwritable file → in-memory), schema enum / default, the emoji list command (non-empty, contains `tada`, same glyph as `emoji_shortcodes`).
- vitest: entry → (appearance, palette) with the OS flag; cycle order; status bar label / menu; emoji trigger contexts (each excluded node, preceding character, paste, multi-cursor), ranking, accept / close rules.
- Visual: `preview.spec.mjs` / `rich.spec.mjs` keep their theme matrix through the new entry names if the harness API changes; baselines must not change.
- E2E: a scenario that cycles the theme (if one already sets `theme`, update it).

## Owner check

- Your real `settings.json` after the first launch: migrated as expected, comments kept.
- Status bar menu and `Mod+Alt+K T` / `d` through the five entries; `system` with the OS switched light ↔ dark.
- Write a few `:smile`, `:+1`, `:thumbsup:` in Editor and Rich; check URLs, times and code stay quiet.

Checked by Claude (2026-12-12): migration table, comments / commas, unwritable file and schema in Rust tests; theme resolution, cycle order, status bar label / menu click, emoji trigger contexts, ranking, paste / undo in vitest; E2E `theme` cycles `Mod+Alt+K T` through the list writing `settings.json`. **Not checked by Claude** (needs your eyes / your machine):
- The migration on **your** real `settings.json` (first launch of the rebuilt `.app`): the expected entry, your comments kept, no warning toast. If yours is `auto` with a Solarized palette, a toast names the entry picked from the OS appearance.
- The native theme menu from the status bar (look, check mark, a click applies) and `d` in a focused preview (toast `Theme: …`).
- `system` with macOS switched light ↔ dark while pome runs.
- The emoji popup's look (emoji in the glyph column, `:name:`, matched letters) in Editor and Rich, and that `:tada:` turns into 🎉 in Rich once the cursor leaves it.

## Notes and pitfalls

- First paint (§3, decision 06): the window applies the theme before settings arrive; the initial value must resolve from the new setting (and from a not-yet-migrated file) without a flash.
- The settings write path keeps comments by editing the JSONC text; removing two keys and rewriting a third must not leave a dangling comma.
- The preview iframe and print call `setTheme(mode, appearance, palette)`: keep that signature internal or change it in one go with the harness (`e2e/visual`).
- A `:` popup must not fight the `;;` insert picker or the `](` completions: one completion source among the others, with its own `validFor`.
- Rich draws `:name:` from `emoji_shortcodes` (33): the inserted shortcode appears as the glyph once the cursor leaves it; nothing to change there.
- Breaking change: commit with `!` and a `BREAKING CHANGE:` footer naming the removed keys and commands.

## Finish

- Behavior changed vs the spec → edit the spec sections above + one line each in `dev/notes/DECISIONS.md`. Technical choices → `DECISIONS.md` only. Bundle numbers → `MEASUREMENTS.md`.
- Complete the **Owner check** section with what wasn't checked; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log 1–2 lines, open follow-ups, next step P3.
- `npm run ci:local -- --visual`, then commit on `feat/phase-8.5`: `feat(settings)!: one color theme list, emoji popup (step P2)` with the `BREAKING CHANGE:` footer. Don't push.
