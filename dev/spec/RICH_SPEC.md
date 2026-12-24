# Rich view specification

Status: **adopted** (2026-12-07) as Phase 8 (steps 32–36, `dev/PLAN.md`), before Windows / Linux (Phase 10). From the owner's backlog item "Rendered (WYSIWYG, Notion-like) editing mode" (gate 5). This file is the reference for the Rich view; the edits listed in §12 go into `EDITOR_SPEC.md` with the step that builds each behavior. Built on the local branch `feat/rich-view`, behind `rich.enabled`, until the Rich review gate (§3 "Rollout"), which turned it on by default.

Conventions: as `EDITOR_SPEC.md` (**MUST** / **SHOULD** / **MAY**, `Mod`, "Preview"). "E §n" = `EDITOR_SPEC.md`, "R §n" = `RENDERING_SPEC.md`.

---

## 1. Goals and non-goals

**Goals**

- A fifth view, **Rich**: write in a rendered document (headings at size, bold shown bold, tables as tables, math and diagrams drawn), close to the Preview's look, with the markdown source appearing only where the cursor is (Obsidian "live preview" / Typora style).
- **The markdown text stays the document.** Rich is another way to display and edit the same CodeMirror document: nothing is converted to a model and back, the file is never reformatted by opening it in Rich, and every byte typed is the byte saved.
- Everything that works in the Editor works in Rich, except the differences listed in §9: undo history, multi-cursor, find / replace, palette commands, formatting keys, lists, completion, insert picker, smart paste, folding, per-file state.
- Two Notion-like additions: a **slash menu** (§7) and **table grid editing** (§6).

**Non-goals (first version of Rich)**

- No block model (ProseMirror / Tiptap), no Notion databases, toggles, synced blocks, embeds.
- No block drag handles, no floating format toolbar (candidates for later, §11).
- No editing inside rendered math, Mermaid, raw HTML or front matter: they turn to source when entered (§5).
- No pixel-identical match with the Preview: same fonts, colors and spacing tokens, but Rich is laid out by CodeMirror (§8).

## 2. Model

- Rich is the **same `EditorView`** as the Editor (E §13.1: one view per window, one `EditorState` per tab) with a different set of extensions (a CodeMirror compartment): decorations hide or restyle markdown syntax, widgets replace some blocks. Switching Editor ↔ Rich reconfigures the view; the state (text, selections, undo history, folds) is untouched.
- Two sources of rendering:
  - **Inline and simple blocks** (headings, paragraphs, emphasis, code spans, links, lists, tasks, quotes, alerts, rules, code fences): drawn from the editor's own Lezer markdown tree, synchronously, on every keystroke. Viewport-only (as today's display plugins, E §5.4).
  - **Complex blocks** (tables, display math, Mermaid, raw HTML blocks, front matter): drawn from the HTML of the regular render pipeline (E §8.1, comrak → ammonia), matched to the source by `data-src-line` / `data-src-end`. Same output, same sanitizing, same caches as the Preview: Rich never renders raw HTML that ammonia hasn't cleaned. Only the render's **top-level** blocks are replaced: a table or `$$` block inside a list item or a quote stays styled source (its block is the list's). The footnote section isn't drawn (definitions stay styled text, §5).
  - **Images and inline math** (`![alt](src)`, `$x$`) are inline constructs drawn from the source (§4) with the Preview's rules: image paths resolved as the render's (`pome-file://`, remote images per E §7), TeX through the same Temml and cache. Images inside a replaced block (an HTML block, a table cell) come with its render HTML.
- A complex block's widget is used only if the render it comes from saw **the same source text** for that block (key = hash of the block's lines, like the diff keys of E §8). While a block's source differs from the last render (being typed, render pending), it is shown as styled source; there is no stale widget.
- Rich needs the render even with no Preview shown: in Rich the render pipeline runs as in Split (debounce E §8), its HTML goes to Rich instead of (or as well as) the preview iframe.

## 3. The view

