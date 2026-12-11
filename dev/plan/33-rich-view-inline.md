# 33 — Rich view + inline rendering

> Brief for one Claude Code session (may need two). Run with: *"Implement `dev/plan/33-rich-view-inline.md`"*.

## Goal

The Rich view exists behind `rich.enabled`: a fifth view that shows the document rendered with the markdown markers hidden except where a cursor is, for inline spans and line-prefix blocks (headings, lists, tasks, quotes, alerts, rules, code fences), with the Preview's typography. Complex blocks (tables, math, Mermaid, HTML, images, front matter) still show as styled source until 34. After this step the owner can write prose in Rich daily.

## Read first

- `dev/spec/RICH_SPEC.md` §2 (model), §3 (the view), §4 (inline rendering and reveal), §5 line-prefix table, §8 (look), §9 (commands in Rich), §12 (spec edits: the E §1, §3, §4.1, §6, §11 ones belong to this step)
- `dev/spec/EDITOR_SPEC.md` §4.1 (Zen), §6 (views, position on switch), §11 (settings, per-file state), §13.1 (lazy features)
- Earlier decisions: **32** (spike outcome and fallbacks: wins over this brief), **06** (compartments, `HighlightStyle` on `--syn-*`), **08** (settings `DEFS`, `defaultView`, `state.json` per-file entries, CLI `--view`), **17** (view switches keep positions), **19** (follow link, image zoom from the source), **21** (display plugins viewport-only, hanging indent, Zen as window state), **26** (Zen as a 4th view, per tab, per file, "entered from")
- `dev/notes/MEASUREMENTS.md`: key-to-screen, bundles rows
- Code: `app/src/editor.ts`, `editor-display.ts`, `layout.ts`, `views.ts`, `view-switch.ts`, `zen.ts`, `statusbar.ts`, `keymap.ts`, `commands.ts`, `file-state.ts`, `follow-link.ts`, `folding.ts`, `app/preview/css/` (`mdv.css`), `src-tauri/src/settings.rs`, `cli.rs`, `open.rs`

## Scope

- In:
  - **Setting `rich.enabled`** (default `false`, live). Off: no switcher button, menu item, palette command or `Mod+5`; `--view rich`, `defaultView: rich` and saved `rich` per-file views open as Editor (Rich §3 "Rollout").
  - **The view**: `view.rich` command, `Mod+5`, status bar switcher order Zen | Editor | Rich | Split | Preview, View menu, palette; `defaultView` accepts `rich` (Rust enum + schema + docs); `--view rich`; per tab and per file (`file-state`); `defaultView: auto` unchanged for now (Rich §3: one release later). Layout: one pane, centered column of the Preview's content width.
  - **Switching** Editor ↔ Rich reconfigures the view through a compartment (state untouched: text, selections, history, folds); position kept per Rich §3 (top visible source line + cursor); Rich ↔ Split / Preview through the existing mapping. Target < 100 ms on 2 000 lines.
  - **Zen from Rich**: Zen keeps Rich's rendering and column width; `Mod+1` again returns to Rich; per-file state records "entered from Rich".
  - **Inline rendering** (Rich §4 table) from the Lezer tree, viewport-only, reveal rule on every selection range: emphasis / strong / strike, code spans, links (inline, reference, autolinks), footnote refs as superscripts, emoji shortcodes, escapes, hard breaks, inline raw HTML dimmed. Inline math and images: styled source for now (34 draws them).
  - **Line-prefix blocks** (Rich §5 first table): ATX headings (`##` in the left margin when revealed), setext, bullets per level, ordered numbers, task checkboxes (click toggles, one undo step), quotes, alerts (title box), rules, fenced code (box, language label, editor fence grammars, fence lines small), indented code; hanging indent for wrapped list / quote lines.
  - **Links**: click places the cursor, `Mod+Click` follows (existing follow link), hover tooltip with the URL.
  - **Look**: a Rich stylesheet scoped to `.cm-rich`, tokens from `mdv.css` (fonts, sizes, heading scale, colors, code / quote / alert styles), three themes; proportional prose, monospace code; block spacing from line decorations; no justify / hyphenation.
  - **§9 differences that come with the view**: no gutter (line numbers, fold gutter, diagnostics gutter hidden), rulers / guides / whitespace / `wrapColumn` / `headingSizes` off; column selection acts as normal selection. Fold chevrons on hover: 36.
  - **Lazy**: the Rich extension and stylesheet load on first use; main bundle growth ≤ 5 KB (Rich §10) for the command, setting and view plumbing.
  - **Spec edits** of Rich §12 that this step makes true: E §1, §3 (`--view rich`), §4.1 (Zen from Rich), §6 (five views, `Mod+5`), §11 (`rich.enabled`), §13.1 (lazy Rich bundle).
- Out: complex blocks as widgets, inline math / images drawn, render pipeline in Rich (34); table grid (35); slash menu, fold chevrons, `rich.revealAll`, accessibility labels, Rich visual baselines, docs (36); `defaultView: auto` → `rich` (after the gate).

## Acceptance criteria

