# Archive — PROGRESS.md steps table and log, Phase 9 (as of 2026-12-19)

Verbatim copy, moved out of `PROGRESS.md` at the Phase 9 review gate. Not read at session start.

## Steps

| # | Step | Brief | Status | Date | Commit |
|---|---|---|---|---|---|
| F1 | **Phase 9**: finder backend (no UI); owner checks done | `dev/plan/F1` | done | 2026-12-16 | `feat(files): finder backend (step F1)` |
| F2 | **Phase 9**: finder popup, replaces Quick Open | `dev/plan/F2` | done | 2026-12-16 | `feat(app): finder popup replaces quick open (step F2)` |
| F3 | **Phase 9**: create files from the finder, finish; owner checks done | `dev/plan/F3` | done | 2026-12-16 | `feat(app): create files from the finder (step F3)` |
| F4 | **Phase 9** (owner, gate): `.pomeignore` suggestions, `pome --suggest-ignore` | `dev/plan/F4` | done | 2026-12-19 | `feat(cli): .pomeignore suggestions (step F4)` |

## Log

- 2026-12-19 — Gate 9, owner: a folder's preview lists what its column would (markdown only unless All files), not every file (spec Finder §8).
- 2026-12-19 — Gate 9, owner: setting `finder.showDotFiles` (default off) lists dot files such as `.tmp.md`; dot folders still need `finder.showTrackedDotFolders` (spec Finder §5, §10).
- 2026-12-19 — **F4 owner check done**: results as wanted, default thresholds kept.
- 2026-12-19 — **F4**: `pome --suggest-ignore [folder]` prints the big folders as `.pomeignore` lines (`--paths`, four threshold options), one walk with the finder's rules in `finder/ignore_suggest.rs`, no app started. A folder whose path holds a line break is never suggested (spec §5.2 edited).
- 2026-12-19 — Gate 9, owner: step F4 (suggest big folders for `.pomeignore`) printed by `pome --suggest-ignore`, after an in-editor version was tried and dropped (kept on local branch `backup/f4-in-app`); spec Finder §5.2, brief written.
- 2026-12-19 — Gate 9, owner: `.pomeignore` hides files from pome only, beside `.ignore` (found: `bench/tree.noindex/`, shown by `finder.showGitignored`, filled the 50 000 cap before `dev/`).
- 2026-12-19 — **F3 owner check done** (some items trusted, untested); owner request: `Cmd+P` in the finder goes to the current file's folder, as `Ctrl+G` (`Cmd+P` twice to create beside the current file).
- 2026-12-17 — **Phase 9 gate, owner request**: finder modes Browse / Search switched by `Mod+U`, never by typing a `/`; setting `finder.defaultMode`.
- 2026-12-16 — **F3**: creation (`Mod+Enter`, create row, `Mod+Alt+K N`), `Ctrl+G`, past-query suggestions, guide; E2E `finder-create`, `finder-current`. Fixed an F2 freeze (three keys queued before an answer). Deviation: main bundle +1.1 KB over the phase (vs ≤ 1); E2E `layout-keys` skipped (needs the French layout).
- 2026-12-16 — **F3, part 1** (owner's F2 notes): Dock launch / click opens the last folder used, home root indexed only on a search everywhere; E2E `dock-launch`. Remains: the rest of the brief.
- 2026-12-16 — **F2**: finder popup in `app/src/finder/` takes over `Mod+P`, Quick Open removed; E2E `finder` + `finder-keys`. Screen checks pass, startup unchanged, the possible focus bug not reproduced (→ watch).
- 2026-12-16 — **F1 owner check**: Quick Open E2E and the `finder.extraExtensions` checks pass; home folder measured: search balanced between threads (27 → ~9 ms), `~/Library` limits accepted by the owner.
- 2026-12-16 — **F1**: finder backend in `src-tauri/src/finder/` (rules + three `finder.*` settings, index, watcher, per-root registry, listing, search, recent, preview, three commands); targets of §12 met, Quick Open untouched.
- 2026-12-16 — **Plan**: finder adopted as Phase 9 (F1–F3, owner), Windows / Linux becomes Phase 10 (37–39 keep their numbers); briefs F1–F3 written, prototype copied to `dev/reference/finder/`.
