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

## Current phase (Phase 9)

- 2026-12-12 · gate 8.5 · Release notes: `scripts/release.mjs notes` makes a section's relative links absolute at the tag (`…/blob/vX.Y.Z/docs/…`) · they broke on the Release page (fixed by hand for 0.1.0, 0.2.0)
- 2026-12-16 · plan · Finder (backlog, gate 5) becomes Phase 9 (F1–F3), Windows / Linux Phase 10 (37–39 kept, so references hold) · owner wants it first; the per-platform pass then covers it once · `FINDER_SPEC.md` §16
- 2026-12-16 · plan · Finder: typing after `Mod+P` filters the root folder (everywhere = `Ctrl+U` first), proposals 6–10 accepted · owner · `FINDER_SPEC.md` §16
- 2026-12-16 · plan · Phase 9 on one feature branch, merged by one PR at the gate · owner: `main` never holds a half-built finder · `AGENTS.md`
- 2026-12-16 · F1 · `nucleo-matcher` 0.3 (MPL-2.0) confirmed for an MIT app: used unmodified, the copyleft stays on its own files, and Tauri already brings MPL-2.0 crates · Finder §12
- 2026-12-16 · F1 · Without its `unicode-segmentation` feature (match positions would count graphemes); matches go to the frontend as merged `[start, end)` ranges in UTF-16 units
- 2026-12-16 · F1 · Every partial walk (one folder, a moved-in folder, the watcher's checks) starts at the root and goes straight to its folder · same ignore files, symlink loops and hidden parents as the full walk
- 2026-12-16 · F1 · One thread per root owns the watcher and every index change; a rebuild keeps the old index until the new one is ready, new settings empty it at once
- 2026-12-16 · F1 · `git ls-files` cached per root, not per process: each root has to see the change; a repository around the root is checked by its index time at each query
- 2026-12-16 · F1 · Once the walk stopped at 50 000, a folder with nothing found is shown without a count · it may hold files never reached · Finder §4.1
- 2026-12-16 · F1 · `finder-changed` is also sent when a listed file is only written · the popup's previews would be stale · F2 listens on its own window (a global listener hears every window's)
- 2026-12-16 · F1 · Search threads take blocks of 1 000 files instead of one equal share each · the walk leaves long runs of listed files (home folder: half of them in the last share), one thread did most of the work
- 2026-12-16 · F1 · `~/Library` stays indexed from the home folder, and the watcher keeps checking a change by listing its folder · owner declined both fixes; §5 stays "what Quick Open lists", one set of rules for index and watcher · Finder §5, §17
- 2026-12-16 · F2 · Finder keys go to its handler first in the window's capture listener (and `previewKey`), then the dispatcher; a pending chord is cancelled at opening · one place covers `keybindings.json` and the menus · Finder §9
- 2026-12-16 · F2 · Keys typed while the code loads, or while an action waits for the current query's rows, are queued and replayed · none reaches the document or acts on old rows · Finder §9
- 2026-12-16 · F2 · "The OS would run it" (`external.rs`): execute bit, or a list of types for every OS, incl. `.url` / `.lnk`, `.sh`, `.py`, `.jar`; a link by its name and its target; unknown permissions = reveal · Finder §7
- 2026-12-16 · F2 · Names with decomposed accents match through an accent-less copy of the word, only for them · nucleo matches one character at a time; no normalization crate added · Finder §4.2
- 2026-12-16 · F2 · A typed folder takes its on-disk spelling (`Notes/` → `notes/`) · index counts and the selected parent row compare paths as strings · Finder §4.1
- 2026-12-16 · F2 · New command `finder_path`: the path to open a row with is the open tab's own spelling · the root is canonical, a file opened through a symlink would get a second tab · Finder §12
- 2026-12-16 · F2 · Browsing drops the line suffix; `:42` alone has no preview · the suffix belongs to the file typed; the preview starts at the top of the file anyway · Finder §4
- 2026-12-16 · F2 · Long folder paths are cut before their last folder, in CSS · no text measuring per row; the last folder tells files apart best · Finder §11
- 2026-12-16 · F3 · A Dock launch opens the last folder used with its tabs, home only as the fallback · owner: it indexed all of home at each launch · E §3
- 2026-12-16 · F3 · Home is skipped when picking that folder, and at quit the focused window's folder counts as last · a fallback to home would stick; windows close in any order · E §3
- 2026-12-16 · F3 · A root holding the home folder is indexed and watched only from the first Fuzzy search · browsing and recent files read the disk; ~20 s CPU and a busy watcher otherwise · Finder §5.1
- 2026-12-16 · F3 · `Ctrl+G` / `file.goToCurrentFolder`: the finder goes to the active file's folder, the root changes only if the file is outside it · owner request; a root per folder would narrow the search · Finder §4.4
- 2026-12-16 · F3 · The create row isn't selected while a Fuzzy search still indexes; a refresh moves the selection to a file found unless the row was chosen · `Enter` would create what is about to be found · Finder §6
- 2026-12-16 · F3 · `finder_create` adds the file to the index itself (if the rules show it), the one exception to "one thread makes every change" · at once, not after the watcher's 0.2 s; a build in progress gets the watcher's event after · Finder §6
- 2026-12-16 · F3 · Folders are created one by one and removed if the creation fails · a name too long would leave its folders behind · Finder §6
- 2026-12-16 · F3 · A queued key is replayed past the queue check (F2 bug: three keys or more typed before an answer went round forever and froze the window) · Finder §9
- 2026-12-17 · gate 9 · The finder's mode is chosen (`Mod+U`, `finder.defaultMode`), not read from the query · owner: a `/` typed in a search turned it into browsing, a part of a path couldn't be searched · Finder §4, §16
- 2026-12-17 · gate 9 · No suggestion on a folder reached by browsing · the root is now an empty query, so past paths match every folder: `→` would accept one instead of going on · Finder §9.2
- 2026-12-19 · gate 9 · `Cmd+P` in the finder goes to the current file's folder, as `Ctrl+G` (was: select the query, which `Cmd+A` does) · owner: `Cmd+P` twice to create a file beside the current one · Finder §4.4, §9
- 2026-12-19 · gate 9 · `.pomeignore` read beside `.ignore` (`ignore` crate custom ignore file, wins over `.ignore` / `.gitignore`) · owner: hide a folder from pome only; `.ignore` also hides it from ripgrep, fd · Finder §5, §5.1
- 2026-12-19 · gate 9 · Step F4: `.pomeignore` suggestions printed by `pome --suggest-ignore` (stdout, thresholds as options), nothing in the UI; an in-editor version was built, then dropped by the owner (branch `backup/f4-in-app`) · owner: plain text to use as they want · Finder §5.2, §16, E §3
- 2026-12-19 · gate 9 · `finder.showDotFiles` (default off) lists dot files; dot folders still follow `finder.showTrackedDotFolders` (walker `hidden(false)` as soon as either is on, the entry filter decides) · owner: a `.tmp.md` at the root could not be listed · Finder §5, §10
- 2026-12-19 · gate 9 · A folder's preview lists what its column would (markdown only unless All files), not every file; toggling All files drops the cached previews · owner: the preview showed files the folder's column hides, under a markdown-only count · Finder §8
