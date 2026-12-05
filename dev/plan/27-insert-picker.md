# 27 — Insert picker

> Brief for one Claude Code session. Run with: *"Implement `plan/27-insert-picker.md`"*.

## Goal

Typing `;;` opens a small list of markdown structures to insert (link, table, code block…), Notion-style but in the source editor (owner's Phase 5 gate note, `docs/FEEDBACK.md`; `;;` chosen over `//`, which collides with URLs and code comments). Closes the polish phase.

## Read first

- `EDITOR_SPEC.md` §5.3 (insert picker, completion, tables, formatting), §10 (palette), §11 (settings), §13.1 (lazy features, main bundle)
- Earlier decisions (`grep "· NN ·" docs/decisions/*.md`): **18** (palette, quick pick, overlays), **20** (completion sources and triggers, fence language completion, table format, snippets / cursor placement if any), **21** (front matter, fenced code detection)
- Code: `app/src/completion.ts`, `md-complete.ts`, `md-commands.ts`, `md-table.ts`, `md-format.ts`, `front-matter.ts`, `palette.ts`, `quick-pick.ts`, `settings.ts`

## Scope

- In:
  - **Trigger**: typing the second `;` of `;;` (setting `editor.insertTrigger`, default `";;"`, `""` = off; any 2–3 character string accepted) opens the picker at the cursor, unless the cursor is in a code span, fenced / indented code, a math span / block, front matter, an HTML block or a link URL (use the syntax tree). Not on paste, not on undo / redo, not with several cursors (first version: single cursor only, record it).
  - **Picker**: a popup at the cursor (reuse CodeMirror's autocompletion UI as a completion source if it fits: same look and keys as 20's completion; else a small quick pick), items with an icon / label / short hint: Link, Image, Table (3 × 2, formatted), Code block, Math block, Mermaid block, Footnote (adds `[^n]` and a definition at the end of the document, next free number), Task list, Bullet list, Numbered list, Quote, Alert (Note / Tip / Important / Warning / Caution as five items), Heading 1–3, Horizontal rule, Details (`<details><summary>…</summary>…</details>`). Text typed after `;;` filters (fuzzy, same scoring as the palette); `↑/↓`, `Enter` / `Tab` accept, `Esc` closes leaving `;;` + typed text; a space or no match closes it too.
  - **Insertion**: replaces `;;` + filter text with the snippet; block snippets start on their own line (a blank line added before / after when the cursor's line has text, as `md-commands` does for blocks); cursor (or selection) on the first field: link text then URL via snippet fields (`Tab` to the next field, as CodeMirror `snippet()`), code block → in the language slot with fence language completion opened, table → first header cell. One undo step undoes the whole insertion including the `;;`.
  - **Palette**: "Insert…" (`edit.insert`, no default key) opens the same list at the cursor.
  - Lazy: the picker's list and snippets load on first trigger (main bundle growth ~1 KB for the trigger check).
- Out (backlog, don't build): user-defined snippets, a slash `/` trigger, inserting in the preview, the rendered editing mode.

## Acceptance criteria

- [ ] In a paragraph, `;;` opens the picker; `tab` + `Enter` inserts a formatted 3 × 2 table with the cursor in the first header cell; `Cmd+Z` once restores the text before `;;`.
- [ ] `;;code` `Enter` inserts a fence with the cursor in the language slot and the language completion open.
- [ ] `;;` inside `` `…` ``, a fenced block, front matter and `$…$` types `;;` with no popup; `for (;;)` inside a fence stays plain.
- [ ] `;;foo` with no match closes the popup and leaves the text; `Esc` leaves `;;`.
- [ ] Footnote inserts `[^1]` (or the next free number) and its definition at the end.
- [ ] `editor.insertTrigger: ""` disables it; `"//"` works if the owner wants it.
- [ ] Main bundle growth < ~2 KB; picker opens < 50 ms on first use.
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` / lint clean.

## Tests

vitest on `EditorState`: trigger detection per syntax context (paragraph, list item, heading, code span, fence, indented code, math, front matter, HTML block, link URL), filter → items, each snippet's text and cursor / field positions, blank-line handling around block snippets, footnote numbering, single undo step.

## Owner check

- Write a document using `;;` for links, tables, code blocks, alerts and footnotes.
- Check it never fires where you type `;;` for real (code, URLs).

Checked by Claude in the release app (System Events, 2026-12-03): `;;tab` + `Enter` → formatted table, "Column 1" selected, one `Cmd+Z` back to `Intro `; `;;code` + `Enter` → fence with the language list open, `py` filters, `Tab` accepts then `Tab` to the body; `;;` inside the fence stays text; `Esc` leaves `;;` and typing on doesn't reopen; palette "Insert…" → `foot` → `[^1]` + definition at the end. Not checked live: links / images fields, alerts, math, `editor.insertTrigger` `""` / `"//"` (unit tests only), opening time (not instrumented; the chunk is 5.8 KB, the popup looked immediate).

Notes for the owner: `;;foo` matches Footnote (fuzzy f-o-o), so the "no match" case is e.g. `;;xyz`; inserting the trigger's first character (`;`) now starts its own undo step; the code block's body is reached with `Tab` (`Enter` in the language slot adds a line).

## Notes and pitfalls

- A completion source triggered on `;` must not fight 20's sources (`](`, `[^`, fences): the picker only answers when the text before the cursor ends with the trigger outside excluded contexts.
- CodeMirror's `snippet()` fields stay active until `Esc` or leaving them: make sure `Tab` in a table still moves cells after the table snippet (decision 20 `Tab` precedence).
- French keyboards type `;` without `Shift` (AZERTY `,` key row): the trigger is matched on the characters inserted, not on keys.

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md` (why, link). Technical choice → `docs/DECISIONS.md` only.
- Complete the **Owner check** section above with what wasn't checked.
- Rebuild the release `.app` for the owner.
- Update `PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step (**Review gate Phase 6**).
- Commit: `step 27: insert picker`.
