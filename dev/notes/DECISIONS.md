# Decisions

*Why* something was decided or changed. Format, one line per entry (≤ ~200 characters, two lines at most):
`date · step · decision · why · link to spec § if behavior changed`. Newest last.

- **New entries go below**, under the current phase.
- At each phase gate the section is moved to `dev/notes/decisions/phase-N.md`.
- Earlier decisions are read only when a brief cites them by step: `grep "· 12 ·" dev/notes/decisions/*.md`.

| File | Steps |
|---|---|
| `dev/notes/decisions/phase-0.md` | 01–05, gate 0 |
| `dev/notes/decisions/phase-1.md` | 06–08 (M1) |
| `dev/notes/decisions/phase-2.md` | 09–15 |
| `dev/notes/decisions/phase-3.md` | 16–17 |
| `dev/notes/decisions/phase-4.md` | 18–21, gate 4 |
| `dev/notes/decisions/phase-5.md` | 22–24, gate 5 |
| `dev/notes/decisions/phase-6.md` | 25–27, owner requests, gate 6 |
| `dev/notes/decisions/phase-7.md` | gate 6, 28–31, gate 0.1 |
| `dev/notes/decisions/phase-8.md` | 32–36, gate Rich (G1–G4) |
| `dev/notes/decisions/phase-8.5.md` | P1–P3, gate 0.3 |
| `dev/notes/decisions/phase-9.md` | gate 8.5, F1–F4, gate 0.4 |

## Current phase (Phase 9.5)