- Views become: **Editor | Rich | Split | Preview** (status bar compact switcher, View menu, palette); Zen is a toggle over Editor or Rich (E §4.1), Rich gate G1.
- Shortcut: none by default since P1 (`Mod+1` / `Mod+2` became previous / next tab, `EDITOR_SPEC.md` §4.1; Rich gate G1 had `Mod+1` Rich, `Mod+2` Preview): the switcher, View menu, palette, `Mod+;` cycle, or a `keybindings.json` entry (`{"key": "cmd+1", "command": "view.rich"}`). Zen toggle `Mod+Alt+K Z`.
- Rich is per tab and remembered per file like the other views (E §6, §11); `defaultView` accepts `rich`; `--view rich` on the CLI.
- **Rich is the default view** (Rich gate G1, reversing the "one release later" plan): `defaultView` defaults to `rich` (Editor while `rich.enabled` is off), and `auto` picks **Rich instead of Editor** (`split` if the window is ≥ `1100px` wide, else `rich`). Users who want source by default set `defaultView: editor`.
- **Zen** over Rich is Rich without chrome; over the Editor, source. Zen over Rich uses the Rich column width (the Preview's, not `editor.wrapColumn`); Editor ↔ Rich keep Zen on; per-file state records the view and whether Zen is on (E §11).
- **Rollout**: Rich is built on the branch `feat/rich-view` (merged into `main` at the Rich review gate, `AGENTS.md` → Git conventions) behind the setting `rich.enabled` (default `false` while the phase was in progress, `true` from the gate, 2026-12-11). Off: no switcher menu item, View menu item or palette command; `--view rich`, `defaultView: rich` and a saved per-file `rich` view open as Editor. The setting stays after the gate as the way to turn Rich off.
- **Older versions**: a 0.1.x reading `view: rich` from per-file state drops it silently and opens the file in `defaultView` (`auto`: Split on a wide window), keeping the file's other state; `defaultView: rich` in settings shows the usual settings warning and uses `auto`. No error, no lost text; the `rich` choice itself is lost once 0.1.x rewrites the state. Checked in the spike (§14, 0.1.0) and accepted by the owner: only a downgrade produces these values.
- **Layout**: one pane, the text in a centered column whose width is the Preview's content width (R §2), the Preview's background and typography (§8). No gutter: no line numbers, no fold markers in a gutter (§9).
- **Outline**: the panel of E §5.6 (`Mod+Shift+E`) shows on the left as in Editor; the column is centered in the width left.
- **Switching keeps the position** (E §6): Editor ↔ Rich keep the top visible source line and the cursor; Rich ↔ Preview and Rich ↔ Split use the existing mapping (an editor pane is an editor pane, only heights differ).
- Split stays source + Preview. A "Rich + Preview" split is pointless and not offered.

## 4. Inline rendering and reveal

**Reveal rule**: the markdown markers of an inline span are shown when **any selection range** (every cursor of a multi-cursor) touches the span (cursor inside it or right at its edge); otherwise they are hidden. Spans are the smallest construct: in `**bold _it_**`, the cursor in `it` reveals `_ _` and `** **` (it is inside both).

| Construct | Rendered (cursor away) | Revealed (cursor touching) |
|---|---|---|
| `**bold**`, `_it_`, `~~strike~~` | styled text, markers hidden | markers shown, dimmed, styled text kept |
| `` `code` `` | code-span box | backticks shown dimmed inside the box |
| `[text](url "t")`, `[text][ref]` | link-colored `text` | whole source, `(url)` dimmed |
| `<https://…>`, bare autolink | link-colored URL | angle brackets shown |
| `![alt](src)` | the image, as its own line box if alone on its line (R image rules, `pome-file://`, remote image setting E §7) | source line above the image (the image stays) |
| `$x$`, `$$x$$`, `` $`x`$ `` | Temml MathML | source, the formula as a small popup under it (live while typing) |
| `[^1]` | superscript number (as in the Preview) | source |
| `:tada:` | emoji | source |
| inline raw HTML (`<kbd>`, `<br>`…) | source, dimmed (never rendered inline: it would need sanitizing per span) | same |
| hard break (two trailing spaces, `\`) | a dim `↵` at line end | the spaces / backslash |
| `\*` escapes | the character, backslash hidden | backslash shown |

- **Links**: a click places the cursor (editing first); `Mod+Click` follows the link (E §5.6 "follow link", same rules as Preview links E §7); hover shows the URL as a tooltip.
- **Cursor motion** is over source characters: hidden markers are revealed as soon as the cursor reaches the span, then the cursor steps through them one by one (so `Backspace` after `**` deletes a `*`, as in the Editor). No atomic jumps over markers.
- **Selection and clipboard**: selections are source ranges; copy copies the markdown (as in the Editor). Hidden markers inside a selection are revealed (the selection touches them), so what is copied is always visible.
- **Expected reflow**: revealing inline markers adds characters, so a paragraph may re-wrap as the cursor enters or leaves a span, and `↑` / `↓` keep their goal column in source characters, not pixels. Accepted (as in Obsidian / Typora); not a bug.

## 5. Blocks

**Line-prefix blocks** (the line stays text; the prefix is restyled):

| Block | Rendered | Source shown |
|---|---|---|
| ATX heading `## T` | heading size / weight / spacing of the Preview, `##` hidden | `##` when a cursor is on the line, dimmed, in the left margin (outdented, the text doesn't move) |
| Setext heading | heading style, the `===` line shown dimmed (small); exception: while a cursor is on an underline holding only `-` / `- ` (a list item being typed after a paragraph), the lines stay a paragraph and a list item line at normal size (the file and the Preview still read an h2) | always (rare; no hiding) |
| `- item`, `* item`, `+ item` | a bullet glyph per level (Preview style) | the marker when a cursor is on it (between line start and the item's text) |
| `1. item` | the number as typed | always |
| `- [ ] task` | a checkbox (click toggles, one undo step, as E §7 task boxes) | `[ ]` source when a cursor is on it |
| `> quote` | left bar + quote style, `>` hidden | `>` when a cursor is on the line |
| `> [!NOTE]` alerts | alert box with icon and title (R alerts), `[!NOTE]` line replaced by the title | the source line when a cursor is on it |
| `---` rule | a horizontal rule | the source when a cursor is on the line |
| fenced code | a code box (Preview code style), the language as a small label, content highlighted (the editor's fence grammars, E §5.4) and always editable as text; fence lines shown dimmed and small; the box's background is translucent so selections stay visible on it | fence lines full size when a cursor is on them |
| indented code | code box | always text |

Wrapped lines hang under their text (bullets, quotes, as E §5.4).

**Replaced blocks** (a widget stands for the block's lines; the source comes back when **any selection touches the block's lines**: click on it, arrows into it, find match, go to line, jump):

| Block | Widget |
|---|---|
| table | the editable grid of §6 (exception: the grid is the editing surface; source on demand) |
| display math `$$…$$`, ```` ```math ```` | Temml display math; revealed: source + the rendered result under it, updated with each render (E §8 debounce); a formula with an error keeps the last good result (message as tooltip) |
| ```` ```mermaid ```` | the diagram (Mermaid, lazy, cache of E §8), a small `mermaid` label in its corner on hover (it looks like an image otherwise); revealed: source + last good diagram under it, updated after render |
| raw HTML block (`<details>`, `<div align>`…) | the sanitized HTML of the render; links inside follow on `Mod+Click` only |
| front matter | the collapsed key / value table of E §7 |
| footnote definitions `[^1]: …` | kept as styled text (small, dimmed label `1`), not replaced |
| link reference definitions `[x]: url` | dimmed small text |

- Clicking a widget places the cursor at the start of its block's source (math, HTML) or, for Mermaid / images, at the start too; `Mod+Click` on a link inside a widget follows it. Double-click on an image or diagram opens the Preview's zoom viewer (R zoom); so a single click on one reveals the source only after the double-click delay (~350 ms). A click on a `<summary>` (front matter, `<details>`) opens / closes it instead of revealing the source (the cursor doesn't move); an open `<details>` stays open when its widget is drawn again (after a reveal, an edit of its body, a theme switch), for the window's session. `Mod+Click` / `F12` on an image's source zooms it in Rich (no switch to Split).
- Arrow keys: `↓` from the line above a replaced block enters its first source line (revealing it), `↑` from below enters its last line; the widget is never skipped as one unit, so every source line is reachable with the keyboard.
- A widget whose render failed (or is pending, §2) shows the styled source instead. An edit inside a block shows it as source until the render has seen the edit (no stale widget); blocks elsewhere keep their widgets, mapped.

## 6. Table grid editing

Delivered in two stages: first a table is a replaced block like display math (rendered table, source when a selection touches it, §5); the grid below comes in its own step. If the spike (§14) shows cell editing can't be made reliable, Rich ships with the first stage and the grid moves to §11.

- A table outside the cursor is a rendered grid (Preview table style). Clicking a cell (the cursor at the end of its content), or arrowing into the table, **edits that cell in place**: the cell shows its markdown source (inline reveal rule of §4 inside the cell); the other cells stay rendered. The grid is the table's own source lines styled as a grid (pipes and the delimiter row hidden, cells laid out as boxes): the editor's one caret and history edit the cell, so IME and undo are the Editor's; the caret is kept inside a cell (never drawn on a hidden `|`). Decided in the spike (§14): a nested cell field went out of step with the main history.
- Keys in a cell: `Tab` / `Shift+Tab` next / previous cell, its content selected (`Tab` in the last cell adds a row); `Enter` the cell below (in the last row adds a row); `↑` / `↓` the cell above / below, out of the table past the first / last row; `←` / `→` at a cell's edges move to the neighbouring cell, past the first / last cell leave the table; `Esc` selects the whole cell (drawn selected, no caret): then the arrows select the neighbouring cell (`↑` / `↓` out of the table past the first / last row, `←` / `→` stop at the row's ends), `Tab` / `Shift+Tab` keep it selected, `Enter` edits it (caret at its end), typing replaces its content, and `Esc` again leaves the table (cursor after it; a new line when the table ends the document). Select All (`Mod+A`) in a cell selects its content, pressed again the whole table (its source shown), then the whole document (E §5.1). A click lands in the cell box under the pointer. An open completion popup or snippet field takes `Tab` / `Enter` / arrows first (as in the Editor). `Backspace` / `Delete` at a cell's edge do nothing, and no deletion crosses a cell's pipe.
- Only top-level tables are grids (a table in a list item or a quote stays styled source, as its block does, §2).
- A `|` typed in a cell is written `\|`; `Shift+Enter` in a cell inserts `<br>` (shown as a line break in the grid, as source when the cell is edited). Pasted text is escaped the same way (pipes `\|`, line breaks `<br>`).
- Structure: while a cell is edited, hovering the table shows a thin `+` between rows / columns (inserts one) and a row / column handle opening a small menu (insert before / after, delete, column alignment left / center / right / none). Same operations in the palette (table commands, E §5.3).
- Every grid edit is a normal transaction on the document: undo / redo, multi-step undo grouping as for typing, dirty state, autosave. Cell edits change only that cell's text; structural operations (row / column / alignment) also run "Format table" on it, so the source stays aligned, and are one undo step each (never joined with typing).
- **"Edit table as source"** (palette, and `Mod+Enter` in a cell) reveals the whole table as markdown; leaving the table's lines brings the grid back.
- A table the grid can't represent faithfully (escaped pipes in code spans it can't split, ragged rows the renderer pads) still edits as a grid, writing only the cells the user changed; if a row can't be mapped to cells at all, the table falls back to source.
- Multi-cursor: a selection spanning several cells / the table edges shows the table as source (the grid has a single caret).

## 7. Slash menu

- In Rich, typing `/` at the start of a block (an empty line, or the start of an empty list item / quote line) with a single cursor opens the **insert picker** (E §5.3, the `;;` list and snippets) at the cursor. Typing filters it; `Enter` / `Tab` inserts; `Esc`, a space right after `/`, or a filter matching nothing leaves the typed text as is (`/usr/bin` at line start stays text).
- In an empty list item or quote line, a block item **turns the line into** the block (Notion): the marker is replaced (`- /h2` → `## `); a list item keeps the indentation and quote markers before it and takes its own marker (`> - /todo` → `> - [ ] `). Same with `;;` there.
- One undo restores the text before `/` (as `;;`).
- Look: the shared completion popup, its "Compact" rows (E §10): glyph, name, markdown pill.
- `;;` keeps working everywhere. The `/` trigger is Rich-only (in the Editor a leading `/` is too common in source). Setting `rich.slashMenu` (default on).
- Items gain short Notion-style aliases for filtering: `h1` `h2` `h3`, `todo`, `quote`, `code`, `math`, `table`, `callout` / `note`, `divider`, `toggle` (`<details>`); an alias typed in full ranks its item first (`note` → the Note alert, not the footnote).

## 8. Look

- Typography from the Preview's tokens (`mdv.css`): body font and size, line height, heading scale, link color, code font, table / quote / alert / code box styles, the three themes and their palettes (E §10). Rich applies them through a Rich stylesheet scoped to the editor (`.cm-rich …`), generated from or kept in step with `mdv.css`; the visual baselines (`npm run visual`) get Rich screenshots of the corpus to catch drift. The Rich harness (`app/visual/rich.html`, step 36) runs the app's editor (`createEditor`, its display compartment) with the Rich extension, fed each corpus document and its `pome-render` output: no Tauri, so nothing of the shell to mock.
- Proportional font for prose, monospace for code spans, fences and the source of revealed complex blocks.
- Revealed markers: the editor's syntax colors, dimmed; they never shift the line's text horizontally for line prefixes (`#`, `>` go in the left margin) and do shift it for inline markers (they are real characters).
- Spacing between blocks (margins of the Preview) comes from line decorations, so the cursor's line-based motion is unaffected. A blank line between blocks is short (about a block margin), except while a cursor is on it: then it has its full height, so the caret does.
- List bullets (disc, circle, square by level) and task checkboxes are drawn like the Preview's (its drawn rounded box, accent fill when checked).
- `preview.justify` and hyphenation are not applied in Rich (justified text moves while typing).

## 9. Commands and editor features in Rich

- All editor commands work and act on the source: formatting toggles (`Mod+B`…), headings, lists, block moves, line operations, multi-cursor, find / replace (a match inside a replaced block reveals it), go to line / heading, completion, insert picker, smart paste, image paste / drop (the image shows at once), task toggles.
- **Different in Rich**:
  - no gutter: line numbers, fold markers and diagnostics gutter hidden; diagnostics keep their underline;
  - folding: headings show a fold chevron in the left margin on hover (Notion toggle-heading feel), left of the revealed `##`, always shown while folded; a click folds / unfolds without moving the cursor; fold commands and persisted folds unchanged;
  - rectangular (column) selection is unavailable (proportional text has no columns): `Alt+Shift+drag` and middle-drag act as normal selection (there are no column-selection keys, E §5.1); an existing column selection is already one range per line and stays as is;
  - rulers, indent guides, whitespace rendering, `editor.wrapColumn`, `editor.headingSizes` do not apply (the column width is the Preview's);
  - context lines (E §5.4) apply in source lines, a tall widget counts as one line.
- Status bar: same items (line / column refer to the source).
- The cursor marker / scroll sync / jump to source (E §9) don't apply (no Preview pane). "Reveal in preview" switches to Split.

## 10. Performance, reliability, accessibility

- **Typing**: key press to screen < 16 ms in Rich on the 2 000-line corpus documents (inline decorations: viewport only, incremental on the Lezer tree; no render work on the keystroke path).
- **Switch** Editor ↔ Rich < 100 ms on a 2 000-line document (reconfigure + first viewport decorations).
- Complex block widgets appear within the render latency of E §8 (debounce + < 50 ms); a widget unchanged between renders is kept as is (no flicker, no re-highlight, no re-run of Temml / Mermaid).
- **Bundle**: the Rich extension, its stylesheet and the grid are loaded on first use (E §13.1); Temml / Mermaid / highlight.js load in the main window only when a Rich document needs them. Main bundle growth ≤ 5 KB.
- **Memory**: Rich in a window adds the math / diagram engines to the main webview when used; target: Rich on a typical 2 000-line doc ≤ the Split target (E §13), measured with `npm run e2e:memory`.
- **Large files**: above the preview-pause threshold (E §13, 5 MB) complex blocks show as styled source (no render), with a tab banner ("Large file: math, diagrams and tables are shown as source in Rich"; no "Render anyway" in Rich); inline rendering stays (viewport-only).
- **Accessibility**: the editable text is still text for screen readers; widgets get `aria-label`s (table grid: a real `table` with header cells; math: its MathML; diagram: "Mermaid diagram, N lines of source"); reduced motion: no fade on reveal. A setting `rich.revealAll` (default off; command Rich: Toggle Reveal All Markers, `rich.toggleRevealAll`, `EDITOR_SPEC.md` §11) shows all markers as if the cursor touched every span and line (dimmed inline markers, `#` / `>` in the margin, list and task markers, fence lines, rules and alert titles as source), keeping the drawn images, inline math, emoji, footnote numbers and complex blocks (useful to learn / check the source, and for screen readers).
- **Security**: Rich renders raw HTML only from the sanitized render output (§2); images via `pome-file://` with the same restrictions as the Preview; Mermaid `strict`. The main window's CSP may need `pome-file:` in `img-src` → check against `scripts/check-release.mjs`.

## 11. Later (not in the first version of Rich)

- Block handles (drag to move blocks, "turn into" menu), floating format toolbar on selection.
- Editing math with a live side-by-side preview popup for display math; inline image resizing.
- HTML → markdown paste (backlog E §5.3) matters more in Rich: SHOULD come with it or soon after.
- Rich inside Split (Rich + Preview) if real use asks for it.

## 12. Spec edits when adopted

- E §1: replace the non-goal "No WYSIWYG editing in the preview" with "Rich view: rendered editing of the source (`RICH_SPEC.md`); the Preview stays read-only".
- E §4.1 Zen (keeps the rendering of the view it was entered from, width from Rich), §6 Views (five views, switcher, `Mod+5`; `defaultView: auto` → `rich` below `1100px` one release later, §3), §3 CLI (`--view rich`), §11 settings (`rich.enabled`, `rich.slashMenu`, `rich.revealAll`), §13 targets (Rich rows), §13.1 (lazy Rich bundle), §14 (prose mode partly delivered by Rich: note it).
- Done with the steps: E §1, §3, §4.1, §6, §11 `rich.enabled`, §13.1 (33–35); E §11 `rich.slashMenu` / `rich.revealAll`, §13 Rich rows, §13.4 Rich baselines, §14 prose mode note (36).
- Done at adoption (2026-12-07): `dev/PLAN.md` backlog line → Phase 8; `DECISIONS.md`: the model choice (CM6 decorations over source, not a block editor) and the phase order.

## 13. Owner decisions (2026-12-07)

1. Shortcut `Mod+5`, `Mod+1…4` unchanged (§3; replaced at Rich gate G1: `Mod+1` Rich, `Mod+2` Preview; no default key since P1). Name: **Rich** (chosen over Live, which clashes with the Preview's "live update", E §8).
2. Zen keeps the rendering of the view it was entered from (§3).
3. `Shift+Enter` in a table cell inserts `<br>` (§6).
4. Click on an image / diagram edits (cursor to its source), double-click zooms (§5).
5. `defaultView: auto` picks Rich instead of Editor below `1100px` (§3), from the release after Rich is on by default.
6. A heading's revealed `##` goes in the left margin, the text doesn't move (§5).
7. Rich is Phase 8, before Windows / Linux (Phase 10): the owner uses macOS daily, and Phase 10's per-engine CI / visual baselines then cover Rich in one pass.
8. ~~Trunk-based with `rich.enabled` rather than a long-lived feature branch.~~ Changed 2026-12-08: one local branch `feat/rich-view` for the phase, still behind `rich.enabled` (§3 "Rollout"), to skip the PR / CI round trip per step.
9. Tables ship as a source-revealing block first; the grid is a separate step (§6).

## 14. Risks and a first spike

The first step of the phase SHOULD be a spike (one session; prototype code on a throwaway branch off `feat/rich-view`, only its findings kept) that answers:

| Risk | Check | If it fails |
|---|---|---|
| Lezer and comrak disagree on block boundaries (lazy continuation, HTML blocks, lists) → widget mapped to wrong lines | run both on the render corpus, compare top-level block line ranges | complex blocks keyed on comrak ranges only, Lezer for inline only |
| Cursor motion / IME around hidden markers and block widgets in WKWebView (CodeMirror replace decorations) | Japanese / accented input next to `**`, arrows into a math block, `↑`/`↓` across a tall Mermaid widget | reveal whole lines instead of spans (Typora-like) |
| Grid cell editing inside a CodeMirror widget (focus, IME, undo grouping) | a cell editor prototype: typing, IME, undo, `Tab` | cells edit through the main editor selection (cursor placed in the hidden source, grid redrawn), no nested field |
| Key-to-screen with decorations on a 2 000-line rich document | `bench/` keystroke script in Rich | coarser decoration updates (per changed block) |
| Main-window memory with Temml / Mermaid / hljs loaded | `e2e:memory` with Rich on `mixed-2000` | draw complex widgets in the preview iframe and reuse its DOM / SVG |
| WebKitGTK (Phase 10 engine, never checked: step 05 VM skipped) can't handle hidden markers / IME | the inline-reveal prototype in the UTM Linux VM, functional only (VM timings not trusted) | note for Phase 10; same fallback as the WKWebView row |
| 0.1 breaks on a `rich` view in state / settings | a 0.1.0 build reading them (§3 "Older versions") | 0.1.x fix before Rich ships |

The spike ends with a go / no-go and the fallbacks chosen, written in `DECISIONS.md`; the later briefs are adjusted to it.

**Spike result (step 32, 2026-12-08): go.** Block ranges agree except by construct (HTML block groups, `$$`, footnotes: handled in 34); span reveal and dead keys work in WKWebView (Japanese and press-and-hold left to the owner); the grid uses the fallback approach (cells edited through the main selection, §6); typing p95 unchanged by the decorations; memory with the engines below Split; WebKitGTK left to the owner's VM check and Phase 10; 0.1.x reading `rich` accepted as is (§3). Details: `DECISIONS.md` (32).
