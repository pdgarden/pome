# 20 — Markdown-aware editing

> Brief for one Claude Code session (size L: may need two; if so, lists + formatting + tables first, then paste / drop / completion). Run with: *"Implement `plan/20-markdown-editing.md`"*.

## Goal

Make writing markdown fast: lists continue, nest and renumber themselves; formatting and heading levels toggle with a key on every selection; tables format and navigate with `Tab`; pasting a URL over text makes a link; pasting or dropping an image saves it next to the document; and a completion popup offers heading anchors, relative paths, footnote ids and fence languages. Builds on step 18's commands and multi-cursor rules.

## Read first

- `EDITOR_SPEC.md` §5.3 (all of it, except diagnostics: SHOULD, backlog), §5.1 "every editing command applies to all cursors", §12 (AltGr rule, macOS `Option` rule), §13.1 (completion UI lazy), §13.3 (no network)
- `RENDERING_SPEC.md` sections on footnotes, task lists, tables (alignment row), so edits produce what the renderer expects
- Earlier decisions (`grep "· NN ·" docs/decisions/*.md`): **02** (renderer slugs, headings / footnotes in the render result), **06** (key matching, AltGr), **07** (file layer in Rust, atomic writes), **08** (settings `DEFS` table, autocomplete in the main chunk), **15** (path checks for local resources, `pome-file://`), **18** (command ids, CodeMirror keymap built from the keymap, `Tab` on a selection = indent, auto-pairs / wrap)
- Code: `app/src/editor.ts`, `app/src/keymap.ts`, the step 18 editing commands, `app/src/preview.ts` (headings / footnotes of the last render), `src-tauri/src/files/`, `src-tauri/src/settings.rs`

## Scope

