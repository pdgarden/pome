# Archive — PLAN.md step table, Phase 9

Verbatim copy, moved out of `PLAN.md` once the phase was done (F4 row added at the gate).

### Phase 9 — Finder (`FINDER_SPEC.md`) → `0.4.0`

One popup to find, browse, preview, open and create files; replaces Quick Open. The app works after each step. Spec sections below are `FINDER_SPEC.md`'s.

| # | Step | Spec | Size |
|---|---|---|---|
| F1 | **Backend**: listing rules, index, watcher, per-root registry, search, recent, preview; the three `finder.*` settings. No UI, Quick Open untouched | §4–5, §8, §10, §12 | L |
| F2 | → F1 **Popup**: four modes, columns, preview, keys before the dispatcher, opening, root change, All files. Takes over `file.quickOpen`; Quick Open removed | §3–4, §7–9, §11 | L |
| F3 | → F2 **Create and finish**: creation, `file.newInFolder`, the current file's folder (`Ctrl+G`), past-query suggestions, E2E, measurements, docs | §4.4, §6, §9.2, §12–13 | M |
| F4 | (owner, gate) **`.pomeignore` suggestions**: `pome --suggest-ignore [folder]` prints the big folders as `.pomeignore` lines; no UI | §5.2 | S |
