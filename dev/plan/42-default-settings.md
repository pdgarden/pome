# 42 — "Preferences: Open Default Settings"

> Brief for one Claude Code session (half). Run with: *"Implement `dev/plan/42-default-settings.md`"*.

## Goal

A read-only tab, generated from the schema, shows every setting grouped by section with its description and default, always up to date. It replaces the one-time template that wrote every setting commented out into a new `settings.json` and went stale with each release.

## Read first

- `dev/spec/EDITOR_SPEC.md` §6 (views, Split), §11 (settings: default settings, new file), §14 (document sources)
- Earlier decisions: **08** (template), **22** (settings as a tab, Editor view for JSON), **P2** (old template comments removed by the migration), step **38**: `grep "· 08 ·\|· 22 ·\|· P2 ·" dev/notes/decisions/*.md`, and the current phase in `DECISIONS.md`
- Code: `src-tauri/src/settings.rs` (`template`, `schema`, `SECTIONS`), `src-tauri/src/app_commands.rs` (`prepare_files`, `open_settings`), `app/src/main.ts` (`openSettings`, how a read-only tab is made: "Open disk version" in §4.4, invalid encodings in §4.2), `app/src/layout.ts` / pane tree

## Scope

- In:
  - Command `settings.openDefaults`, "Preferences: Open Default Settings", palette + app menu.
  - Content (Rust, `settings::defaults_document()`): JSON with comments, one block per section (`// ── Editor ──`), each setting as its description in `//` lines (wrapped at ~80), enum values with labels, range, then `"key": default,`. Valid JSONC: it parses to the defaults (test).
  - A read-only, untitled-like tab named `Default Settings`, JSON language with 39's hover and 40's nothing (read-only: no completion); reopening focuses it. Not saved, not in recent files or per-file state, not restored by a folder.
  - "Next to `settings.json`": if the pane tree can show two documents side by side cheaply, the command opens it beside the settings tab; otherwise a tab after it, and note the choice. Don't build a general two-document split for this.
  - A new `settings.json` is created with the `$schema` line and a comment pointing at "Preferences: Open Default Settings" and "Change Setting…", instead of every setting commented out. Existing files are left alone.
- Out: Show Modified / Reset (43).

## Acceptance criteria

- [ ] The tab lists every setting, grouped in schema order, read-only (typing does nothing, no dirty dot), searchable with `Mod+F`, foldable by section if folding applies to JSON.
- [ ] The text parses to exactly `settings::defaults()` (Rust test).
- [ ] A fresh `HOME`: `Mod+,` creates the short file; the old template text no longer exists in the code (`template_parses_to_defaults` adapted).
- [ ] `npm run ci:local` green; E2E scenarios that relied on the template updated.

## Tests

- Rust: document parses to the defaults, every key once, sections in order, descriptions wrapped.
- vitest: the read-only tab (no edits, not dirty, not recorded in state).

## Owner check

- Open Default Settings (palette or pome menu); find a setting you didn't know about; hover it.
- It opens as a tab after `settings.json`, not side by side (a window has one editor). Fine for you, e.g. when copying a line from it?
- Fold a section from the gutter; `Cmd+F` for a word of a description.
- The text reads well in your theme: descriptions, values with their labels, ranges.

## Notes and pitfalls

- Descriptions contain back quotes and may contain `*/`: use `//` comments only.
- The P2 migration recognizes the old template's comment lines: keep that code (old files still exist).

## Finish

- Spec: E §11 if the wording changes; `DECISIONS.md` lines (side by side or tab, new file content).
- Update `dev/PROGRESS.md`: status, log, follow-ups, next step 43.
- Commit on `feat/settings`: `feat(settings): default settings tab, short new settings file (step 42)`.
