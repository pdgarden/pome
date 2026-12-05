# NN — Title

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/NN-….md`"*.

## Goal

One paragraph: what exists at the end of this step that didn't before, and why now.

## Read first

- `dev/spec/EDITOR_SPEC.md` §… / `dev/spec/RENDERING_SPEC.md` §… (only the sections listed; the rest is context)
- Earlier decisions this step builds on, **by step number** (e.g. `dev/notes/decisions/` 04, 11–14): only those entries are read. Decisions win over the plan
- `dev/notes/MEASUREMENTS.md` summary table (if the step has a performance target)
- Code from earlier steps that this one extends: …

## Scope

- In: …
- Out (later steps / backlog, don't build): …

## Acceptance criteria

- [ ] …
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` clean.

## Tests

What to add, at which level (Rust unit, snapshot, property, vitest on `EditorState`).

## Owner check

What the owner tries in the running app. Written here when the brief is written; at the end of the step Claude adds anything it could not check itself. `dev/PROGRESS.md` only links to this section.

## Notes and pitfalls

Known traps, API choices to make and record.

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `dev/notes/DECISIONS.md` (why, link). Technical choice → `dev/notes/DECISIONS.md` only.
- Numbers → the `dev/notes/MEASUREMENTS.md` table (in place) + raw rows in `dev/archive/measurements-history.md`.
- Complete the **Owner check** section above with what wasn't checked.
- Update `dev/PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step.
- Commit (Conventional Commits, `AGENTS.md` → Git conventions): `type(scope): <title> (step NN)`, e.g. `feat(editor): insert picker (step 27)`.
