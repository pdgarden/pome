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
