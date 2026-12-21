# 40 — Better completion in `settings.json`

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/40-settings-completion.md`"*.

## Goal

Completion in `settings.json` does the next thing for the user: picking a key inserts it with its value and the cursor inside the value, then offers that value's choices; values come with their labels; `editor.fontFamily` lists the fonts installed, monospace first; `preview.language` lists language codes; `cycleViews` lists view names.

## Read first

- `dev/spec/EDITOR_SPEC.md` §5.4 (fonts), §11 (settings completion), `RENDERING_SPEC.md` §17 (`preview.language`, hyphenation)
- Earlier decisions: **08** (completion from the schema, `@codemirror/autocomplete` shared), **11** (preview prefs), **20** (completion), steps **37**, **38**: `grep "· 08 ·\|· 11 ·\|· 20 ·" dev/notes/decisions/*.md`, and the current phase in `DECISIONS.md`
- Code: `app/src/settings-editor.ts` (+ test), the schema from 38 (labels, sections), `src-tauri/src/settings.rs` (`editor.fontFamily`, `preview.language`, `cycleViews` defs), `src-tauri/src/lib.rs` (command registration)

## Scope

- In:
  - Key pick: inserts `"key": <default>` with the cursor (or selection) on the value: inside the quotes for a string, on the whole value for a number / boolean, inside `[]` for a list. For an enum or boolean, value suggestions open right away (`startCompletion`). A trailing comma is added when another member follows, none otherwise. Keys already in the object are marked (or ranked last), not hidden.
  - Key list: grouped by section (38), the description as `info`, the type / values as `detail`, fuzzy matched on the whole dotted key.
  - Values: enum values with their labels, the default marked; booleans; numbers show their range as detail.
  - `editor.fontFamily`: a Rust command `list_fonts` (cached for the session) returning family names with a monospace flag; monospace and duospace families first, then the rest; picking one writes a valid CSS `font-family` (quoted when it has spaces), keeping the generic fallback (`, monospace`) the default has.
  - `preview.language`: a bundled list of common BCP 47 tags with their names (`fr` French, `de-CH` German (Switzerland)…), the current OS language first; any other tag still accepted.
  - `cycleViews`: view names inside the array, already listed ones left out.
- Out: spell check (backlog, no setting yet), quick pick (41), completion in `keybindings.json` beyond 37's fix.

## Acceptance criteria

- [ ] Picking `theme` then Enter twice gives `"theme": "github-dark"`-style valid JSON with no extra key press; same for a boolean, a number (selected), a list.
- [ ] The font list shows the Mac's monospace fonts first (Menlo, SF Mono, any installed Nerd / iA Writer fonts); a pick applies live after the save.
- [ ] `preview.language` and `cycleViews` suggestions as above.
- [ ] No completion inside comments or after a closed value; 37's quote handling still holds (tests).
- [ ] Main bundle unchanged; listing fonts takes < 100 ms (measured once, `MEASUREMENTS.md` only if it misses).
- [ ] `npm run ci:local` green.

## Tests

- vitest: `settingsCompletions` cases (key insertion shape and cursor, comma rules, enums with labels, fonts ordering from a fake list, languages, views).
- Rust: `list_fonts` returns a non-empty list with a monospace flag on macOS (test skipped elsewhere); monospace detection on known families.

## Owner check

- Add `editor.fontFamily` and pick a font from the list; add `defaultView` and pick a value with the keyboard only.
- The font list has the fonts you expect, monospace ones first (Nerd / iA Writer fonts if installed); a pick applies after `Cmd+S`.
- `preview.language`: the first suggestion is your macOS language.
- The description beside the key list (window wide enough) reads well, in your theme.

## Notes and pitfalls

- Fonts on macOS: Core Text (`CTFontManagerCopyAvailableFontFamilyNames` + the monospace trait) through a small crate already in the tree if any (`objc2` family via Tauri), else a minimal binding; no heavy font crate. Record the choice. "Duospace" fonts (iA Writer Duo) aren't flagged monospace by the OS: a short name list is fine.
- Windows / Linux listing comes with Phase 10 (step 45): return an empty list there, completion falls back to the default.
- `startCompletion` after an `apply` function: use a transaction effect, not a timer.

## Finish

- Spec: E §11 (completion details) if the wording changes; `DECISIONS.md` lines (font API, language list source).
- Complete the **Owner check**; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log, follow-ups, next step 41.
- Commit on `feat/settings`: `feat(settings): completion inserts values, fonts and languages (step 40)`.
