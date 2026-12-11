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
- 2026-12-08 · 32 · **Go** for Phase 8 as specified; grid kept (35) with the §14 fallback approach; no scope cut · every §14 row passed or has a cheap fix · `RICH_SPEC.md` §14
- 2026-12-08 · 32 · Block ranges: as specified (complex blocks keyed on the render's `data-src-line/-end`, Lezer for inline / line prefixes); a `$$` Lezer block parser and "HTML block group = render range" in 34 · Lezer and comrak agree except `<details>` groups, `$$`, footnotes
- 2026-12-08 · 32 · Cursor / IME: span reveal kept (no whole-line fallback) · arrows, `Backspace`, dead keys fine in WKWebView; decorations frozen while `view.composing`; Japanese / press-and-hold → owner check · `RICH_SPEC.md` §4
- 2026-12-08 · 32 · Block widgets: a `StateField` (block decorations can't come from a plugin) + an `↑` / `↓` key handler (CodeMirror moves over a block widget as one unit) · spike, happy-dom + UI · `RICH_SPEC.md` §5
- 2026-12-08 · 32 · Grid: cells edit through the main selection (source styled as a grid, pipes hidden), with a `Tab` / `Shift+Tab` handler and the caret clamped in cells; no nested `contenteditable` · one caret / history, IME and undo free; nested cells went stale on `Mod+Z` · `RICH_SPEC.md` §6
- 2026-12-08 · 32 · Key-to-screen: as specified (viewport decorations) · prototype +1 ms p50, p95 unchanged (~20 ms, the Editor's next-frame tail, above 16 as today); coarser updates not needed
- 2026-12-08 · 32 · Memory: engines in the main window kept (no iframe drawing) · Editor + prototype 423 / 236 MiB (plain / reclaimed) < Split 473 / 293 on `rich-2000`
- 2026-12-08 · 32 · WebKitGTK: not run (VM, owner's list in brief 32) → noted for Phase 9 (37), same fallback as WKWebView if it fails
- 2026-12-08 · 32 · 0.1.x reading `rich`: accepted as is, no 0.1.x fix (owner) · falls back to `defaultView` (`auto`), an unknown `defaultView` warns; only a downgrade produces it · `RICH_SPEC.md` §3
- 2026-12-08 · 33 · Rich = a 5th `View` value showing the editor pane; one `rich` compartment (lazy extension) switched with the display compartment in one transaction · state untouched, Editor ↔ Rich keeps the top line by the existing snapshot · `RICH_SPEC.md` §2, E §6
- 2026-12-08 · 33 · `rich.enabled` off: `usableView` maps `rich` → `editor` (CLI, `defaultView`, per-file view and Zen); the menu item is removed / inserted by `set_menu_checks` (key present = shown); JSON tabs never Rich · E §6, §11
- 2026-12-08 · 33 · Inline + line-prefix decorations from one tree pass over the viewport (`rich/decorate.ts`), one line decoration per line (indents in em, quote bars as a background); `[text]` without a definition stays text; `[^n]` numbered by first reference · `RICH_SPEC.md` §4, §5
- 2026-12-08 · 33 · Emoji `:name:` drawn from the render's own table (`emojis` crate, comrak's, via `emoji_shortcodes`), async and cached · no table in the frontend bundle
- 2026-12-08 · 33 · Alerts have no icon in Rich (the Preview has none either) · `RICH_SPEC.md` §5
- 2026-12-08 · 33 · Column selection moved into the display compartment (off in Rich); link underline through `--syn-link-decoration` (none in Rich) · `RICH_SPEC.md` §9
- 2026-12-08 · 33 · `bench/measure-macos.mjs typing` runs on a temp `HOME` with `--view` (default split) and `rich.enabled`; `--rich` = Editor then "View: Rich" · the real `HOME`'s view ate keys (32)
- 2026-12-08 · 33 · Owner check: a blank line with a cursor keeps its full height (the caret was ~half height on short blank lines); bullets drawn in CSS and the task box drawn like the Preview's (native glyphs / checkbox differed) · `RICH_SPEC.md` §8
- 2026-12-08 · 34 · Rich render: one stream per tab (`rich:<id>`, the Preview's debounce / scheduler), running only while the tab is shown in Rich; same-source rule by the common prefix / suffix of rendered vs current text (no hash), an edited block stale until the next render · `RICH_SPEC.md` §2
- 2026-12-08 · 34 · `$$` blocks and inline math (`$x$`, `$$x$$`, `` $`x`$ ``) parsed in the editor's language for every view (comrak's rules): Lezer / comrak agree on `$$`, the insert picker excludes math by node; main +1.7 KB · `RICH_SPEC.md` §2
- 2026-12-08 · 34 · Only top-level render blocks are replaced (nested tables / `$$` stay styled source); images and inline math drawn from the source with the Preview's resource / remote rules and Temml cache, not from render HTML · `RICH_SPEC.md` §2
- 2026-12-08 · 34 · Single click on an image / diagram reveals after ~350 ms (double-click zooms); `<summary>` clicks toggle; zoom = the Preview's `Zoom` in the main window (`useIn`), `Mod+Click` on an image zooms in Rich · `RICH_SPEC.md` §5
- 2026-12-08 · 34 · Revealed display math / Mermaid: the result under the source follows renders (debounce), keeping the last good one on errors; inline math popup live per keystroke (local Temml) · `RICH_SPEC.md` §5
- 2026-12-08 · 34 · Large file in Rich: a tab banner, no "Render anyway" (Preview's pause notice lives in its pane) · `RICH_SPEC.md` §10
- 2026-12-08 · 34 · Main bundle +2.8 KB (phase +5.5 vs Rich §10's ≤ 5): the math parser must be in the editor's language; per-tab render setup moved into the Rich chunk
- 2026-12-08 · 34 · Owner check: `<summary>` mousedown kept from CodeMirror (its cursor move revealed the source before the click could toggle); open `<details>` remembered by summary text; code lines' background translucent (the selection layer is drawn under the lines, an opaque box hid it); Mermaid widget shows a `mermaid` label on hover · `RICH_SPEC.md` §5
