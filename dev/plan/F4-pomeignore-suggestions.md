# F4 — `.pomeignore` suggestions on the command line

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/F4-pomeignore-suggestions.md`"*.

## Goal

Owner request at the Phase 9 gate (2026-12-19): writing a `.pomeignore` shouldn't be guesswork. `pome --suggest-ignore [folder]` prints the folders holding the most listed files, each as the `.pomeignore` line that hides it, and exits: the owner does what they want with the text (paste, pipe, `grep`). Nothing in the app's UI. A first version in the editor buffer (two commands, toasts) was tried and dropped by the owner; it is kept on the local branch `backup/f4-in-app` (its algorithm and tests are reused).

## Read first

- `dev/spec/FINDER_SPEC.md` §5 (rules, `.pomeignore`), §5.1 (index, caps), **§5.2** (this step), §16 decision 14
- `dev/spec/EDITOR_SPEC.md` §3 (command line)
- Earlier decisions: **F1** (index, rules), gate 9 line of 2026-12-19 on `.pomeignore` (`dev/notes/DECISIONS.md`)
- Code: `src-tauri/src/cli.rs` (`parse`, `USAGE`), `src-tauri/src/lib.rs` (`command_line`), `src-tauri/src/finder/index.rs` (`walk`, per-folder counts, caps), `src-tauri/src/finder/filter.rs` (`Rules::from_settings`), `src-tauri/src/settings.rs` (`load`, `dir`); `git show backup/f4-in-app:src-tauri/src/finder/ignore_suggest.rs`

## Scope

- In:
  - Rust, `src-tauri/src/finder/ignore_suggest.rs`: pure `suggest(counts, total, thresholds)` (§5.2 rules 1–4, from the backup without the recent hint and the "left out" folders), `pattern(path)`, a synchronous `report(root, rules, thresholds)` (one walk through `index::walk` into an `Index`, as `testutil::indexed`), the text of stdout and stderr.
  - CLI: `--suggest-ignore [folder]` with `--paths`, `--min-files`, `--min-percent`, `--narrow`, `--limit` in `cli.rs` (`Action::SuggestIgnore`); run in `command_line` before any forwarding or Tauri start. Rules from the user's `settings.json` (`finder.*`), read without Tauri (`dirs::config_dir()`, the path Tauri uses).
  - Docs: `USAGE`, `docs/guide.md` (command line, `.pomeignore` paragraph), E §3.
- Out (don't build): anything in the app's UI (command, menu, toast), writing the file, a "Hide folder" action on a finder row, asking the running app for its index, the recent-files hint, a global ignore file, Windows console output (release builds have no console: Phase 10).

## Acceptance criteria

- [x] `pome --suggest-ignore` in a folder prints one aligned line per suggestion (pattern, files, share) and a summary on stderr; `--paths` prints the patterns only; never opens a window, never starts or contacts the app.
- [x] The thresholds default to 20 files, 5 %, 75 %, 10 folders; each flag changes one; bad values and flags without `--suggest-ignore` are usage errors (exit 2); a missing folder or a file exits 1.
- [x] Folders hidden by any ignore file, `.pomeignore` included, are never suggested; `finder.*` settings apply.
- [x] Walk stopped at its cap: stderr says counts are partial.
- [x] `npm run ci:local` green.

## Tests

- Rust, `suggest` on synthetic count trees (from the backup): threshold both sides of 20 and 5 %; chain of narrowings; 50 / 50 children nested; siblings by narrowed count; limit; custom thresholds.
- Rust, `pattern`: every line compiled with the `ignore` crate's gitignore builder hides exactly its folder (`*`, `[`, `!`, `#`, spaces, trailing space, non-ASCII) (from the backup).
- Rust, `report` on a temp root: the output for a known tree; a `.pomeignore` there hides a folder from the report; `--paths` output.
- Rust, `cli::parse`: the flag, its options, defaults, errors.

## Owner check

- In a big real root (`~/work`): `pome --suggest-ignore`. Are these the folders you would hide? Change a threshold with its flag until it reads right; tell which defaults to change.
- `pome --suggest-ignore --paths >> .pomeignore` (or a line pasted by hand) in a repo: the finder no longer lists that folder; a new run doesn't suggest it.
- `pome --suggest-ignore some/folder`, `pome --suggest-ignore --help`, a typo in a flag.

Checked by Claude (2026-12-19): Rust tests (rules, thresholds as options, escaping against the `ignore` crate, a report on a temp folder before and after a `.pomeignore` line, CLI parsing); the debug binary on this repo (`/dev/` 86, `/dev/plan/` 45, `/crates/pome-render/` 38, its `tests/corpus/` 20; `bench/tree.noindex/`, hidden by `.pomeignore`, not listed) and on `~/work` (10 folders down to depth 6, 2.4 s); exit codes 1 and 2. **Not checked**: the installed `pome` command from the release `.app` (the three items above are the owner's).

**Owner check done** (2026-12-19): happy with the results, defaults kept.

## Notes and pitfalls

- The counts are of **listed** files, so `finder.extraExtensions` changes them; the summary says "listed files".
- Escaping: test against the `ignore` crate rather than reasoning about git's rules. A leading `!` or `#` needs `\`; spaces need `\ `.
- The installed `pome` command is a shell script running the binary: stdout reaches the terminal. Exit before `logs::init` writes anything noisy? (it logs to a file only: fine.)
- The home folder walks `~/Library` too (§5.1 follow-up): slow, capped; the summary's warning covers it.

## Finish

- Spec: §5.2 adjusted to what was built + one line in `dev/notes/DECISIONS.md` per deviation.
- Complete the **Owner check**; rebuild the release `.app`.
- Update `dev/PROGRESS.md`: status, log, follow-ups, next step: **review gate Phase 9** (resumed).
- Commit: `feat(cli): .pomeignore suggestions (step F4)`.
