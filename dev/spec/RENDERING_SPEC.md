# Markdown rendering specification

Specification of the **view / rendering** part of a markdown editor, derived from the features of `mdv` (`markdown_viewer/`).
It describes *what the rendered view must do*, not how `mdv` builds it (pandoc + `mdv.js`), so it can be reimplemented in an editor preview pane.

Reference implementation: `assets/mdv.js` (behavior), `assets/mdv.css` (style), `assets/header.html` (theme, highlighting), `assets/github-markdown.css` (base GitHub style).

Conventions: **MUST** = required for parity with `mdv`; **SHOULD** = recommended; values in `code` are the ones used by `mdv`.

---

## 1. Markdown dialect

The renderer MUST support GitHub Flavored Markdown, plus the extensions below.

| Feature | Syntax | Rendering |
|---|---|---|
| GFM base | headings, emphasis, lists, links, images, blockquotes, `---`, inline code, fenced code, strikethrough, autolinks, raw HTML | GitHub style (`github-markdown.css`) |
| Tables | GFM pipe tables, with `:--` / `:-:` / `--:` alignment | see §8 |
| Task lists | `- [ ]` / `- [x]` | checkboxes (read only): rounded square in the theme's colors (checked: accent fill + white check), same on every OS, kept filled in print |
| GitHub alerts | `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]` | see §9 |
| Math | `$…$` inline, `$$…$$` display | MathML, see §10 |
| Footnotes | `[^id]` and `[^id]: text` | notes at the end + hover preview, see §11 |
| Mermaid | ```` ```mermaid ```` fence | diagram, see §12 |
| Heading IDs | automatic, GitHub-style slugs | used by TOC, anchors, links |

Relative image paths MUST resolve against the markdown file's folder.

## 2. Page layout and typography

- **Reading column**: centered, max width `52em + 80px` (`--measure: 52em`, about 100 characters a line), padding `56px 40px 120px`; under `700px` wide, padding `32px 16px 80px`.
- **Text**: `17px`, line height `1.7`, GitHub font stacks.
- **Hyphenation**: automatic on paragraphs, list items, blockquotes, definitions, using the document language (setting, default `en`).
- **Justify** (option; on by default in pome, setting `preview.justify`, off in `mdv`): justifies paragraphs, list items, blockquotes, definitions.
- **Scrolling**: smooth; headings keep a `24px` margin from the top when scrolled to.
- **Regions** (responsive, by available width):
  - `≥ 1000px`: minimap on the right, `110px` wide (§13).
  - `≥ 1300px`: TOC as a fixed left sidebar, `300px` wide (§6). Below that, the TOC sits at the top of the document.
  - The reading column is centered in the space left between TOC and minimap.
- Display math MUST scroll horizontally rather than overflow the page.

## 3. Theme

- One list of color themes (`EDITOR_SPEC.md` §10, P2): **system** (GitHub light or dark, following the OS, live when the OS theme changes), **GitHub light**, **GitHub dark**, **Solarized light**, **Solarized dark**, **Catppuccin Latte** (light), **Catppuccin Mocha** (dark), **Flexoki light**, **Flexoki dark**, **Gruvbox light**, **Gruvbox dark**. `d` switches light / dark within the family (`EDITOR_SPEC.md` §10). Each entry resolves to an appearance (light / dark: the stylesheets' own media rules for `system`, forced otherwise) and a palette.
- Colors are defined as tokens for both themes (page background, text, muted, accent, border, UI background, hover, shadow, rulers, find highlights, minimap colors). Light theme = GitHub light, dark = GitHub dark (`#0d1117` background, `#4493f8` accent). The other entries use the same tokens with their palette's values: highlight.js's base16 roles in its colors, Mermaid's `base` theme with its variables.
- The theme applies to everything: prose, syntax highlighting (highlight.js GitHub / GitHub Dark), Mermaid diagrams (re-rendered with `default` / `dark` theme), minimap.
- A forced theme MUST be applied before the first paint (no flash of the wrong theme).
- The mode is remembered (§17).

## 4. Headings and anchor links

- Every heading has an ID.
- On hover (or keyboard focus), a `#` link appears in the left margin of the heading.
- Clicking it: updates the URL hash (no new history entry), scrolls to the heading, copies the full link to the clipboard, shows the toast "Link copied".

## 5. Document chrome

- **Toolbar**, fixed top right (left of the minimap): Help (`?`) only. No theme button (it is in the status bar, key `d`) and no find button (`/`, `Mod+F`, palette).
- **Reading progress bar**: `2px` accent bar at the very top, width = scroll position / max scroll.
- **Toast**: small message at the bottom center, visible `1.4s`, used to confirm toggles ("Minimap hidden", "Code: wrap", "Theme: Solarized Dark", "Link copied"…).
- **Help overlay** (`?`): modal listing the keyboard shortcuts (§16); closes on backdrop click, `?` or `Esc`.

