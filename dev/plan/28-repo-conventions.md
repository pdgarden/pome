# 28 — Repo layout, conventions, GitHub

> Brief for one Claude Code session. Run with: *"Implement `plan/28-repo-conventions.md`"*.

## Goal

The project moves to a public GitHub repo with a clean root: product files at the top, everything the agent workflow uses under `dev/`, `docs/` freed for user documentation (31). Git conventions (branches, commit messages, versions) are written down once, so Phase 7 and later work follow them. First step of Phase 7 (macOS v1, owner's choice at gate 6).

## Read first

- `PROGRESS.md` ("Sources of truth", "Procedure for each session", size rules), `PLAN.md` (principles), `CLAUDE.md`
- `EDITOR_SPEC.md` §16 (planning): only where it names process files
- Code: `.gitignore`, `.prettierignore`, `eslint.config.js`, `package.json`, `Cargo.toml` (anything that globs or ignores the moved paths)

## Scope

- In:
  - **Move** (with `git mv`, history kept):

    ```
    CLAUDE.md            → AGENTS.md (content), CLAUDE.md = one line `@AGENTS.md` (Claude Code reads CLAUDE.md; other agents read AGENTS.md)
    PROGRESS.md, PLAN.md → dev/
    EDITOR_SPEC.md, RENDERING_SPEC.md → dev/spec/
    plan/                → dev/plan/
    docs/DECISIONS.md, docs/decisions/, docs/MEASUREMENTS.md, docs/FEEDBACK.md, docs/LINUX_VM.md → dev/notes/
    docs/archive/        → dev/archive/
    ```

    Remove the empty `forward/` and `plan/images/`. `docs/` is left empty (or absent) until 31.
  - **Update every live reference** to the new paths: `AGENTS.md`, `dev/PROGRESS.md`, `dev/PLAN.md`, `dev/notes/DECISIONS.md` (file table, grep hints), `README.md`, `dev/plan/_TEMPLATE.md`, briefs 29–31, the specs' cross-links, tool configs (prettier / eslint ignores, `bench/` scripts writing to `MEASUREMENTS.md` if any). Frozen briefs 01–27 and `dev/archive/` keep their old paths (frozen; add one line at the top of `dev/plan/` README or the template saying old briefs use pre-28 paths).
  - **Git conventions**, a short section in `AGENTS.md` (≤ ~25 lines):
    - Trunk-based: `main` is always green and releasable; work on short-lived branches `feat/…`, `fix/…`, `docs/…`, `chore/…` merged by PR (squash), so CI (29) runs before `main`. Tiny doc / status fixes may go straight to `main`.
    - **Conventional Commits**: `type(scope): summary` with types `feat fix perf refactor docs test build ci chore`, scopes like `editor`, `preview`, `render`, `files`, `cli`, `app`; `!` / `BREAKING CHANGE:` for breaking changes (settings / keybindings format). Step commits become e.g. `feat(editor): insert picker (step 27)` instead of `step 27: …`; update the procedure in `dev/PROGRESS.md` and the template's **Finish**.
    - **Versions**: SemVer, `0.x` until v1; release candidates as tags `vX.Y.Z-rc.N` (no release branches); the release itself is defined in 31.
  - **Public repo hygiene**: `LICENSE` (MIT, matching `Cargo.toml`; add `"license": "MIT"` to `package.json`), no absolute home paths in tracked files (`PLAN.md` mentions mdv's local source path: reword as "the mdv viewer"), `.gitignore` covers `.claude/settings.local.json`, `target/`, `dist/`, `bench/` generated files.
  - **README** for GitHub visitors: one-line pitch, status ("macOS, pre-1.0"), a screenshot (`assets/`, taken from the release app), build instructions, links to `dev/` for contributors / agents. Short; install instructions come in 31.
  - **GitHub repo, first thing in the session**: check `gh auth status` shows the account `pdgarden` (in this folder `gh` uses the owner's personal config; if it shows another account, stop and ask). Then `gh repo create pdgarden/pome --public --description "…"` (empty: no README / license / .gitignore) and `git remote add origin git@github-pdgarden:pdgarden/pome.git` (SSH alias of the personal account).
  - **Push**, last thing in the session: `git push -u origin main`, only after the owner has OK'd what will be pushed.
- Out (later steps, don't build): CI (29), issue / PR templates (29 if wanted), release workflow and changelog (31), user docs (31).

## Acceptance criteria

- [ ] Root holds only product / tool files plus `README.md`, `LICENSE`, `AGENTS.md`, `CLAUDE.md`, `dev/`.
- [ ] A fresh session started with *"Read `dev/PROGRESS.md` and do the next step"* finds every file it is told to read (grep the live files for old paths: none left outside frozen briefs and the archive).
- [ ] `CLAUDE.md` imports `AGENTS.md`; Claude Code shows the project instructions at session start.
- [ ] Git conventions section in `AGENTS.md`; procedure and template use Conventional Commits.
- [ ] `git grep -n "/Users/\|~/work"` (and the mdv source repo name) finds nothing outside test corpora.
- [ ] Repo pushed; README renders on GitHub with the screenshot.
- [ ] `cargo test --workspace` and `npm test` green, clippy / typecheck / lint clean (prettier may need the new paths in its ignore list).

## Tests

None new; the full suite must still pass after the move (configs that point at moved files).

## Owner check

- OK the push when Claude shows what will be pushed.
- Open the repo page: README, screenshot, `LICENSE`, `dev/` layout.
- Start a new Claude Code session with *"Read `dev/PROGRESS.md` and do the next step"*: it should land on step 29 without confusion.
- Not checked by Claude: how GitHub renders the README / screenshot (checked after the push if pushed in-session); that Claude Code shows `AGENTS.md` content through the `@AGENTS.md` import (a new session does).
- Kept on purpose: the test corpus `90-readme-mdv.md` (mdv's own README) still names mdv's source repo in an example path; say if it should be reworded before the push.

## Notes and pitfalls

- Use `git mv` in one commit for the moves and a second for the reference updates, so `git log --follow` keeps working.
- The auto-memory of Claude Code is keyed by the folder path, not by file names: unaffected.
- Don't edit frozen briefs or the archive for paths.

## Finish

- Technical choices (layout, `AGENTS.md`, conventions) → one line each in `dev/notes/DECISIONS.md`.
- Complete the **Owner check** section above with what wasn't checked.
- Update `dev/PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step (29).
- Commit: `chore: repo layout, conventions (step 28)`.
