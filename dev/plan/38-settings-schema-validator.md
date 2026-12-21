# 38 — Schema as the single description, frontend validator

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/38-settings-schema-validator.md`"*.

## Goal

The settings schema becomes the one description every settings feature reads: each setting gets a **section** and its enum values get **labels**, next to the ranges that already exist. A **frontend validator** reads the schema and gives the same answer as Rust for every value (type, enum, range, unknown key, syntax), with positions in the text. Steps 39–43 all use it; nothing visible changes yet.

## Read first

- `dev/spec/EDITOR_SPEC.md` §11 (settings: sections, validation)
- Earlier decisions: **08** (`DEFS`, validation rules, JSONC by hand), **21** (`Kind::Columns`), **27** (`Kind::Trigger`), **36** / **gate G1** (`Kind::Views`), **F1** (`Kind::Extensions`): `grep "· 08 ·\|· 21 ·\|· 27 ·" dev/notes/decisions/*.md`, and the current phase in `DECISIONS.md`
- Code: `src-tauri/src/settings.rs` (`Kind`, `Def`, `DEFS`, `accepts`, `expected`, `schema`, `parse`, `flatten`), `src-tauri/src/jsonc.rs`, `app/src/settings-editor.ts` (`SettingsSchema`), `app/src/settings.ts`

## Scope

- In:
  - Rust: `Def` gains `section` (`general`, `editor`, `files`, `preview`, `sync`, `rich`, `zen`, `finder`, `debug`: one per key prefix, root keys like `theme` / `defaultView` / `tabBar` / `cycleViews` under `general`) and, for enums, one short label per value. The schema writes them as `"section"` (pome's own keyword, ignored by other editors) and `"enumDescriptions"` (VS Code's, so other editors show them too). The `expected()` text is also written (`"x-expected"`, or a name you choose), so both sides word errors the same way.
  - The section order is fixed in one list in Rust (`SECTIONS`, with a title each) and written into the schema, so later steps group without a second list.
  - `app/src/settings-validate.ts` (lazy, in the settings chunk): `validate(text, schema) → Problem[]` with `{ from, to, severity, message }`. It strips comments / trailing commas as `jsonc.rs` does, accepts nested objects (`"preview": { "toc": false }`) as Rust flattens them, and reports: syntax error (one, at its position), unknown key (warning), wrong type / enum / range / pattern / list items (error, message from the schema's expected text). Values take the key's default, as Rust does.
  - **One set of cases for both sides**: a JSON fixture (e.g. `src-tauri/tests/settings-cases.json`: text → expected keys and messages) run by `cargo test` and by vitest, so the two validators can't drift.
- Out (later steps, don't build): squiggles and hover (39), completion changes (40), the quick pick (41), the default settings tab (42).

## Acceptance criteria

- [ ] Every `DEFS` entry has a section; every enum value has a label; `schema_lists_every_setting` checks both.
- [ ] Rust and the frontend give the same verdict and message on every fixture case (at least one per `Kind`, nested objects, comments, trailing commas, a syntax error, an unknown key, `$schema`).
- [ ] Problems carry positions that point at the key (unknown) or the value (wrong).
- [ ] Main bundle unchanged (the validator is in the lazy settings chunk); `settings.schema.json` written next to the file still validates in another editor.
- [ ] `npm run ci:local` green.

## Tests

- Rust: the fixture, sections and labels present, schema shape.
- vitest: the same fixture through `validate`, plus positions on multi-line files and nested objects.

## Owner check

Nothing visible: optionally open `settings.schema.json` in VS Code next to a `settings.json` and hover an enum value (labels shown).

## Notes and pitfalls

- Numbers: Rust's `as_f64` accepts `14.0` and `14`; `editor.rulers` items must be integers (`fract() == 0`): match it exactly.
- `Text` refuses empty or blank strings; `Trigger` accepts `""`. Both are strings in the schema: the validator must not guess from `type` alone. Give each `Kind` a schema form the validator can read (`pattern`, `minLength`, `uniqueItems`, `minItems`), or a `"x-kind"` keyword: record the choice.
- A key given twice: decide what Rust does (last wins?) and match it.
- Keep `settings.ts` as the typed mirror; don't move defaults to the frontend.

## Finish

- Spec: E §11 (sections, labels) if the wording changes; one `DECISIONS.md` line per choice (schema keywords, fixture).
- Update `dev/PROGRESS.md`: status, log, follow-ups, next step 39.
- Commit on `feat/settings`: `feat(settings): schema sections, labels and a frontend validator (step 38)`.
