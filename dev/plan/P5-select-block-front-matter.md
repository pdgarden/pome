# P5 — `Mod+A` by block, front matter comments

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/P5-select-block-front-matter.md`"*.

## Goal

`Mod+A` inside a block selects that block first and the document when pressed again, as a table cell already does in Rich. The front matter table shows the comments written after values, so `color: #fff` (a comment in YAML, hence an empty value) no longer looks like lost text.

## Read first

- `dev/spec/EDITOR_SPEC.md` §5.1 (selection), §7 (front matter), §8.1 step 2; `dev/spec/RICH_SPEC.md` §5 (front matter widget), §6 (keys in a cell)
- Earlier decisions: **10** (formatter, front matter), **18** (selection commands), **35** (`Mod+A` in a cell): `grep "· 10 ·\|· 18 ·\|· 35 ·" dev/notes/decisions/*.md`
- Code: `app/src/edit-commands.ts` (`selectAllScope`, `selectAllScoped`), `app/src/rich/grid.ts` (`cellScope`, `gridAt`), `app/src/math-block.ts`, `app/src/front-matter.ts`, `app/src/headings.ts` (`frontMatterEnd`), `crates/pome-render/src/front_matter.rs`, `crates/pome-render/src/sanitize.rs`, corpus documents `10`–`12`, `18`, `19`

## Scope

- In:
  - **`Mod+A` by block**, in the Editor and Rich, with a single selection. Each press goes one level up; the selection already on a level (or past it) goes to the next:

    | Cursor in | 1st press | then |
    |---|---|---|
    | fenced code, Mermaid, math block (`$$` or ```` ```math ````), front matter | the content between the fences | the document |
    | indented code | the block | the document |
    | alert, quote | the whole block, its `>` included | the document |
    | table, Rich | the cell | the table, then the document |
    | table, Editor | the table | the document |
    | anything else (paragraph, heading, list, raw HTML) | the document | |

    - Nested: the innermost block first, then each block around it (code in a quote: the code, the quote, the document). For nested quotes, the outermost quote is one level.
    - Empty content (a fence with nothing in it): that level is skipped. A cursor on a fence line counts as inside its block.
    - Several cursors, or a selection reaching outside the block: the document at once, as today.
    - Text fields (find, finder, palette) unchanged.
  - **Front matter comments**: for a top-level key, a comment at the end of its line is shown after the value in muted text, with its `#`. `status: draft # to review` → `draft` `# to review`; `color: #fff` → `#fff`, muted. YAML and TOML; the same table in the Preview and Rich.
- Out (later steps / backlog, don't build): comments alone on their line and comments inside nested values; guessing that `#fff` was meant as a value; `Mod+A` levels for list items or sections (Expand Selection does it).

## Acceptance criteria

- [ ] Every row of the table above, in both views; `Mod+C` after the first press in a code block copies the code without its fences.
- [ ] In Rich, selecting the whole table keeps it readable (source shown, as for any selection crossing cells) and the third press takes the document.
- [ ] A `#` inside a quoted string (`"a # b"`), or without a space before it (`a#b`), is not a comment; escaped quotes and TOML literal strings are handled; the text is escaped in the HTML.
- [ ] A document without front matter comments renders byte for byte as before (snapshots).
- [ ] `npm run ci:local -- --visual` green.

## Tests

- vitest on `EditorState`: each table row, nesting, unclosed fence at the end of the document, empty fence, several cursors, CRLF; Rich cell → table → document.
- Rust: unit tests of the comment scanner (quotes, escapes, no space, block scalars `|` / `>`, multi-line strings, duplicate `#`), a property test (never panics), corpus snapshots with comments in YAML and TOML.

## Owner check

- `⌘A` once, twice (three times in a Rich table) in: a code block, an alert, a table, a paragraph.
- A front matter with `status: draft # to review` and `color: #fff`: open the table in Preview and in Rich. Clear that the muted text is a comment?

Checked by Claude: every level of the table on editor states, the three presses in a Rich table and the open front matter table (Preview, Rich, GitHub light) in Playwright's WebKit. Left for the owner, in the rebuilt `.app`:

- The presses above with the real `⌘A` and from **Edit → Select All**, in Editor and in Rich.
- `⌘A` then `⌘C` in a code block inside a list: pasted elsewhere, the first line has no indentation, the next ones keep the list's. Right for you?
- The muted comments in the dark and Solarized themes.

## Notes and pitfalls

- The scopes are a facet: the general one goes in the editor's extensions, with the cell scope ahead of it. `Mod+A` in a cell that is already selected must reach the table level, which `cellScope` gives up to by returning `null`.
- Large documents: resolve the tree at the cursor only, never the whole document.
- The YAML parser drops comments: scan the raw lines beside it, and only trust a line whose key matches a parsed top-level key. A line inside a block scalar or a multi-line string is not a key line. When in doubt, show nothing.
- Check that ammonia keeps the comment's element and class.

## Finish

- Spec: E §5.1 (select all by block), E §7 (comments), Rich §6 (`Mod+A` third level); `docs/guide.md` if it covers either. One line each in `dev/notes/DECISIONS.md`.
- Complete the **Owner check**; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log, next step P6.
- `npm run ci:local`, then commit on `feat/phase-9.6`: `feat(editor): select all by block, front matter comments (step P5)`. Don't push.
