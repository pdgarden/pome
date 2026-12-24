# pome guide

pome is a fast, offline markdown editor: a source editor next to a live, GitHub-style preview. This page covers installing it, the `pome` command, views, settings and shortcuts. `F1` lists every keyboard shortcut; `⇧⌘P` lists every command.

## Install

pome needs macOS 12 or later (Apple Silicon or Intel).

Download `pome_<version>_universal.dmg` from the [Releases page](https://github.com/pdgarden/pome/releases), open it and drag pome to Applications.

### First open

pome is not notarized by Apple (no paid developer account), so macOS blocks it the first time:

- macOS 15 and later: open pome once (it is blocked), then **System Settings → Privacy & Security → Open Anyway**, and confirm.
- macOS 12–14: right-click pome in Applications → **Open** → **Open**.
- Or, in a terminal: `xattr -dr com.apple.quarantine /Applications/pome.app`

Later opens and updates of the same copy need nothing. A new version downloaded again needs the same step once.

## The `pome` command

Menu **pome → Install ‘pome’ Command in PATH** puts a `pome` command in `/usr/local/bin` (asks for your password if that folder isn't writable).

```
pome [options] [path[:line[:col]] | folder | -] ...
```

| Example | Opens |
|---|---|
| `pome notes.md` | the file in a tab (created on first save if it doesn't exist) |
| `pome notes.md:42:7` | with the cursor at line 42, column 7 |
| `pome a.md b.md` | one tab each, same window |
| `pome docs/` · `pome` | a window rooted at the folder (current folder), with the tabs it had when last closed |
| from the Dock | the last folder you used, the same way (your home folder the first time) |
| `cat x.md \| pome -` | standard input in an untitled tab |

| Option | Meaning |
|---|---|
| `-w`, `--wait` | wait until the opened tabs are closed: `export EDITOR="pome --wait"` (git commit messages…) |
| `-n`, `--new-window` | open in a new window |
| `-r`, `--reuse-window` | open in the last focused window |
| `--view editor\|rich\|preview\|split` | initial view (`rich`: with Rich turned on) |
| `--readonly` | open read-only |
| `--suggest-ignore [folder]` | print the big folders to hide in a `.pomeignore`, and exit (see Finder below) |
| `--version`, `--help` | |

The command returns at once; files open in the running pome. From Finder: right-click a `.md` file → **Open With → pome**.

## Views

Each tab has a view, remembered per file:

| View | Shortcut | |
|---|---|---|
| Editor | | source only |
| Rich | | the document rendered as you write (below); the default view |
| Split | | source and preview side by side, scroll synced |
| Preview | | rendered only |

The status bar shows the tab's view: click it for the list of views. Every view is also in **View** and the palette (`⇧⌘P`, "View: …"); to give a view a key, add it in `keybindings.json` (below), e.g. `{ "key": "cmd+5", "command": "view.split" }`.

`⌘;` cycles through the views listed in the setting `cycleViews`, Rich and Preview by default: `"cycleViews": ["rich", "split", "preview"]` adds Split.

**Outline** (`⇧⌘E`) shows the document's headings on the left of the Editor and Rich, the section you are in marked; click one to go there, `⌃-` comes back. Drag its right edge to resize it, double-click the edge for the default width. It hides in Zen and in a narrow window.

**Zen** (`⌥⌘K` then `Z`, again to leave) hides everything but the text, over the Editor or Rich: switching between those two keeps it, Split or Preview leaves it, and `Esc` twice exits.

`F6` moves the focus between panes. In the preview, single keys work: `T` contents, `J` / `K` headings, `/` find, `?` all of them. `⌘`-click in the preview jumps to the source line. Type `;;` in the editor to insert a table, a link, a code block…; type `:` and two letters of an emoji's name (`:tad`) to pick an emoji, written as its shortcode (`:tada:`, drawn by the preview and Rich).

`⌘A` selects the block around the cursor first (the content of a code block, a math block or the front matter; a whole table, quote, alert or `<details>`), then the document when pressed again. In a Rich table: the cell, the table, the document.

Front matter shows as a table, folded to its title. A comment after a value is shown in grey: in YAML, `color: #fff` is a comment, so the value is empty; write `color: "#fff"`.

**Themes**: System (GitHub, light or dark as macOS is), and a light and a dark side of GitHub, Solarized, Catppuccin (Latte / Mocha), Flexoki and Gruvbox. **Theme: Change Color Theme…** in the palette (`⇧⌘P`) lists them: the window takes each one as you move through the list, `Return` keeps it, `Esc` goes back to yours. `⌥⌘K` then `T` (or `D` in the preview) switches between the light and the dark side of your theme. To give one theme a key, add it in `keybindings.json` (below), e.g. `{ "key": "cmd+alt+g", "command": "theme.gruvboxDark" }`.

`⌘P` opens the [finder](#finder) on the window's folder, `⌘R` a recent folder. Recent files are in the finder (`⌘P` `⌘U`), and in **File → Open Recent** for every folder.

## Tabs and windows

`⌘1` / `⌘2` go to the previous / next tab (left to right, wrapping); `⌃1`…`⌃9` to a tab by its place. Bottom left, the status bar lists your windows by their folder, in the order you opened them, this one shaded: click one to go to it, drag one to reorder them, `⌘3` / `⌘4` for the previous / next one (**Window → Previous / Next Window**), `⌃W` to pick one from a list. A closed window comes back with its tabs: `⌘R` lists the folders closed last, so `⌘R` `Return` reopens the last one (also **File → Open Recent**), and **Window → Reopen Closed Window** reopens the last one at once. With many windows, `‹ 2` / `3 ›` count the ones not shown. Select text and the status bar shows how many characters and lines it holds, next to the cursor position.

## Finder

`⌘P` shows the files and folders under the window's folder (its **root**), with a preview. The field always keeps the keyboard. The finder has two modes, named at its left: **browse**, one folder at a time, and **search**, in every folder. `⌘U` switches, keeping what you typed:

| Typed | Browse | Search |
|---|---|---|
| nothing | the root's folders and files | recent files: `⌘P` `⌘U` `Return` goes back to the previous file |
| `plan` | the root, filtered | files of every folder whose path matches |
| `notes/pro` | the folder `notes`, filtered by `pro` | the same, with a part of a path |
| `plan:42` | opens at line 42 | opens at line 42 |
| `@intro` | the current file's headings | the current file's headings |

It opens in browse; set `"finder.defaultMode": "search"` to open it in search.

| Key | |
|---|---|
| `↑` `↓`, `⌃K` `⌃J` | move (`⌘↑` `⌘↓`: by three) |
| `Return` / `⇧⌘Return` | open in a tab / in a new window |
| `⌘Return` | **create** the path typed |
| `Tab` | complete |
| `→` or `⌃L`, `←` or `⌃H` | into the folder, up one folder |
| `⌘U` or `⌃U` | browse or search |
| `⌃W` | delete the last part of the path |
| `⌃G`, or `⌘P` again | the current file's folder |
| `⌃.` | all files, or markdown only |
| `⌘O` | another root folder |

**Creating.** Type a path and press `⌘Return`, whatever row is selected: `notes/idea` creates `notes/idea.md`, with the folders missing on the way, and opens it. `.md` is added unless the name ends with a text type (`todo.txt` stays). End with `/` to create a folder. An existing file is never replaced, and nothing is created outside the root. `⌘P` twice, or `⌥⌘K` then `N` (**File → New File in Folder…**), starts in the current file's folder.

**Current file.** `⌃G` (or `⌘P` again) selects the current file in its folder. If it is outside the root, the root becomes its git repository, or its folder without one.

**Suggestions.** The end of a path opened before shows in grey: `→` accepts it, `⌥→` up to the next `/`. **File → Open Recent → Clear Recently Opened** forgets them, with the recent files and folders.

Only markdown files are listed, without hidden files, `node_modules` and what git ignores. A hidden folder or file still shows once its whole path is typed. To list more:

```jsonc
{
  "finder.showGitignored": true, // files git ignores
  "finder.showTrackedDotFolders": true, // .github/, .claude/… when git tracks a file in them
  "finder.showDotFiles": true, // .notes.md and other files whose name starts with a dot
  "finder.extraExtensions": ["txt", "mdx"],
}
```

A `.pomeignore` file (same format as `.gitignore`) hides files from pome only, and wins over `.gitignore`. A `.ignore` file does the same for pome and for other tools that read it (ripgrep, fd). To see what is worth hiding, `pome --suggest-ignore` prints the folders holding the most markdown files, each as the line that hides it; `pome --suggest-ignore --paths >> .pomeignore` adds them all (options in `pome --help`: `--min-files`, `--min-percent`, `--narrow`, `--limit`).

## Rich

Rich shows the document as the preview draws it (headings at size, **bold** in bold, tables, math, diagrams) while you type in it. The markdown is still the document: nothing is converted, and what you type is what is saved. New tabs open in Rich; otherwise the status bar's view menu, **View → Rich** or `⌘;`. To turn Rich off, set `"rich.enabled": false` in the settings (files remembered in Rich then open in the Editor); to keep Rich but open files as source, set `"defaultView": "editor"`.

- **Markers show where the cursor is.** Put the cursor in a bold word and its `**` appear, dimmed; on a heading line its `##` appear in the left margin. Move away and they hide again. The cursor steps through them like any character.
- **Blocks**: math, Mermaid diagrams, HTML blocks and front matter are drawn; click (or arrow into) one to edit its source, the drawing stays under it while you type. Double-click an image or a diagram to zoom. Click a checkbox to tick it. `⌘`-click a link to follow it.
- **Tables** edit as a grid: click a cell and type. `Tab` / `⇧Tab` next / previous cell (`Tab` in the last cell adds a row), `Return` the cell below, arrows move between cells, `Esc` selects the whole cell (`Esc` again leaves the table). `|` typed in a cell is written `\|`, `⇧Return` a line break (`<br>`). Hover the table for `+` (insert a row / column) and the row / column menus; **Table: Edit as Source (Rich)** in the palette (`⌘Return` in a cell) shows the markdown.
- **Slash menu**: `/` at the start of an empty line (or an empty list item or quote line) lists what you can insert: type to filter (`h2`, `todo`, `table`, `code`, `math`, `callout`, `divider`, `toggle`…; a size like `5x3` gives a table of 5 columns and 3 rows), `Return` inserts, `Esc` or a space leaves the `/` as typed. In an empty list item, the item turns into the block. One `⌘Z` undoes the whole insertion. `;;` does the same in every view.
- **Folding**: hover a heading for its chevron in the left margin; a click folds or unfolds the section. Folds are remembered per file.
- **Different from the Editor**: no line numbers, gutter, rulers or column (box) selection (`⌥⇧`-drag selects normally); the text column is the preview's width. Everything else (shortcuts, find, multi-cursor, palette commands) acts on the markdown as in the Editor. **Reveal in Preview** switches to Split.

Rich settings: `rich.enabled` (on), `rich.slashMenu` (the `/` menu, on), `rich.revealAll` (always show every marker, off). Zen over Rich stays rendered.

## Settings

There are two ways to change a setting: pick it from a list, or edit the file `settings.json`. Both write the same file, and your comments in it are kept.

**From a list.** **pome → Change Setting…** lists every setting with its value and description; type to filter. `Return` turns an on / off setting over, or asks for the new value. The change applies at once.

**In the file.** **pome → Settings…** (`⌘,`) opens `settings.json` in a tab: JSON with comments. Changes apply when you save (`⌘S`), never by auto save.

```jsonc
{
  "editor.fontSize": 15,
  "theme": "solarized-dark", // system, github-light, github-dark, catppuccin-mocha…
  "files.autoSave": "afterDelay", // off, onFocusChange, afterDelay
  "files.autoSaveDelay": 3000, // milliseconds after the last change
}
```

- Start typing a name to get the list of settings; the one you pick is written with its default value, ready to be replaced. `editor.fontFamily` suggests the fonts installed on your Mac.
- A mistake is underlined as you type; point at it to see what is wrong. Until it is fixed, the default is used. Point at a setting's name for its description, its values and its default.
- If the file is a symbolic link (settings kept in a dotfiles repository), pome writes to the file it points to and leaves the link in place.

**Finding your way back.**

| Menu **pome** | |
|---|---|
| Default Settings | every setting with its description and default, in a read-only tab |
| Modified Settings | the settings you changed: `Return` goes to the line in the file, `⌘⌫` puts the default back |
| Reset Setting to Default… | the same list, `Return` puts the default back |

**Toggles.** These settings have their own command, in the **View** menu (checked when on) and in the palette:

| View menu | Command | |
|---|---|---|
| Scroll Sync | `view.toggleScrollSync` | the editor and the preview scroll together |
| Word Wrap | `view.toggleWordWrap` | `⌥Z` |
| Outline | `view.toggleOutline` | `⇧⌘E`, the headings on the left of the Editor and Rich |
| Line Numbers | `view.toggleLineNumbers` | |
| Heading Sizes | `view.toggleHeadingSizes` | larger headings in the Editor |
| Whitespace | `view.toggleWhitespace` | every space and tab drawn, or only those ending a line |
| Reveal All Markers in Rich | `rich.toggleRevealAll` | the markdown markers always shown in Rich |

Word wrap, line numbers, heading sizes and whitespace change the Editor (and Split), not Rich. To give a toggle a key, add it to `keybindings.json` (below): `{ "key": "cmd+alt+l", "command": "view.toggleLineNumbers" }`.

## Keyboard shortcuts

`F1` lists every shortcut, searchable (yours marked). **Help → Keyboard Shortcuts Sheet** shows the defaults as a page.

To change them: **pome → Keyboard Shortcuts (JSON)** opens `keybindings.json`, VS Code's format:

```jsonc
[
  // Bind a key (later entries win over the defaults).
  { "key": "cmd+shift+d", "command": "edit.duplicateLineDown", "when": "editorFocus" },
  // A chord: press the first keys, release, then the second.
  { "key": "cmd+alt+k b", "command": "view.toggleZen" },
  // Remove a default binding; unbind a key.
  { "key": "cmd+e", "command": "-edit.inlineCode" },
  { "key": "cmd+u", "command": "" },
  // One file for several computers: "os" limits an entry to "mac", "windows" or "linux".
  { "key": "ctrl+shift+d", "command": "edit.duplicateLineDown", "os": "linux" },
]
```

- Modifiers: `cmd`, `ctrl`, `alt` (Option), `shift`, and `mod` (`cmd` on macOS, `ctrl` elsewhere: portable).
- `when`: `editorFocus`, `previewFocus`, `view == split`…, combined with `!`, `&&`, `||`.
- Command ids: the palette (`⇧⌘P`) and `F1` show them.

## Files pome keeps

| What | Where |
|---|---|
| `settings.json`, `keybindings.json` | `~/Library/Application Support/pome/` |
| State (recent files, past finder searches, per-file view and cursor, windows) | `~/Library/Application Support/dev.pome.app/state.json` |
| Unsaved changes after a crash | `~/Library/Application Support/dev.pome.app/backups/` |
| Log | `~/Library/Application Support/dev.pome.app/logs/` (**Help → Open Log Folder**) |

pome makes no network request except loading the images and media (video, audio) from the web that a document shows (setting `"preview.remoteImages": "block"` stops that). **Help → Check for Updates…** opens the Releases page in your browser.

## Problems

**Help → Copy Diagnostics** copies the version, the macOS and webview versions and your changed settings (never a document), ready to paste in an issue: <https://github.com/pdgarden/pome/issues>.