- 2026-12-21 · plan · Settings become Phase 9.5 → `0.5.0` (37–44), before Windows / Linux, renumbered 45–47 · owner: fix and ease settings first; bug fixes ship with it (no 0.4.1) · `dev/PLAN.md`
- 2026-12-21 · plan · No settings form page: `settings.json` made pleasant + a Change Setting quick pick · developer users, ~60 settings, high ongoing cost; revisit if non-developers come or past ~100 settings · E §11
- 2026-12-21 · plan · No auto save for `settings.json` / `keybindings.json`: applied on `Mod+S` or an outside change · a half-typed value was saved, failed and toasted (B2) · E §4.2, §11
- 2026-12-21 · plan · Settings errors as squiggles in the editor; a toast only for outside changes or at launch, replaced / removed with the problems · the owner edits in pome; the toast never left (B1) · E §10, §11
- 2026-12-21 · plan · An invalid value still falls back to the default, not the last valid value · with no auto save it rarely reaches a save; simpler, the squiggle says why · E §11
- 2026-12-21 · plan · Own toggles only for line numbers, heading sizes, whitespace (`all` ↔ `trailing`), `rich.revealAll`; others via Change Setting, more if the owner's use shows them · owner unsure which 5–10 matter · E §11
- 2026-12-21 · plan · The schema carries sections and enum labels (`section`, `enumDescriptions`) and both validators share one fixture · one description for lint, completion, quick pick and the defaults tab · E §11
- 2026-12-21 · plan · Phase 9.5 on the local branch `feat/settings`, one commit per step, never pushed without the owner's approval · owner · `AGENTS.md`
- 2026-12-21 · 37 · `Toasts.show` returns a handle; `ProblemToast` (one for each config file) replaces / removes its toast, and one dismissed by the user returns only for another problem · launch errors come from it too, no longer a second notice · E §10
- 2026-12-21 · 37 · Rust says which config file a document is (`configFile` on open and on save, real paths compared), `settingsPath` dropped from the page · links, dotfiles opened directly and Save As covered in one place · E §4.2
- 2026-12-21 · 37 · A dangling `settings.json` / `keybindings.json` link is an error everywhere (load, open, toggles); a link to a dangling link now keeps both on save · E §11
- 2026-12-21 · 37 · Completing a key that already has its `:` inserts the key only · replacing the closing quote would otherwise leave two values · E §11
- 2026-12-21 · 38 · A setting's section is derived from its key prefix (`Def::section`), not a field; `app.*` goes under General · can't disagree with the key, a test refuses a prefix missing from `SECTIONS` · E §11
- 2026-12-21 · 38 · Schema keywords: `sections`, `section`, `x-expected` are pome's; no `x-kind`: standard keywords say it all (`Text` gains `pattern: \S`, so other editors refuse blank strings too) · E §11
- 2026-12-21 · 38 · The frontend validator parses by hand on UTF-8 bytes, a port of `jsonc.rs` + `serde_json` · Lezer / `JSON.parse` give neither Rust's messages nor its positions; 60 000 mutated files compared, only the 17th digit of huge numbers differs
- 2026-12-21 · 38 · Messages write numbers plainly (`using 14`, was `14.0`) · JavaScript can't tell `14.0` from `14`
- 2026-12-21 · 38 · Shared fixtures in `src-tauri/tests/`: `settings-cases.json` (by hand) and `settings-schema.json` (generated, a Rust test fails when stale) · vitest checks against the real schema
- 2026-12-21 · 38 · The validator answers as `parse`, without the pre-0.3 theme translation (`parse_current`): an old value like `"theme": "dark"` is reported · the file is rewritten at startup, the new name is what to type
- 2026-12-21 · 39 · No lint gutter; squiggles as wavy underlines in the theme's alert colors, 300 ms after the last change · short files, a gutter would shift the text
- 2026-12-21 · 39 · Outside change = the content on disk isn't the last pome wrote (`LastWrite`, hash recorded before each save / `update_setting`), sent as `fromPome` · by content, not timing · E §11
- 2026-12-21 · 39 · A pome write leaves an outside toast up while its problem is unchanged, removes it when the problem changes · a toggle doesn't show the user the squiggle · E §11
- 2026-12-21 · 39 · The squiggles of `keybindings.json` run the merge's own checks (`entryProblems`, `mergeKeymap`) · the tab and the applied shortcuts can't disagree
- 2026-12-21 · 39 · Unknown `when` key: a warning (squiggle, toast), the entry still applies · `!key` entries worked before · E §11
- 2026-12-21 · 39 · Lint and hover use the parser of 38 (split out as `jsonc.ts`), not the Lezer tree · Lezer's JSON has no comments
- 2026-12-21 · 39 · Main bundle +8.7 KB: `@codemirror/lint` pulls `hoverTooltip` / `showPanel` into `@codemirror/view`, one module in the main chunk · can't be split; own lint code not worth it
- 2026-12-21 · 40 · Fonts from Core Text through `objc2-core-text` / `objc2-core-foundation` (already in the tree via Tauri), read once per session; duospace families by name (`fonts.rs`), the OS doesn't flag them · no font crate · E §11
- 2026-12-21 · 40 · `preview.language`: a bundled list of tags, their names from `Intl.DisplayNames`; the system language is `navigator.language` · no name table to maintain
- 2026-12-21 · 40 · A picked key opens the suggestions of numbers and texts too (their default, brief: enums / booleans only) · the value is selected, so a second `Enter` would otherwise replace it with a new line · E §11
- 2026-12-21 · 40 · The key list no longer opens on `,` or `{` alone · `Enter` for a new line picked a key · E §11
- 2026-12-21 · 40 · Completion reads the whole text up to the cursor with a small tolerant scanner (`settings-complete.ts`), not the line before · comments, nested objects, lists; `jsonc.ts` stops at the first syntax error
- 2026-12-21 · 40 · The description beside the key list shows at last (`shell.css` clipped it), hidden in a narrow window · CodeMirror puts it over the line being typed there · E §11
- 2026-12-21 · 41 · Unsaved `settings.json` in the window: Change Setting asks when it opens (save and continue / show it), not at each write · one question; another window's tab gets the usual "changed on disk" banner · E §11
- 2026-12-21 · 41 · Quick pick gains section titles, a second line, disabled rows, its own filter, `onEnter` (act in place), `escape` (sub-pick back to its list); unused by the palette · one overlay for list, values and input
- 2026-12-21 · 41 · Rows show keys, not readable names; a flipped row stays even if it no longer matches the query · same words as the file; the row under the cursor must not jump
- 2026-12-21 · 41 · `jsonc::set_key` follows dotted paths (nested objects, all occurrences), keeps a trailing comment on its line and fills a blank file; `update_setting` refuses a file with a syntax error · its defaults apply, the change wouldn't · E §11
- 2026-12-21 · 41 · While the pick is open a view changed by a setting (`defaultView`, `rich.enabled`) doesn't take the focus · it would close the pick
- 2026-12-21 · 42 · Default Settings is a tab after the `settings.json` one, not beside it · a window has one editor view (22), two documents side by side isn't cheap · E §11
- 2026-12-21 · 42 · `Opened.title`: a named read-only buffer made by pome (`open::generated`), next to `disk_of` · without a path, nothing saves, watches or remembers it
- 2026-12-21 · 42 · The text comes from Rust (`defaults_document`), its section folds from a `foldService` on the title lines · Lezer's JSON has no comments, it would fold the whole object only · E §11
- 2026-12-21 · 42 · A new `settings.json` holds only `$schema` (with its comma, the next key follows) and three comment lines; `template()` is gone, the P2 clean-up of old files stays · it went stale at each release · E §11
- 2026-12-21 · 43 · Modified = the value used isn't the default, or the file's value is wrong; one function (`settings::modified`, on the file's text) for the picks and Copy Diagnostics, which leaves wrong values out · E §11, §13.6
- 2026-12-21 · 43 · Numbers compared as numbers: `"editor.fontSize": 14` no longer shows as changed in Copy Diagnostics (`14` ≠ `14.0` before) · a bug, the one change to its output
- 2026-12-21 · 43 · Reset key `Mod+Backspace` (brief), only on rows that can be reset; elsewhere it clears the query as usual · shown on the selected row, clickable · E §11
- 2026-12-21 · 43 · `jsonc::remove_key` follows dotted paths (all occurrences) and removes an object it empties, unless a comment is left in it · comments are the user's · E §11
- 2026-12-21 · 43 · An empty group (`"preview": {}`) is no longer an unknown setting, in both validators · a reset can leave one holding only comments · E §11
- 2026-12-21 · 43 · A reset setting leaves the list at once and the pick stays open, in both commands · as flipping a boolean in Change Setting; several resets in a row · E §11
- 2026-12-21 · 44 · Toggles are check items of the View menu (word wrap and scroll sync too, "Toggle" dropped from their labels), sent with the views' checks · the menu had it already · E §11
- 2026-12-21 · 44 · The display toggles share one function (`toggleDisplay`); the hint adds "(in the Editor)" / "(in Rich)" when the view doesn't show the setting · Rich is the default view, line numbers would seem to do nothing · E §11
- 2026-12-21 · 44 · Only the four planned toggles · no other one recorded from 41's owner check (nothing in `FEEDBACK.md`); the rest stays in Change Setting
