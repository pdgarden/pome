# 19 — Find / replace & navigation

> Brief for one Claude Code session. Run with: *"Implement `plan/19-find-navigation.md`"*.

## Goal

Find and move inside a document from the keyboard: a VS Code-like find / replace panel in the editor (every toggle of §5.5, counter, scrollbar marks, `Alt+Enter` to multi-cursor, history shared with the preview's find), go to line, go to heading with the preview following, next / previous heading, follow link from the source, and back / forward through cursor history. Builds on step 18's palette (quick pick) and commands.

## Read first

- `EDITOR_SPEC.md` §5.5, §5.6, §7 (find per pane, link handling), §9 (jumps feed the preview), §12 (`Ctrl+G` vs `Cmd+G`)
- `RENDERING_SPEC.md` find section (the preview's find bar: same toggles where they exist)
- Earlier decisions (`grep "· NN ·" docs/decisions/*.md`): **06** (dispatcher, `when`), **14** (`Mod+F` bound twice, `@codemirror/search` lazy, preview find `Range`s), **15** (link classification `classifyLink`, `open_url`, `open_markdown` in a new process without the anchor, local files revealed), **16** (cursor sync), **17** (jump to source, `previewPlaced`, flash), **18** (quick pick API, command ids, key formatting)
- Code: `app/src/main.ts` (`openEditorFind`), `app/preview/find.ts`, `app/preview/links.ts`, `app/preview/zoom.ts`, `app/src/preview.ts` (headings of the last render), `app/src/scroll-sync.ts`, the step 18 palette / quick pick module

## Scope

- In:
  - **Editor find panel** (`Mod+F` = `edit.find`; replace = `Mod+Alt+F` on macOS, `Ctrl+H` elsewhere, `edit.replace`): an inline panel at the top right of the editor, built on `@codemirror/search` state (`SearchQuery`, `setSearchQuery`, its match highlighting) with **pome's own panel DOM** (CodeMirror's default panel lacks preserve case, in selection, counter and history). Toggles: match case, whole word, regex (`$1` / `$&` in replace), preserve case (replace `foo`→`bar` keeps `Foo`→`Bar`, `FOO`→`BAR`), in selection (scope = the selections when the toggle was turned on, kept as mapped ranges). Seeded with the selection (single line) or the word under the cursor. Live highlight, counter "`n` of `N`" (or "No results", "Invalid regex"), match marks in a thin overlay along the editor's scrollbar.
  - Next / previous: `Enter` / `Shift+Enter` in the field, `F3` / `Shift+F3` everywhere, `Cmd+G` / `Cmd+Shift+G` on macOS; wrapping (status hint "wrapped"). `Alt+Enter` → all matches become selections and focus returns to the editor. Replace one, replace all (one undo step). `Esc` closes the panel, editor focused, selection on the current match.
  - **History**: up to 50 queries, `↑` / `↓` in the find field, **shared with the preview's find** (the shell owns the list, the iframe asks / pushes through the bridge), persisted in `state.json`. Added to the preview find too.
  - **Go to line** `Ctrl+G` (all platforms; `edit.goToLine`): quick pick-style input `line[:col]`, live preview of the target (cursor moves, `Esc` restores), out-of-range clamped.
  - **Go to heading** `Mod+Shift+O` (`edit.goToHeading`): quick pick of the document's headings (from the last render's heading list, or parsed from the editor's syntax tree when the preview never rendered: pick one and record it), indented by level, fuzzy; the editor and, through sync, the preview follow the highlighted item (`onActive`); `Esc` restores both positions.
  - **Next / previous heading** in the editor: `Ctrl+Alt+↓/↑` on macOS, `Alt+PageDown/PageUp` elsewhere.
  - **Follow link** `Mod+Click` on a link in the source, or `F12` with the cursor in it (`edit.followLink`): classify with the same rules as the preview (`classifyLink`, shared module): `#anchor` → cursor to that heading (slug from the heading list); relative `.md` (+ anchor) → `open_markdown` as the preview does (new process, anchor not passed: existing follow-up for 22–23); a link to the current file + anchor → the heading; URL → `open_url`; image → the preview's zoom viewer on that image (Editor view switches to Split first, as jump to source does from Preview, decision 17); other local file → reveal. Pointer cursor on links while `Mod` is held.
  - **Back / forward** in cursor history: `Ctrl+-` / `Ctrl+Shift+-` on macOS, `Alt+←/→` elsewhere (`go.back` / `go.forward`). A stop is recorded for: go to line / heading, next / previous heading, follow anchor, jump to source (17), find navigation from the panel's first jump, and any cursor move of more than 10 lines (VS Code-like); 50 stops, mapped through edits. **Within the document only**: cross-file entries need tabs / windows (22–23), recorded as a follow-up.
- Out (later steps / backlog, don't build): `@` in Quick Open (24); outline panel (backlog); find in files (backlog); `.md` links opening in the same window with their anchor (22–23); `Mod+Click` add cursor stays `Alt+Click` (18).

## Acceptance criteria

- [ ] Each toggle changes the matches and the counter live; regex replace with groups; preserve case on `foo`, `Foo`, `FOO`; in selection limits to the selected ranges.
- [ ] `F3` / `Shift+F3`, `Cmd+G` / `Cmd+Shift+G`, `Enter` / `Shift+Enter` wrap; `Alt+Enter` yields N cursors; replace all is a single undo.
- [ ] A query typed in the preview find is reachable with `↑` in the editor find and the reverse, after a restart too.
- [ ] `Ctrl+G` `120:5` puts the cursor at line 120 col 5; `Esc` while typing restores the old position.
- [ ] `Mod+Shift+O`: arrowing through headings scrolls editor and preview; `Enter` lands; `Esc` restores.
- [ ] `Mod+Click` / `F12` on each link kind does the right thing; plain click still just places the cursor.
- [ ] Back / forward returns through a go to heading, a follow anchor, a long scroll-and-click, in order.
- [ ] Main bundle unchanged except small glue (panel and navigation lazy where practical); `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` / lint clean.

## Tests

vitest on `EditorState`: query building per toggle, preserve-case transform (lower, Title, UPPER, mixed → as typed), in-selection scoping mapped through edits, counter index, `Alt+Enter` selections, replace all as one transaction; `line[:col]` parsing and clamping; heading list from the syntax tree (ATX, setext, front matter skipped, code fences skipped); link under cursor extraction (inline, reference-style, autolink, image) + classification; cursor history (stop rules, cap, mapping through edits, back then new jump truncates forward). History list (dedupe, cap, order).

## Owner check

- Find / replace a real document with each toggle; `Alt+Enter` then type.
- Search something in the preview (`/`), then `Mod+F` in the editor and `↑`.
- `Ctrl+G`, `Mod+Shift+O` in a long document in Split; next / previous heading keys.
- `Mod+Click` a `#anchor`, a URL, an image, a relative `.md`; `F12` on one.
- Jump around (heading, anchor, a click far away), then back / forward.

Checked by Claude: unit tests on `EditorState` (toggles, preserve case, scope, replace all = one undo, `Alt+Enter`, history, cursor history, headings, links, `line:col`), a happy-dom test of the panel (seed, live search, wrap hint, `Esc`, toggles, `↑`/`↓`, replace / replace all, `F3` closed), a clean app start. **Not checked** (needs the owner, real app) — **passed by the owner 2026-11-30**:
- Panel look in both themes, position left of the scrollbar, marks along the scrollbar on a long document (current one in accent).
- `Mod+Alt+F` (macOS) opens with the replace row; `Cmd+G` / `Cmd+Shift+G`, `F3` with the panel closed; `Esc` from the editor while the panel is open.
- `Ctrl+-` / `Ctrl+Shift+-` on your layout (bound as `Ctrl+-` / `Ctrl+_`, character produced); `Ctrl+Alt+↓/↑` next / previous heading.
- The preview follows go to heading while arrowing (Split), and `Esc` puts both back.
- `Mod+Click` on an image in Editor view (switches to Split, zoom opens, `Esc` closes it); the hand pointer while `Cmd` is held over a link.
- Preview find `↑` after a restart (history in `state.json`).

## Notes and pitfalls

- Keep `@codemirror/search` lazy (decision 14): load it on the first `Mod+F` / `F3`; `selectNextOccurrence` from step 18 may already have pulled it in — check the chunk graph and record.
- CodeMirror's `search({ createPanel })` lets pome supply the panel while keeping `findNext`, `replaceAll` and the match decorations; in-selection and preserve case are not built in: filter matches by range, transform replacement text per match.
- The scrollbar marks must be cheap on 200 000-line files: compute from match positions → line → fraction of document height (`lineBlockAt` heights), debounce, cap the number of marks drawn.
- `Ctrl+-` on macOS is not a WebKit zoom key, but `Mod+-` is (UI zoom in 21): don't confuse the two.
- Slugs must match the renderer's (`pome-render` headings carry them): never re-slug in TS if the render list is available.
- Perf / log lines name line numbers and link kinds, never the query or the link target (§13.6).

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md` (why, link). Technical choice → `docs/DECISIONS.md` only.
- Numbers → the `docs/MEASUREMENTS.md` table (in place) + raw rows in `docs/archive/measurements-history.md`.
- Complete the **Owner check** section above with what wasn't checked.
- Update `PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups (add "back / forward across files → 22–23"), next step.
- Commit: `step 19: find / replace & navigation`.
