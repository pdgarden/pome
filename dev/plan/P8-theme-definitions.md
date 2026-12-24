# P8 — One definition per color theme

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/P8-theme-definitions.md`"*.

## Goal

Solarized is written by hand in six places (shell, Rich, preview, highlight.js, Mermaid, the theme list). After this step a theme is one definition, from which all of them come, so that P9 only adds colors. **Nothing changes on screen.**

## Read first

- `dev/spec/EDITOR_SPEC.md` §10 (Theme); `dev/spec/RENDERING_SPEC.md` §3
- Earlier decisions: **26** (Solarized), **P2** (one list): `grep "· 26 ·\|· P2 ·" dev/notes/decisions/*.md`
- Code: `app/src/theme.ts`, `app/src/shell.css`, `app/src/rich/rich.css`, `app/preview/css/`, `app/preview/theme.ts`, `app/preview/mermaid.ts`, `app/preview/mermaid-engine.ts`, `scripts/gen-hljs.mjs`

## Scope

- In:
  - The theme list as data (id, label, family, appearance, command id): no more `name.split('-')`, so an id can be `catppuccin-latte`.
  - One color definition per theme, and stylesheets generated from it (shell, Rich, preview with highlight.js), committed, with a test that fails when they are stale. Mermaid reads the same definition.
  - GitHub stays the stylesheets' default (`github-markdown.css`, `hljs-github.css`, the media rules `system` relies on). Its highlight.js rules apply to the GitHub family only, not to "all but Solarized".
- Out: new themes (P9), picker and commands (P10), user theme files (backlog).

## Acceptance criteria

- [ ] Visual baselines unchanged, none regenerated.
- [ ] No color of a theme other than GitHub outside its definition and the generated files.
- [ ] No color data in the main JS bundle.
- [ ] `npm run ci:local -- --visual` green.

## Tests

- vitest: generated files up to date; every theme resolves to its family and appearance; the contrast tests read the definitions.

## Owner check

Nothing to see: GitHub and Solarized look as before.

## Finish

- Technical choices → `dev/notes/DECISIONS.md`; `AGENTS.md` (command to regenerate). `dev/PROGRESS.md`. Commit: `refactor(app): one definition per color theme (step P8)`. Don't push.
