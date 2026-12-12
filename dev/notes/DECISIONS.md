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
- 2026-12-11 · P1 · `Mod+1` / `Mod+2` = previous / next tab, `Mod+3` / `Mod+4` = previous / next window; views lose their digit keys (`Mod+;` cycle stays) · owner's request (left hand) · E §4.1, §6, `RICH_SPEC.md` §3
- 2026-12-11 · P1 · Window bar: Rust keeps an opening-order list next to the MRU one and each window's title / active file (`set_document_state`); one `windows-changed` event (labels, roots, titles, files) on open / close / root / title change · brief P1 · E §4.1, §10
- 2026-12-11 · P1 · Window bar overflow measured, not laid out: capacity = ⅓ of the bar ÷ an 8-character item (font size × 0.6 + padding), recomputed by a `ResizeObserver`; the current window marked only when there are several · E §10
- 2026-12-11 · P1 · Selection info `n chars, m lines` pluralized (`1 char, 1 line`), cached per `EditorSelection` object; a CRLF counts one character (CodeMirror's document is LF) · E §10
- 2026-12-11 · P1 · `files.autoSaveDelay` (200–60000 ms, default 1000) applies from the next change (`Debouncer.delayMs` mutable) · E §4.2, §11
- 2026-12-12 · P1 owner check · Window bar: drag reorders it (Rust's opening-order list, `move_window_in_bar`, every bar follows; `Mod+3` / `Mod+4` too); up to 45% of the status bar; `n chars, m lines` moved right, before `Ln, Col` · owner's notes · E §4.1, §10
- 2026-12-12 · P1 owner check · Window bar drawn as a segmented control (outline, dividers, current segment shaded; plain with one window) · owner picked D of 7 proposals · E §4.1
- 2026-12-12 · P2 · `theme` = one list (`system` + GitHub / Solarized light / dark); `theme.light` / `theme.dark` and `auto` / `light` / `dark` removed; toggles: status bar menu, `theme.cycle` "Next Color Theme", "Choose Color Theme…", one command per entry · owner's choice (briefs) · E §10, §11, `RENDERING_SPEC.md` §3, §16, §17
- 2026-12-12 · P2 · Migration in Rust: `theme_migration::migrate` (pure, `jsonc::remove_key` new) rewrites the file once at startup; `settings::parse_current` translates in memory on every read (unwritable file, old keys typed later: no warning); the old template's commented palette lines dropped · E §11
- 2026-12-12 · P2 · `auto` + Solarized migrates to the OS side's entry, read from `NSUserDefaults AppleInterfaceStyle` (Rust, no window yet); other OSes light until Phase 9; toast only in that case, others logged · E §11
- 2026-12-12 · P2 · Inside, an entry still resolves to (mode, appearance, palette): `system` keeps mode `auto` (preview media rules, native title bar `null`), others force their side; `preview/theme.ts`, CSS, harness unchanged · R §3
- 2026-12-12 · P2 · Emoji popup = a completion source behind `editor.suggest` (regex in the main chunk, `emoji-complete.ts` lazy, `emoji_list` fetched once per window); context check shared with the insert picker (`plain-context.ts`, lazy); `filter: false`, re-queried per key · E §5.3
- 2026-12-12 · P2 owner check · Theme item removed from the status bar (owner: shortcuts / palette are enough, lighter bar) · E §10
- 2026-12-12 · P2 owner check · Rich draws `:+1:` / `:-1:` / `:t-rex:`: an inline rule before `@lezer/markdown`'s `Emoji` (letters, digits, `_` only) makes the same node for names with a `+` / `-` and a letter or digit · R §2
- 2026-12-12 · P3 · Visual flake cause: the preview spec sized the viewport before Mermaid / math were drawn; `07-mermaid-code` is 1249 px undrawn (source boxes), 1403 with its first two diagrams drawn (CI's failure), 1432 drawn (third: an empty `sequenceDiagram` + article padding, the "blank band", cut off by the old baseline); `05-math` 1017 → 979 (MathML) · lazy queues draw everything, `near` only orders
- 2026-12-12 · P3 · Visual pages sized by `e2e/visual/settle.mjs`: blocks drawn + fonts, height equal over two frames, viewport set (900 min, 4 000 cap), repeated until it fits; Rich measures its last drawn line (`.cm-content` stretches to the viewport) · replaces the 3 blind resizes; no harness switch needed
