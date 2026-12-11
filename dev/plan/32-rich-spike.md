# 32 — Rich spike

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/32-rich-spike.md`"*.

## Goal

Answer the risks of Rich §14 with throwaway prototypes before building anything to keep: can CodeMirror decorations over the markdown source give a rendered view that types, moves, composes (IME) and performs well in WKWebView, and do Lezer and comrak agree enough on block boundaries for complex-block widgets? The step ends with a **go / no-go** and the fallback chosen for each risk, written in `dev/notes/DECISIONS.md`, and briefs 33–36 adjusted to it. No product code lands on `feat/rich-view` except a test or script worth keeping (block-range comparison, keystroke bench mode).

## Read first

- `dev/spec/RICH_SPEC.md` §2 (model), §4 (reveal rule), §5 (blocks), §6 (grid), §10 (targets), §14 (risks): all of them; the rest as context
- `dev/spec/EDITOR_SPEC.md` §8 (render pipeline), §13 (targets)
- Earlier decisions (`grep "· NN ·" dev/notes/decisions/*.md`): **09** (top-level blocks `{ key, line, end, html }`), **10** (wrappers written by `pome-render`), **13** (Temml / Mermaid engines and caches), **15** (caches in the shell), **16** (memory targets per view), **21** (front matter Lezer parser, display plugins viewport-only), and the Phase 8 lines of `dev/notes/DECISIONS.md`
- `dev/notes/MEASUREMENTS.md` (key-to-screen, memory rows; method section)
- Code: `app/src/editor.ts` (compartments), `editor-display.ts` (viewport plugins), `front-matter.ts`, `crates/pome-render` (`Rendered.blocks`), `bench/measure-macos.mjs` (`typing`), `e2e/memory-macos.mjs`, `dev/notes/LINUX_VM.md`

## Scope

- In (prototype code on a branch `spike/rich` cut from `feat/rich-view`; never merged):
  1. **Block ranges**: a test (Rust render + a vitest-side Lezer parse, or a small node script) that runs both on the render corpus (`crates/pome-render/tests/corpus/`) and `bench/docs/*`, compares the top-level block line ranges, and lists disagreements by construct (lazy continuation, HTML blocks, lists, tables, footnotes, front matter). **Kept** on `feat/rich-view` if useful as a regression test for 34.
  2. **Inline reveal prototype**: a compartment with `Decoration.replace` hiding `**`, `_`, `` ` ``, link syntax and `##` (margin), revealed per the §4 rule (any selection touching the span), on the editor's Lezer tree, viewport-only. Reachable behind a temporary command, not the view switcher.
  3. **Cursor / IME checks** in the dev app (System Events where possible, AZERTY): arrows through hidden markers one character at a time, `Backspace` after `**`, accented input (dead keys `^` + `e`) and Japanese (Kotoeri romaji) next to a hidden marker, `↑` / `↓` across a tall block widget (a fake 300 px widget standing for a math block) and into it.
  4. **Grid cell prototype**: a widget holding a table with one cell as a nested `contenteditable` (or a nested `EditorView`) writing to the main document: typing, IME, undo grouping (one `Mod+Z` per typing burst, in the main history), `Tab` to the next cell. Compare with the §14 fallback (cursor placed in the hidden source, grid redrawn) on the same checks.
  5. **Keystroke timing**: `bench/measure-macos.mjs typing` with the prototype on, `mixed-2000.md` and `rich-2000.md` (a `--rich` switch to the script if needed: **kept**).
  6. **Memory**: `npm run e2e:memory` (or its method by hand) with Temml, Mermaid and hljs loaded in the main window (import the preview engines and draw the blocks of `rich-2000.md` as widgets), vs Split.
  7. **0.1 reads `rich`**: the released `v0.1.0` `.app` with a temp `HOME` whose `state.json` has `"view": "rich"` for a file and whose settings have `defaultView: "rich"`: opens as Editor, no error, the file's other state kept (§3 "Older versions").
  8. **WebKitGTK**: write the owner's check list (below) for the UTM Linux VM; Claude can't run it.
- Out: anything user-visible on `feat/rich-view` (the view, settings, `Mod+5`: 33), real widgets from the render (34), the grid itself (35).

## Acceptance criteria

- [ ] Each Rich §14 row has a result (measured or observed) and a decision: as specified, or its fallback (or another, explained). One line each in `dev/notes/DECISIONS.md`; numbers in `dev/notes/MEASUREMENTS.md` (+ raw rows in `dev/archive/measurements-history.md`).
- [ ] Go / no-go for the phase written in `dev/notes/DECISIONS.md`; if no-go or reduced (e.g. grid → Rich §11), `dev/PLAN.md` and briefs 33–36 edited to match, and the spec if behavior changes.
- [ ] Key-to-screen in the prototype on `mixed-2000.md`: p95 recorded vs the < 16 ms target (Rich §10).
- [ ] The 0.1.0 check done; if it fails, a follow-up "0.1.x fix before Rich ships" in `dev/PROGRESS.md`.
- [ ] Spike branch `spike/rich` kept locally (not pushed, not merged); anything kept on `feat/rich-view` passes `npm run ci:local`.

## Tests

Only what is kept: the Lezer / comrak block-range comparison (if it becomes a test, expected disagreements listed explicitly) and the bench `--rich` mode.

## Owner check

- **WebKitGTK (UTM Ubuntu VM, `dev/notes/LINUX_VM.md` §1–3 for the setup)**: build `spike/rich`, open `bench/docs/mixed-2000.md`, turn the prototype on, then: type in a paragraph next to `**bold**`; arrows through it; a dead-key accent (`^` + `e`) next to a hidden marker; IBus Japanese if installed (optional); scroll the whole document. Note anything that jumps, drops characters or freezes in `dev/notes/FEEDBACK.md`.
- Try the inline prototype on your own notes on the Mac: does the reveal feel right (markers appearing as the cursor reaches a span, paragraph re-wrap)?
- Not checked by Claude (2026-12-08), on the Mac with the spike build (`git worktree add ../pome-spike spike/rich`, `npm run tauri build -- --bundles app`, palette `Rich Spike: Toggle`):
  - **Japanese** (enable Kotoeri / Japanese – Romaji in System Settings → Keyboard → Input Sources): type `nihongo` + `Space` + `Enter` right after `**bold**` and inside it; the candidate window stays, markers don't flicker, the text lands once.
  - **Press-and-hold accents** (not scriptable: System Events has no auto-repeat): hold `e` next to `**bold**`, pick `é` with `2`.
  - Your `settings.json`: `preview.tablesWide` was toggled by a mis-aimed bench run (`true` now): set it back if you had `false`.
  - The WebKitGTK list above stays yours (Phase 9 if you skip it).

## Notes and pitfalls

- `Decoration.replace` ranges that cross line breaks need a `StateField` (not a view plugin); inline hiding fits a viewport plugin, block widgets don't: check which the prototype needs, it shapes 33 / 34.
- CodeMirror's `atomicRanges` must **not** be used for markers (Rich §4: no atomic jumps); check that the cursor isn't drawn inside a replaced range before the reveal applies (reveal must follow the selection in the same transaction: a `StateField` derived from the selection, or a plugin reading `update.selectionSet`).
- IME: WebKit composes in the DOM; a decoration change under the composition can cancel it. Check that reveal doesn't redraw the composing line mid-composition (`view.composing`).
- `↑` / `↓` across a block widget: CodeMirror's `moveVertically` skips block widgets unless the widget is `block: true` with a correct `estimatedHeight`; note what is needed to enter its first / last source line.
- Memory: Temml / Mermaid imported in the main window bring their CSS and fonts; measure after WebKit reclaim as in 30.
- Keep it to one session: prototypes are crude; what matters is the answers.

## Finish

- Decisions (go / no-go, fallbacks) → `dev/notes/DECISIONS.md`; behavior changes → the Rich spec section; numbers → `dev/notes/MEASUREMENTS.md`.
- Adjust briefs 33–36 and `dev/PLAN.md` to the outcome (they aren't frozen yet).
- Complete the **Owner check** section above with what wasn't checked.
- Update `dev/PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step (33, or what the spike decides).
- `npm run ci:local`, then commit on `feat/rich-view`: `docs(dev): rich spike, go / no-go (step 32)` (or `test(editor): …` if a kept test is the main content). Don't push.
