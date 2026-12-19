# F1 — Finder backend

> Brief for one Claude Code session (may need two). Run with: *"Implement `dev/plan/F1-finder-backend.md`"*.

## Goal

Everything the finder needs in Rust: the listing rules and their three settings, an index per root kept fresh by a watcher, folder listings, fuzzy search, recent files and previews, behind tested commands. No UI: Quick Open stays as it is until F2. This step also answers the two performance risks of the spec (§17) before any UI is built on them.

## Read first

- `dev/spec/FINDER_SPEC.md` §2, §4 (what each mode returns), §5, §8, §10, §12, §15, §17
- `dev/spec/EDITOR_SPEC.md` §4.1 (window root), §4.3 (today's rules), §11 (settings, recent files)
- Earlier decisions: **08** (settings `DEFS`, `state.json`), **23** (window roots), **24** (walk per root, `.txt` left out): `grep "· 08 ·\|· 23 ·\|· 24 ·" dev/notes/decisions/*.md`
- `dev/notes/MEASUREMENTS.md`: the Quick Open row
- Code to extend: `src-tauri/src/quick_open.rs` (per-root registry, walk rules, tests), `windows.rs` (`Windows::root`), `settings.rs` (`DEFS`, `Kind`), `state.rs` (`recent`), `lib.rs` (managed state, release on window close)
- Code to port: `dev/reference/finder/src-tauri/src/finder/` (all but `create.rs`, `recent.rs`; `commands.rs` for the shape only)

## Scope

- In:
  - **Settings** `finder.showGitignored`, `finder.showTrackedDotFolders`, `finder.extraExtensions` in `DEFS`, with schema, defaults and warnings. The last needs a new `Kind`: a list of extensions (no dot, no `/`, compared case-insensitively, duplicates dropped). Applied live: a change rebuilds the indexes in use.
  - **Rules** (`filter`): one value built from the settings and passed to the index, the listings and the watcher. Every row of the §5 table. The listed / text / binary type distinction of §2 and §10.
  - **Tracked dot folders** (`tracked`): `git ls-files`, never run with the setting off.
  - **Index** (`index`): listed and other files, counts per folder, the two caps (50 000 listed: the walk stops; 150 000 others: the walk goes on).
  - **Registry**: one index per root shared by its windows, built at the first query there, dropped with the last window using the root.
  - **Watcher** (`watch`): incremental updates, rebuild on an ignore-file change or a large burst, an event sent only to the windows on that root.
  - **Listing** (`list`): §4.1, with hidden paths typed in full and the "No folder" / "Permission denied" / "outside the workspace" messages.
  - **Search** (`search`): §4.2 with `nucleo-matcher`. **Recent**: §4.3, from `StateStore`, not a file of its own.
  - **Preview** (`preview`): §8, except the create row.
  - **Commands** `finder_query(query, showAll, current)`, `finder_preview(path)`, `finder_status()`, off the main thread. The root is the window's, never an argument. Headings (`@`) and the line suffix are handled by the frontend (F2): Rust receives the query without its suffix.
  - Confirm MPL-2.0 for `nucleo-matcher` (an unmodified dependency of an MIT app) and note it in `DECISIONS.md`.
- Out (don't build): any UI, `file.quickOpen` changes, removing `quick_open.rs` (F2); opening other files externally (F2); the create plan and creation, past queries (F3).

## Acceptance criteria

- [ ] With default settings, the files listed on this repo and on a fixture are exactly those of `quick_open::walk`: a test compares the two.
- [ ] Each rule of §5 is tested in both states of its setting; a settings change is seen by the next query without a restart.
- [ ] `tmp/` (gitignored) isn't listed, and `tmp/` typed in full lists its files; `tmp/plan.md` typed in full returns that file tagged hidden.
- [ ] A symlinked folder is listed and can be browsed and previewed, as today; a symlink loop ends.
- [ ] `tauedit` ranks `notes/projects/tauri-editor.md` above `notes/tau/editorial.md`.
- [ ] A file created, deleted or renamed under the root is in (or out of) the index, with folder counts right, within about a second.
- [ ] Two roots: each window gets its own files and only its own change events; closing the last window on a root drops its index and watcher.
- [ ] Measured and in `MEASUREMENTS.md`: first rows on a root never indexed, query time at 50 000 listed files and at both caps, index time and memory on the home folder and on `bench/tree.noindex`, CPU during a `cargo build` in the root. Targets of §12, or the fallback of §17 applied and recorded.
- [ ] Quick Open unchanged (`npm run e2e -- quick-open`); startup does no walk and starts no watcher.
- [ ] `npm run ci:local` green.

## Tests

Rust, on temp folders: the backend list of spec §14 → Tests, minus creation. Port the prototype's tests with the modules, adapted to pome's rules. The measurements run from an `#[ignore]` test or an example in release mode, so they can be repeated.

## Owner check

Nothing to try in the app. Read the numbers in `dev/notes/MEASUREMENTS.md` if you like. Two checks Claude couldn't do (both need you at the screen):

- [ ] Quick Open unchanged, screen unlocked: `npm run e2e -- quick-open` (the release `.app` is built).
- [ ] The whole home folder: `FINDER_BENCH_ROOT=$HOME FINDER_BENCH_WATCH=30 cargo test --release -p pome finder::bench::a_real -- --ignored --nocapture`. macOS asks the terminal for access to protected folders; the walk waits for each answer (allow or refuse), so run it twice and keep the second run. Worry if indexing takes minutes or the watched CPU is above a few %: the fallbacks are in `FINDER_SPEC.md` §17.

## Notes and pitfalls

- **Symlinks**: the prototype's `resolve_inside` refuses any symlink leaving the root, and `list.rs` / `watch.rs` skip symlinks. pome follows them when reading and refuses them only when creating (§12). Split the check in two: lexical for reading, resolved for creating (F3).
- **Query syntax**: the prototype uses `Pattern::parse`, where `!`, `^`, `$` and `'` are operators. The spec only gives spaces a meaning (§4.2): build the pattern from plain fuzzy atoms, so a file named `!todo.md` can be found.
- **Match positions** are `char` indices in Rust, UTF-16 units in the frontend: pick one for the wire format and test it with `Été.md` and an emoji in a name.
- **`.gitignore`** is honoured by default here, not in the prototype: the watcher must also rebuild on `.gitignore` changes, and the one-level listing must see the ignore files of parent folders.
- The prototype's `tracked` cache is a process-wide `static`: several roots share it, so check it's keyed by repository and refreshed for each.
- Don't hold the index lock during disk reads (a slow network folder would block the walk and other windows).
- The home folder: macOS asks for permission on Documents, Desktop and others at the first walk, as Quick Open does today. Don't add prompts.

## Finish

- `EDITOR_SPEC.md` §11: the three settings. Other spec edits come with F2 and F3. Technical choices → `DECISIONS.md`.
- Numbers → `MEASUREMENTS.md`, raw rows in `dev/archive/measurements-history.md`.
- Update `dev/PROGRESS.md`: status, log, follow-ups, next step F2.
- Commit: `feat(files): finder backend (step F1)`.
