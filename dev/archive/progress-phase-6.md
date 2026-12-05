# Archive — PROGRESS.md steps table and log, Phase 6 (as of 2026-12-05)

Verbatim copy, moved out of `PROGRESS.md` at the Phase 6 gate. Not read at session start. Owner requests after step 27 (Zen as a 4th view, per tab / per file; folder tabs restored; cursor context lines; preview toolbar; task checkboxes; two bug fixes) were logged by commit only (`git log`, `docs/decisions/phase-6.md`).

## Steps

| # | Step | Brief | Status | Date | Commit |
|---|---|---|---|---|---|
**Review gate Phase 6**: polish (owner tries the app; Claude's summary below in the step 27 log entry).
| — | **Review gate Phase 5**: feature-complete on macOS (owner's notes → Phase 6) | | done | 2026-12-02 | `phase 5 review gate` |
| — | *Write Phase 6 briefs (25–27)* | | done | 2026-12-02 | `phase 5 review gate` |
| 25 | Fixes & editing keys | `plan/25-fixes-editing-keys.md` | done | 2026-12-02 | `step 25: fixes & editing keys` |
| 26 | Zen, chrome & themes | `plan/26-zen-chrome-themes.md` | done | 2026-12-02 | `step 26: zen, chrome & themes` |
| 27 | Insert picker | `plan/27-insert-picker.md` | done | 2026-12-03 | `step 27: insert picker` |
| — | **Review gate Phase 6**: polish | | todo | | |

## Log

- 2026-12-03 — **Step 27**: insert picker (`;;`, `editor.insertTrigger`, palette "Insert…"): a completion source active during an insert session, 22 snippets (lazy chunk), one undo step for the whole insertion; fuzzy ties now shorter label first. Main bundle +3.1 KB (brief ~2). **Phase 6 gate**: try 25–27 together (editing keys, Zen in Editor, Solarized, `;;`).

- 2026-12-03 — **Owner check 26 passed** after fixes: Zen is Editor only (`Mod+1` again toggles; `Mod+4`, button, menu item removed), hint margin, hljs specificity broke code blocks (`:where()`).

- 2026-12-02 — **Step 26**: Zen as a mode (`Mod+4`, status bar button, View menu check items), wraps at `wrapColumn` with soft wrap off + faint column hint (`zen.columnHint`); top / gutter hairlines; preview jump on `Cmd+Click` only; Solarized light / dark palettes (`theme.light` / `theme.dark`, "Theme: Choose Color Palette…"): shell, editor, preview, hljs, Mermaid, minimap.

- 2026-12-02 — **Step 25**: list items colored like paragraphs (markers only in list color), editing commands act on a focused field outside the editor (the `Cmd+A` bug came from the macOS menu), block moves `Cmd+↑/↓` (+`Shift`), `Cmd+L` extends, `Cmd+Y`, case chords `Mod+Alt+K U / L`. Not checked live (Mac locked): owner check passed (2026-12-02; `Cmd+Shift+↑/↓` needed a Karabiner exception on the owner's Mac).
