# Changelog

All notable changes to pome. Versions follow [SemVer](https://semver.org); release candidates are tagged `vX.Y.Z-rc.N`. Sections after the first are generated from the commit log by `npm run release:prepare` (git-cliff), then edited.

## 0.6.0 — 2026-12-24

An outline panel, six more color themes and a theme picker, recent folders. macOS only (12+, universal). Not notarized: see [First open](docs/guide.md#first-open).

### Features

- **Outline** (`⇧⌘E`): the document's headings on the left of the Editor and Rich, the section you are in marked; click one to go there, drag the panel's edge to resize it. See [Views](docs/guide.md#views).
- **Color themes**: Catppuccin (Latte, Mocha), Flexoki and Gruvbox, light and dark, diagrams and code included.
- **Change Color Theme…**: the window takes each theme as you move through the list; `Return` keeps it, `Esc` goes back to yours.
- **Reopen a closed window** with its tabs: `⌘R` lists the folders closed last, **Window → Reopen Closed Window** takes the last one.
- **Select by block**: `⌘A` selects the code block, math block, front matter, table, quote, alert or `<details>` around the cursor first, then the document.
- **Front matter comments** are shown in grey next to their value.

### Changed

- `⌥⌘K` `T` (or `D` in the preview) switches between the light and the dark side of your theme, instead of going to the next theme.
- `⌘R` lists folders only; recent files are in the finder and in **File → Open Recent**.
- The palette has one entry for color themes; a key bound to a single theme still works.
- `"preview.remoteImages": "block"` also stops video and audio from the web.

### Fixes

- Clicking an image that links to a web page, in Rich, no longer replaces the app with that page.
- Find in the preview no longer leaves traces of earlier matches.
- The finder's search finds a hidden file when its whole path is typed.

## 0.5.0 — 2026-12-21

Settings: easier to edit in `settings.json`, or changed from a list. macOS only (12+, universal). Not notarized: see [First open](docs/guide.md#first-open).

### Features

- **Change Setting…** (menu **pome**): every setting with its value and description; `Return` turns it over or asks for the new value, applied at once. Your comments in the file are kept. See [Settings](docs/guide.md#settings).
- **Mistakes underlined** as you type in `settings.json` and `keybindings.json`; point at one to see what is wrong, or at a setting's name for its description, values and default.
- **Better suggestions** in `settings.json`: a setting is written with its default value, ready to be replaced; installed fonts, languages and views are suggested.
- **Default Settings**: every setting with its description and default, in a read-only tab.
- **Modified Settings** and **Reset Setting to Default…**: the settings you changed; `⌘⌫` puts a default back.
- **View menu**: line numbers, heading sizes, whitespace and Rich markers can be switched there, checked when on, with word wrap and scroll sync.

### Changed

- `settings.json` and `keybindings.json` are no longer auto saved: changes apply when you save (`⌘S`).
- A new `settings.json` starts nearly empty; the full list is in Default Settings.

### Fixes

- The message about a wrong setting goes away once the setting is fixed, and no longer piles up.
- Picking a suggestion in `settings.json` no longer leaves a stray quote.
- A `settings.json` or `keybindings.json` that is a symbolic link stays one; a link to a missing file is reported.

## 0.4.0 — 2026-12-19

The finder: one popup to find, browse, preview, open and create files, in place of Quick Open. macOS only (12+, universal). Not notarized: see [First open](docs/guide.md#first-open).

### Features

- **Finder** (`⌘P`): the files and folders under the window's folder with a preview, in two modes: **browse**, one folder at a time, and **search**, in every folder (`⌘U` switches, `finder.defaultMode`). `plan:42` opens at a line, `@intro` lists the headings. See [Finder](docs/guide.md#finder).
- **Create files** from the finder: type a path and `⌘Return` (missing folders created, `.md` added); `⌘P` twice, or `⌥⌘K` `N`, starts in the current file's folder.
- **Current file**: `⌃G`, or `⌘P` again, selects it in its folder; paths opened before are suggested in grey (`→` accepts).
- **`.pomeignore`**: hides files from pome only, same format as `.gitignore`. `pome --suggest-ignore [folder]` prints the big folders worth hiding (`--paths >> .pomeignore` adds them).
- **Settings**: `finder.showGitignored`, `finder.showTrackedDotFolders`, `finder.showDotFiles`, `finder.extraExtensions` list more files.

### Changed

- Quick Open is replaced by the finder (same `⌘P`).
- Opening pome from the Dock opens the last folder used, with its tabs.

## 0.3.0 — 2026-12-12

Polish: tab and window keys, a window bar, one list of color themes, an emoji popup. macOS only (12+, universal). Not notarized: see [First open](docs/guide.md#first-open).

### Breaking

- **Themes**: `theme` is now one of `system` (GitHub, light or dark as macOS is), `github-light`, `github-dark`, `solarized-light`, `solarized-dark`; `theme.light` / `theme.dark` and `auto` / `light` / `dark` are gone. Your `settings.json` is migrated at the first start, comments kept.
- **Keys**: `⌘1`–`⌘4` now move between tabs and windows; views have no digit key by default (`⌘;` cycles them, or bind one in `keybindings.json`).

### Features

- **Tabs and windows**: `⌘1` / `⌘2` previous / next tab, `⌘3` / `⌘4` previous / next window. See [Tabs and windows](docs/guide.md#tabs-and-windows).
- **Window bar**, bottom left of the status bar: your windows by folder, the current one shaded; click to go, drag to reorder.
- **Selection info**: `n chars, m lines` in the status bar while text is selected.
- **Color themes**: **Theme: Choose Color Theme…** in the palette, `⌥⌘K` `T` (or `D` in the preview) for the next one.
- **Emoji popup**: type `:` and two letters (`:tad`) to pick an emoji, written as its shortcode (`:tada:`) and drawn by the preview and Rich (`editor.emojiSuggest`).
- **`files.autoSaveDelay`**: milliseconds after the last change before auto save (default 1000).

### Fixes

- Rich draws `:+1:`, `:-1:` and other shortcodes with `+` / `-`.
- Rich tables: an emoji ending a cell stays inside its box.

## 0.2.0 — 2026-12-11

Rich view: write markdown while it is drawn as the preview draws it, now the default view. macOS only (12+, universal). Not notarized: see [First open](docs/guide.md#first-open).

### Features

- **Rich view**: headings at size, emphasis, links, lists and task boxes drawn inline; the markers show only where the cursor is. Math, Mermaid, HTML blocks, images and front matter drawn from the renderer, with their source under the cursor. The markdown stays the document: what you type is what is saved. See [Rich](docs/guide.md#rich).
- **Tables** edit as a grid in Rich: click a cell and type, `Tab` / `Return` / arrows between cells, `+` and row / column menus on hover, **Table: Edit as Source (Rich)**.
- **Slash menu**: `/` on an empty line inserts a heading, a to-do, a table (`5x3`), code, math, a callout, a divider, a toggle… (`rich.slashMenu`).
- **Folding** from a chevron on hover of a heading, remembered per file; `rich.revealAll` always shows every marker.
- **View: Cycle Views** (`⌘;`) steps through the views listed in `cycleViews` (Rich and Preview by default).

### Changed

- Views are Editor, Rich, Split and Preview; new tabs open in Rich (`"rich.enabled": false` turns Rich off, `"defaultView": "editor"` opens files as source).
- Zen is a toggle over the Editor or Rich (`⌥⌘K Z`), no longer a view of its own.
- Shortcuts: `⌘1` Rich, `⌘2` Preview (were Zen, Editor); Editor and Split have no default key (add one in `keybindings.json`). The status bar's view switcher is a compact menu.

### Fixes

- Auto save waits while a completion popup is open.

## 0.1.0 — 2026-12-06

First release, macOS only (12+, universal). Same app as 0.1.0-rc.1, which passed the owner's daily-use review with no changes: see the 0.1.0-rc.1 notes below for the features. Not notarized: see [First open](docs/guide.md#first-open).

## 0.1.0-rc.1 — 2026-12-05

First public release candidate, macOS only (12+, universal: Apple Silicon and Intel). Not notarized: see [First open](docs/guide.md#first-open).

### Features

- **Editor**: CodeMirror 6 source editor: multiple cursors, line and block moves, find / replace, go to line / heading, follow links, folding, wrap column, smart lists and tables, image paste, insert picker (`;;`), completion.
- **Preview**: GitHub-style live preview from a Rust renderer (comrak): tables, task lists, alerts, footnotes, math (Temml), Mermaid, highlighted code, contents, minimap, find, zoom, print.
- **Views**: Zen, Editor, Split, Preview per tab, with scroll and cursor sync and jump between source and preview.
- **Files**: atomic saves, encodings, external change detection, crash backups, read-only files.
- **App**: tabs and windows rooted at folders, Quick Open, Open Recent, command palette for every action, `F1` shortcut reference, `keybindings.json` (with `os` per entry), `settings.json`, GitHub and Solarized palettes, light / dark / auto.
- **CLI**: `pome file.md:line:col`, folders, stdin, `--wait` (`EDITOR`), `-n` / `-r`, single instance.
- **Packaging**: universal `.dmg`, "Open With pome" for `.md` / `.markdown`, guide and shortcuts sheet in the Help menu.
