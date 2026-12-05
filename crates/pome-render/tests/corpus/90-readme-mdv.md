# markdown_viewer

`mdv` CLI: render a markdown file as a GitHub-styled HTML page and open it in the browser.

<details>
<summary>Features</summary>

- **Style**: GitHub markdown look, comfortable reading width, light/dark theme (follows the OS, or forced from the toolbar)
- **Navigation**
  - table of contents (up to h3), a fixed sidebar on wide screens, highlights the current section
  - VS Code-like minimap on the right: click or drag to scroll, hover to see the section name
  - find in page, with every match marked on the minimap
  - heading links: hover a heading, click `#` to copy its link
  - reading progress bar
- **Code blocks**
  - syntax highlighting (highlight.js, GitHub themes), language label, copy button
  - optional line numbers
  - rulers at columns 80 and 120, shown only when lines reach them
  - long lines scroll inside the block; per block, Wrap or Expand beyond the text width (`w` switches all blocks, remembered)
- **Content**
  - tables keep the text width and scroll in their own box, with a sticky header row; Expand widens a table beyond the text width (`e` switches all tables, remembered); column widths adapt to their content (short columns stay on one line, text columns get a readable width)
  - GitHub alerts: `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`
  - task lists, math (`$…$`, `$$…$$`, rendered as MathML), footnotes previewed on hover
  - ```` ```mermaid ```` diagrams; click a diagram or an image to zoom and pan
  - print stylesheet
- **Output**: a single HTML file at `$TMPDIR/mdview/<hash>/<name>.html`, one folder per source file. CSS is embedded; highlight.js and mermaid load from a CDN, so they need an internet connection

</details>

## Install

Requires [pandoc](https://pandoc.org/installing.html) (`brew install pandoc` / `apt install pandoc`), and python3 for `--watch`. Works on macOS (`open`) and Linux (`xdg-open`).

Add an alias to your `~/.zshrc` or `~/.bashrc` pointing at the script in your clone of this repo:

```shell
alias mdv="$HOME/path/to/ml4-rd-apps/markdown_viewer/mdv"
```

Or put it on your `PATH` with a symlink: `ln -s "$PWD/markdown_viewer/mdv" ~/.local/bin/mdv` (from the repo root).

## Usage

```shell
mdv README.md
mdv --watch notes.md       # serve on localhost, rebuild on save, the page reloads at the same place (Ctrl-C to stop)
MDV_LANG=fr mdv notes.md   # page language, used for hyphenation (default: en)
MDV_JUSTIFY=1 mdv notes.md # justify paragraphs
```

Keyboard shortcuts in the page (`?` shows them):

| Key | Action |
|---|---|
| `/` | find in page, `Enter` / `Shift+Enter` for next / previous match |
| `j` / `k` | next / previous heading |
| `t` | toggle table of contents |
| `m` | toggle minimap |
| `l` | toggle line numbers in code |
| `w` | code blocks: scroll, wrap, full width |
| `e` | tables: text width, full width |
| `d` | theme: auto, light, dark |
| `Esc` | close find, help or zoom |

The toggles and theme are remembered between pages.

## Customize

- `assets/mdv.css`: page style, reading width (`--measure`), colors of both themes
- `assets/mdv.js`: page behavior (code blocks, TOC, minimap, find, zoom, theme, live reload)
- `assets/header.html`: highlight.js, theme switch
- `assets/github-markdown.css`: [github-markdown-css](https://github.com/sindresorhus/github-markdown-css) (MIT)