## 6. Table of contents

- Built from headings h1 to h3, titled "Contents". Absent if the document has no headings.
- Nested list with tree lines; top-level entries bold, deeper levels slightly smaller.
- **Active section**: the link of the last heading whose top is at most `80px` from the top of the view is highlighted (accent color, left bar, bold). Updated on scroll.
- In sidebar mode, the TOC scrolls by itself to keep the active link visible (recentered when within `48px` of its edges).
- Toggle with `t` (hides it in both modes), remembered.

## 7. Code blocks

- **Highlighting**: by the fence language (highlight.js), GitHub themes. Without a language, auto-detection. If the highlighter is unavailable, plain text.
- **Font**: monospace `14px`, line height `1.5`.
- **Language label**: shown at the top right of the block. Space is reserved so the first line ends before the label instead of running under it.
- **Toolbar** (top right, buttons visible on hover / focus): `Wrap`, `Expand`, `Copy`.
  - `Copy` copies the code text, label becomes "Copied" for `1.2s`. Clipboard API, with a fallback.
  - `Wrap` and `Expand` are only offered on blocks whose lines don't fit (or already in that mode). `Expand` only on top-level blocks (not inside lists, quotes…).
  - Active mode button is shown pressed (accent color).
- **Modes** (per block, exclusive):
  - *scroll* (default): text width, long lines scroll horizontally inside the block;
  - *wrap*: lines wrap (break anywhere if needed);
  - *wide*: the block grows beyond the text width, centered on the text column, as wide as its content, at most `min(1400px, free width − 48px)`, at least the text width.
  - `w` cycles every block: scroll → wrap → wide (remembered, and applied to blocks on load). Per-block choices are not remembered.
- **Line numbers**: gutter on the left, not selectable, not copied; toggled for all blocks with `l` (remembered); hidden in wrap mode.
- **Rulers**: faint vertical lines at columns 80 and 120, each shown only if the block has a line longer than that column.

## 8. Tables

- Each table sits in its own scroll box (both directions), max height `85vh`, so wide tables never overflow the page.
- **Sticky header row**, with a `2px` bottom border.
- **Cells**: `15px`, line height `1.5`, top aligned, hyphenated; header cells left aligned unless the markdown sets an alignment; row highlight on hover.
- **Column widths from content** (longest cell text of each column):
  - `≤ 20` characters: no wrapping in that column;
  - `21–80`: header min width `10em`;
  - `> 80`: header min width `18em` (readable prose column).
- Inline code containing `/` (paths) may break after each `/`.
- **Expand** button (top right, on hover), offered only when the table doesn't fit (or is already wide), top-level tables only: same *wide* behavior as code (§7). `e` toggles all tables between text width and full width (remembered).

## 9. GitHub alerts

- The five kinds (Note, Tip, Important, Warning, Caution) render as GitHub alerts: colored left border and colored title with the kind name, per GitHub's colors in both themes.

## 10. Math

- Rendered as MathML, natively by the browser (no external download). Inline and display; display formulas scroll horizontally when too wide.
- A formula with a TeX error shows its source, muted, with the error message as tooltip; it never breaks the block.

## 11. Footnotes

- Standard rendering: superscript reference, notes listed at the end with back links.
- **Hover preview**: hovering a reference shows a popover with the note content (back links removed), below the reference, centered on it, kept `8px` from the left edge and from the minimap, max width `min(440px, 90vw)`.
- The popover stays while the pointer is over it, and hides `200ms` after leaving reference and popover.

## 12. Mermaid diagrams

