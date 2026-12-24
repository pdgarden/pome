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
| `dev/notes/decisions/phase-9.md` | gate 8.5, F1–F4, gate 0.4 |
| `dev/notes/decisions/phase-9.5.md` | 37–44, gate 0.5 |

## Current phase (Phase 9.6)

- 2026-12-23 · planning · polish phase P4–P7 (→ `0.6.0`) before Windows / Linux; the badge fix waits for it, no `0.5.1` · owner
- 2026-12-23 · planning · outline panel for Editor and Rich, no minimap in Rich · Rich draws only the visible lines, a minimap needs its own drawing; owner · backlog
