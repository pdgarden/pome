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

## Current phase (Phase 8.5)

- 2026-12-11 · P2 briefs · Theme list = `system` (default, GitHub light / dark following the OS) + `github-light` / `github-dark` / `solarized-light` / `solarized-dark`; no chosen pair for `system` · owner's choice (simplest list, clean migration) · E §10, §11 (edited in P2)
- 2026-12-11 · P2 briefs · Theme toggles: status bar item opens a menu of the list (as the view switcher), `d` / `Mod+Alt+K T` cycle through the list · owner's choice · E §10, `RENDERING_SPEC.md` §16 (edited in P2)
- 2026-12-11 · P1 briefs · Window bar items named by the window's root folder (disambiguated like tab labels), in opening order; it replaces the root item and `⧉ n windows` · owner's choice · E §4.1, §10 (edited in P1)
- 2026-12-11 · P2 briefs · Emoji popup inserts the shortcode (`:tada:`), not the glyph · drawn by the render, Rich and GitHub; the file stays ASCII · E §5.3 (edited in P2)
- 2026-12-11 · P1 briefs · Window bar overflow: items shrink (ellipsis, ~8 characters min), then a window of items around the current one with `‹ n` / `n ›` counts opening Switch Window…; at most ~⅓ of the status bar · the current window always visible, right-side items keep their room · E §10 (edited in P1)