- In:
  - **Lists**: `Enter` continues the item (bullet with the same marker, number + 1 with the same delimiter, task item as `- [ ] `, inside blockquotes too); `Enter` on an empty item ends the list (removes the marker); `Tab` / `Shift+Tab` on an empty cursor in a list item nests / un-nests it (indent = the parent's content offset, so `1. ` children indent by 3), with a selection over several items all of them; ordered lists renumbered after insert / delete / move / nest (only the list touched, starting number kept, `1.`-everywhere lists left as they are). `Backspace` right after a bare marker removes it (`deleteMarkupBackward`).
  - **Formatting toggles** (all selections; empty cursor → applies to the word under it, or inserts the markers with the cursor between): bold `**` `Mod+B`, italic `_` `Mod+I`, inline code `` ` `` `Mod+E`, strikethrough `~~` `Mod+Shift+X`, link `Mod+K` (`[sel](…)` with the cursor in the URL; if the clipboard holds a URL, use it and put the cursor after). Toggling off recognizes the existing markers around or inside the selection (`*` and `__` variants included).
  - **Headings**: set level `Cmd+Alt+0…6` on macOS, `Ctrl+Shift+0…6` elsewhere (0 = paragraph; digits on the physical key, decision 06); level up / down `Cmd+Alt+=` / `Cmd+Alt+-` (macOS), palette elsewhere; setext headings converted to ATX when changed.
  - **Task checkbox** toggle on the line(s): `Cmd+Alt+X` (macOS), `Mod+Alt+K X` elsewhere; a plain list item becomes a task.
  - Palette: blockquote, bullet list, numbered list on the selected lines (toggle).
  - **Tables**: "Format table" (palette, and on `Tab` inside a table) aligns pipes and pads cells using display width (East Asian wide / fullwidth = 2, combining marks = 0, emoji = 2), keeps the alignment row's colons, escaped pipes `\|` and inline code with pipes intact; `Tab` / `Shift+Tab` move to the next / previous cell (selecting its content), `Tab` in the last cell adds a row; `Enter` at the end of the last row adds a row. Palette: insert row above / below, insert column left / right, delete row / column.
  - **Smart paste**: pasting a URL (`http(s)://`, `mailto:`) over a non-empty selection makes `[selection](url)` (each selection if several and the clipboard has one line). `Mod+Shift+V` pastes plain text (no smart paste; HTML → markdown is a MAY, backlog).
  - **Images**: pasting image data or dropping image files saves them next to the document in the folder of setting `editor.imagesFolder` (default `./images/`, relative to the document; created if missing), named `image-YYYYMMDD-HHMMSS[-n].<ext>` (extension from the type; PNG for raw clipboard data), and inserts `![](images/…)` at the drop point / cursor (path URL-encoded where needed). Dropping a non-image file inserts a relative link `[name](rel/path)`. Untitled document → toast "Save the document first", nothing written. Written by a Rust command through the existing atomic file layer, refusing to overwrite and to write outside the document's folder tree unless the setting points elsewhere explicitly.
  - **Completion** (`Ctrl+Space`, or automatically after the trigger): `](#` → the document's heading slugs (render result; title shown with the slug); `](` / `![](` → relative paths from the document's folder (images first after `![`, folders navigable, hidden and `.git` / `node_modules` skipped, listing via a Rust command, at most ~500 entries per folder), then after `file.md#` the heading slugs of that file (Rust reads it and runs `pome-render`'s heading extraction, or a cheap heading-only pass); `[^` → footnote ids defined in the document; ```` ``` ```` at a line start → fence languages (hljs languages bundled + `mermaid` + `math`, matching what the preview renders). Keyboard: `↑` / `↓`, `Enter` / `Tab` accepts, `Esc` closes. Setting `editor.suggest` (default `true`).
  - New settings in `settings.rs` `DEFS` (schema + template follow): `editor.imagesFolder`, `editor.suggest`.
- Out (later steps / backlog, don't build): diagnostics (backlog, SHOULD); HTML → markdown paste (backlog, MAY); list item wrapping indent (21); folding (21); link checking.

## Acceptance criteria

- [ ] Lists: `Enter` in bullet, ordered (`1.` and `1)`), task, nested and quoted lists; `Enter` on an empty item ends it; `Tab` / `Shift+Tab` nest; an ordered list is renumbered after inserting, deleting, moving (step 18 `Alt+↑/↓`) or nesting an item.
- [ ] Each formatting key toggles on and off on several selections and on an empty cursor; `Mod+K` with a URL in the clipboard.
- [ ] Heading keys set / step levels; on Windows / Linux no default uses `Ctrl+Alt+<char>` (§12) — keymap test.
- [ ] A table with CJK text, emoji, alignment colons and `\|` formats to aligned pipes in a monospace font; `Tab` walks cells and adds a row at the end.
- [ ] Pasting a URL over a word makes a link; `Mod+Shift+V` doesn't.
- [ ] Pasting a screenshot and dropping a `.png` and a `.pdf`: files written in `images/` (image) / linked (pdf), preview shows the image; untitled document refuses with a toast.
- [ ] Completion for `](#`, `](`, `![](`, `](other.md#`, `[^`, ```` ``` ````; the completion code is not in the main chunk.
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` / lint clean.

## Tests

vitest on `EditorState`: list continuation per kind (bullet markers, ordered delimiters, task, nested, in blockquote), end on empty item, nest / un-nest offsets, renumbering cases (start ≠ 1, all-`1.` lists untouched, nested lists independent); formatting toggles on / off (word under cursor, inside markers, multi-selection, `*` vs `_` variants); heading set / step incl. setext; task toggle; table parse / format (display width cases, escaped pipes, code spans, alignment row), cell navigation, add row / column; smart paste URL detection; completion sources (context detection for each trigger, filtering). Rust: image save (name collisions, folder creation, outside-tree refusal, no overwrite), directory listing (skips, cap, sorting), headings of another file.

## Owner check

- Write a nested list with numbers and tasks; reorder items with `Alt+↑/↓` and watch the numbers.
- Bold / italic / code / link a few words with multi-cursor.
- Build a table with `Tab`, then mangle it and run Format table (try accented and CJK text).
- Paste a screenshot (`Cmd+Ctrl+Shift+4`), drag an image and a PDF from Finder.
- Type `](#`, `](`, `![](`, `[^`, ```` ``` ```` and pick suggestions.
- Also try: `Cmd+Alt+2` / `Cmd+Alt+=` / `Cmd+Alt+-` on a line and on a setext heading, `Cmd+Alt+X` on list lines, `Mod+Shift+V` over a selection with a URL copied, `Mod+K` with and without a URL copied (no "Paste" permission popup should appear), `Mod+I` / `Mod+B` don't trigger anything but the toggle.

Checked by Claude: unit tests on `EditorState` (list continuation per kind, end / un-nest on empty items, nest / un-nest offsets in lists and quotes, renumbering after insert / delete / move / nest, `1.` lists kept; inline toggles on / off with variants and multi-selection; link; heading set / step incl. setext; task; quote / list toggles; table display width (CJK, fullwidth, emoji, ZWJ, flags, combining), row splitting like comrak, format, `Tab` / `Shift+Tab` / `Enter` / row and column ops; `Tab` precedence; smart / plain paste, link path encoding; completion triggers and sources with a fake host; keymap: no `Ctrl+Alt+<character>` off macOS), Rust tests (image save: folder creation, `-n` collisions, no overwrite, bad type / timestamp, untitled refused, symlinked folder leading out refused, explicit outside folders honored; drops: outside image copied, inside image and PDF linked; listing skips / cap / sort; another file's headings), a clean app start. **Not checked** (scripted keystrokes couldn't reach the window: the screen was locked) — **passed by the owner 2026-11-30**; it covered, in particular: keys reaching CodeMirror before WebKit (`Mod+B` / `Mod+I` / `Mod+E`), `Cmd+Alt+digit` on the physical key, image paste from a screenshot, Finder drops at the drop point, the completion popup and its `Tab` / `Enter`.

## Notes and pitfalls

- `@codemirror/lang-markdown` provides `insertNewlineContinueMarkup` and `deleteMarkupBackward`: start from them (they handle quotes, tasks, nesting) and add renumbering after; check their behavior on an empty item matches §5.3 ("ends the list").
- `Tab` precedence: completion popup open → accept; in a table → next cell; in a list item with empty cursor → nest; with a selection → indent (18); else indentation. One `Tab` command decides, keep it testable.
- `Mod+I` and `Mod+B` are browser / WebKit defaults in contenteditable (bold / italic `execCommand`): make sure CodeMirror's handler wins and nothing else fires.
- `Mod+E` is "use selection for find" in macOS apps; pome follows §5.3.
- Display width: a small table of East Asian Wide / Fullwidth ranges is enough (no dependency); use `Intl.Segmenter` for graphemes (Safari 16 has it).
- File names from drops may contain spaces or non-ASCII: encode with `<…>` or `%20` in the link (pick one that pome-render resolves, test both through the renderer).
- Dropped files reach Tauri as paths (drag-drop event), pasted images as clipboard data in the webview: two input paths, one Rust write command.
- Never send file contents to the log; perf lines name only kinds and counts.

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md` (why, link). Technical choice → `docs/DECISIONS.md` only.
- Numbers → the `docs/MEASUREMENTS.md` table (in place) + raw rows in `docs/archive/measurements-history.md`.
- Complete the **Owner check** section above with what wasn't checked.
- Update `PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step.
- Commit: `step 20: markdown-aware editing`.