- [ ] With `rich.enabled: false`, nothing Rich is visible, and a saved `rich` view / `--view rich` opens as Editor (unit + one manual check).
- [ ] With it on: `Mod+5` shows Rich; headings, emphasis, links, code spans, lists, tasks, quotes, alerts, rules and code fences render; moving the cursor into a span reveals exactly that span's markers (and every enclosing span's); multi-cursor reveals at each cursor.
- [ ] Arrows step through revealed markers one character at a time; `Backspace` after `**` deletes one `*`; copy copies markdown.
- [ ] Editor ↔ Rich switch keeps text, cursor, undo history, folds, and the top visible source line; < 100 ms on `mixed-2000.md` (perf log line `view · editor → rich`).
- [ ] Zen entered from Rich stays rendered, column = Rich width; `Mod+1` returns to Rich; reopening the file restores it.
- [ ] Task checkbox click toggles the source, one undo step.
- [ ] Key-to-screen in Rich on `mixed-2000.md`: p95 within the < 16 ms target (as the Editor's ≈ 17 ms tail is accepted, record it either way).
- [ ] Main bundle growth ≤ 5 KB; the Rich chunk size recorded in `MEASUREMENTS.md`.
- [ ] `npm run ci:local` green; `npm run docs:shortcuts` rerun (`Mod+5`).

## Tests

vitest on `EditorState`: reveal ranges for nested spans and multi-cursor (pure function: tree + selections → hidden ranges); line-prefix decorations per block type; `rich.enabled` gating of commands / `when`; view fallback (`rich` → `editor` when off) in file-state and CLI parsing (Rust unit test for `--view rich` and the `defaultView` enum); view switch plan Editor ↔ Rich (`view-switch.ts`); task toggle as one transaction. Rust: settings schema includes `rich.enabled`.

## Owner check

- Set `"rich.enabled": true`, open your own notes, `Mod+5`: write a few paragraphs with bold, links, lists, tasks, headings; move around with arrows and mouse. Does the reveal feel calm enough? Is the column / typography close to the Preview?
- `Mod+1` from Rich (Zen), quit, reopen the file: still Zen from Rich.
- Turn `rich.enabled` off: Rich disappears, the file reopens in Editor.

Checked by Claude (release `.app`, temp `HOME`, 2026-12-08): `Mod+5` on the AZERTY keyboard switches to Rich; the sample document and `mixed-2000.md` render as specified (screenshots: headings, emphasis, code spans, links, emoji, footnote numbers, hard breaks, bullets per level, tasks, quotes, alerts, code fences, tables / HTML as styled source); `Mod+1` from Rich keeps Rich's rendering and column, `Mod+1` again returns to Rich; switch 47–56 ms; typing ≈ Editor under the same load. Unit tests: reveal rules, multi-cursor, line prefixes, task toggle = one undo step, gating, view fallbacks.

Not checked by Claude, for the owner:
- The reveal while moving with arrows and the mouse (does it feel calm?), `Backspace` after `**`, link hover tooltip and `Mod+Click`, a checkbox click in the app.
- View menu: the Rich item appears with `rich.enabled` on (and leaves when turned off, live).
- Zen from Rich remembered across quit / reopen; `rich.enabled` off live (a tab in Rich moves to Editor).
- Japanese input and press-and-hold accents next to hidden markers (open follow-up from 32).

## Notes and pitfalls

- Spike (32): span reveal kept (no whole-line fallback). Inline reveal = a viewport `ViewPlugin` reading `update.selectionSet` (the prototype on `spike/rich`, `app/src/rich/spike.ts`, is a starting point, not code to merge); while `view.composing` only map the decorations, never rebuild them (dead keys worked that way, no flicker).
- Spike gap: a heading's `#` stayed hidden with the caret at line 1 col 1 (line-prefix reveal wasn't built): the line-prefix rule is "cursor on the line", test the first line of the document.
- Key-to-screen: `bench/measure-macos.mjs typing … --rich` on a **temp `HOME`** with `defaultView: editor` (`MEASUREMENTS.md` method; the real `HOME`'s view ate keys in 32). Spike baseline: p95 ~20 ms in Split with or without decorations.
- The reveal must apply in the transaction that moves the selection (no frame showing the cursor inside a hidden range).
- Heading `##` in the left margin: a widget outside the text flow (negative margin / absolutely placed), so the text doesn't shift (Rich §5, owner decision 6).
- `↑` / `↓` keep the goal column in source characters (Rich §4 "Expected reflow"): don't fight CodeMirror's default.
- Per-file state: Zen "entered from" already exists (26); add `rich` as a value, keep old entries valid.
- AZERTY: `Mod+5` is `Cmd+(`-key position: bind by `code`/layout as the dispatcher already does for `Mod+1…4` (check with the owner's layout).
- Don't make `defaultView: auto` pick Rich (that's one release after Rich ships).

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `dev/notes/DECISIONS.md`. Technical choice → `dev/notes/DECISIONS.md` only.
- Numbers → `dev/notes/MEASUREMENTS.md` (+ raw rows in `dev/archive/measurements-history.md`).
- Complete the **Owner check** section above with what wasn't checked; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log 1–2 lines, open follow-ups, next step (34).
- `npm run ci:local`, then commit on `feat/rich-view`: `feat(editor): rich view and inline rendering (step 33)`. Don't push.