- ```` ```mermaid ```` blocks render as SVG diagrams, centered.
- Re-rendered when the theme changes (Mermaid `default` / `dark` theme).
- If the Mermaid library can't load (offline), the source is shown as muted monospace text. Render errors of one diagram MUST NOT break the page: that diagram shows its source, muted, with the error message as tooltip.
- Click a diagram to open the zoom viewer (§14).

## 13. Minimap

VS Code-like overview of the whole document, on the right (`≥ 1000px`, toggle `m`, remembered).

- **Drawing** (canvas, scaled to the document width including expanded blocks):
  - text lines as thin bars, headings in accent color and thicker, code text darker;
  - code block backgrounds, tables / diagrams / images as blocks;
  - blockquote and alert left borders in their color; horizontal rules;
  - find matches as marks on the right edge (§15).
  - UI elements (toolbars, line numbers, anchors, popover, sidebar TOC) are not drawn.
- **Slider**: shows the visible part of the page; darker on hover / drag.
- If the drawing is taller than the screen, it scrolls along with the page proportionally (like VS Code).
- **Interaction**: click outside the slider jumps there (centered); drag scrolls the page; hovering shows the name of the section under the pointer as a tooltip.
- Redrawn (debounced `80ms`) on: resize, theme change, toggles, code / table mode change, find, content size changes (images loading, diagrams rendering…). Canvas size is capped for very long documents.

## 14. Zoom viewer (images, diagrams)

- Click an image (not inside a link) or a Mermaid diagram: opens a full-screen overlay (dark backdrop) with the item on a page-colored stage.
- Initial fit: within `90%` of the width and `85%` of the height, upscaled at most `×2` for images, `×6` for diagrams.
- Wheel zooms around the pointer (`×0.05` to `×40`); drag pans; double-click resets the fit.
- Closes with the `×` button, `Esc`, or a click on the backdrop that is not a drag.
- Hint at the bottom: "scroll to zoom · drag to pan · double-click to reset".

## 15. Find in page

- Opened with `/` (or `Mod+F`, palette): small panel under the toolbar with input, counter, previous / next / close buttons.
- Case-insensitive substring search over the rendered text, debounced `120ms`. Excludes UI (toolbars, line numbers, anchors, popover) and diagrams. Capped at `5000` matches.
- All matches highlighted; the current one in a stronger color (CSS Custom Highlight API; fallback: text selection).
- The first current match is the first one at or below the top of the view. Counter `n/N`, `0/0` when none.
- `Enter` / `Shift+Enter` (or buttons): next / previous, wrapping around. The current match is scrolled into view (placed at 1/3 of the height when near the edges), including horizontal scroll inside code blocks and tables.
- Matches are marked on the minimap.
- `Esc` or `×` closes the panel and clears the highlights.

## 16. Keyboard shortcuts

| Key | Action |
|---|---|
| `/` | find in page |
| `Enter` / `Shift+Enter` | next / previous match (in the find input) |
| `j` / `k` | next / previous heading (h1–h3) |
| `t` | toggle table of contents |
| `m` | toggle minimap |
| `l` | toggle line numbers in code |
| `w` | code blocks: scroll → wrap → full width |
| `e` | tables: text width ↔ full width |
| `d` | light / dark side of the color theme (§3) |
| `?` | help |
| `Esc` | close, in priority order: zoom, help, find |

- Shortcuts are ignored with `Cmd` / `Ctrl` / `Alt`, while typing in an input / textarea / contenteditable, and while the zoom viewer is open.
- `j` / `k`: next = first heading more than `30px` below the top; previous = last heading above the top. Repeated presses within `800ms` chain from the last target (so fast presses don't stall during the smooth scroll).
- Each toggle confirms with a toast.

## 17. Persisted preferences

Remembered across documents (browser `localStorage`, prefix `mdv-`); failures to read / write MUST be silent. In pome these are settings (`EDITOR_SPEC.md` §7, §11), and the theme is the app's `theme` setting only (§3): no `theme` key is kept here.

| Key | Values | Default |
|---|---|---|
| `no-toc` | `1` / `0` | TOC shown |
| `no-map` | `1` / `0` | minimap shown |
| `ln` | `1` / `0` | no line numbers |
| `code-mode` | `""` (scroll), `wrap`, `wide` | scroll |
| `table-wide` | `1` / `0` | text width |

## 18. Print

- Printed in the light theme, whatever the screen theme (restored after).
- Hidden: TOC, minimap, toolbar, find, progress bar, popover, toast, block toolbars, heading anchors.
- Full page width, text `11pt`; code wraps, no rulers, no line numbers, no language label; tables shown entirely (no scroll box); expanded blocks back to normal width.
- No page break inside code blocks, tables, diagrams, images, quotes, alerts; no break right after a heading.

## 19. Updates and position

- When the content is re-rendered (in `mdv`: `--watch` rebuild + page reload), the view MUST come back to the same scroll position, after diagrams have rendered and images have loaded.
- The view MUST work offline, except syntax highlighting and Mermaid, which degrade gracefully (§7, §12).

---

## 20. Notes for the editor preview

Points where an editor preview pane must differ from the standalone `mdv` page:

- **Container, not viewport**: breakpoints (`700` / `1000` / `1300px`), fixed elements (TOC sidebar, minimap, toolbar, progress bar, zoom, help) and the wide-block max width should be relative to the preview pane. Simplest way: render the preview in an `iframe`, which is its own viewport (chosen by `EDITOR_SPEC.md` §7).
- **Shortcuts scope**: the single-letter shortcuts MUST only apply when the preview has focus, never while typing in the editor. Consider a preference to move them under a modifier.
- **Re-rendering**: instead of file rebuild + reload, re-render on edit (debounced), keeping scroll position, open find query and its highlights, footnote / zoom state closed, and the global modes (§17). Per-block Wrap / Expand choices are lost on reload in `mdv`; the editor SHOULD keep them when the block is unchanged.
- **Cost**: Mermaid, highlighting and minimap redraw SHOULD only re-run for changed blocks.
- **Not in `mdv`, to specify separately**: editor ↔ preview scroll sync, click-in-preview to jump to source, split / preview-only / editor-only layouts.
