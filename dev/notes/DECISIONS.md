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

## Current phase (gate 0.1 → Phase 8)

- 2026-12-07 · plan · Rich view (backlog, gate 5) becomes Phase 8, Windows / Linux Phase 9 · owner uses macOS daily; Phase 9's per-engine CI / baselines then cover Rich in one pass · `RICH_SPEC.md` §13
- 2026-12-07 · plan · Rich = CodeMirror decorations / widgets over the markdown source, not a block editor (ProseMirror / Tiptap) · no reformatting, shared undo / commands / state with the Editor · `RICH_SPEC.md` §2
- 2026-12-07 · plan · Rich built on `main` behind `rich.enabled` (off until its gate), not on a long-lived branch · `main` stays releasable for 0.1.x, no big merge, owner can use it daily · `RICH_SPEC.md` §3
- 2026-12-08 · plan · Superseded: Phase 8 on one local branch `feat/rich-view` (commit per step, `npm run ci:local` before each, one non-squashed PR at the gate), still behind `rich.enabled` · owner: PR + CI per step slows the phase · `RICH_SPEC.md` §3, `AGENTS.md`
