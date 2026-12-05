# pome guide

pome is a fast, offline markdown editor: a source editor next to a live, GitHub-style preview. This page covers installing it, the `pome` command, views, settings and shortcuts. `F1` lists every keyboard shortcut; `⇧⌘P` lists every command.

## Install

pome needs macOS 12 or later (Apple Silicon or Intel).

**From the release `.dmg`**: download `pome_<version>_universal.dmg` from the [Releases page](https://github.com/pdgarden/pome/releases), open it and drag pome to Applications.

**With Homebrew**:

```sh
brew install pdgarden/tap/pome
```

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
| `cat x.md \| pome -` | standard input in an untitled tab |

| Option | Meaning |
|---|---|
| `-w`, `--wait` | wait until the opened tabs are closed: `export EDITOR="pome --wait"` (git commit messages…) |
| `-n`, `--new-window` | open in a new window |
| `-r`, `--reuse-window` | open in the last focused window |
| `--view editor\|preview\|split` | initial view |
| `--readonly` | open read-only |
| `--version`, `--help` | |

The command returns at once; files open in the running pome. From Finder: right-click a `.md` file → **Open With → pome**.

## Views

Each tab has a view, remembered per file:

| View | Shortcut | |
|---|---|---|
| Zen | `⌘1` | the editor alone, no chrome (`⌘1` again: back) |
| Editor | `⌘2` | source only |
| Split | `⌘3` | source and preview side by side, scroll synced |
| Preview | `⌘4` | rendered only |

`F6` moves the focus between panes. In the preview, single keys work: `T` contents, `J` / `K` headings, `/` find, `?` all of them. `⌘`-click in the preview jumps to the source line. Type `;;` in the editor to insert a table, a link, a code block…

`⌘P` opens any markdown file under the window's folder, `⌘R` a recent one.

## Settings

**pome → Settings…** (`⌘,`) opens `settings.json` in a tab, with every setting listed, commented out, at its default. JSON with comments; uncomment a line and change it; it applies when saved. Wrong values are reported and replaced by their default.

```jsonc
{
  "editor.fontSize": 15,
  "theme": "auto", // auto, light, dark
  "theme.dark": "solarized", // the palette for dark mode: github or solarized
}
```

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
| State (recent files, per-file view and cursor, windows) | `~/Library/Application Support/dev.pome.app/state.json` |
| Unsaved changes after a crash | `~/Library/Application Support/dev.pome.app/backups/` |
| Log | `~/Library/Application Support/dev.pome.app/logs/` (**Help → Open Log Folder**) |

pome makes no network request except loading images from the web that a document shows (setting `"preview.remoteImages": "block"` stops that). **Help → Check for Updates…** opens the Releases page in your browser.

## Problems

**Help → Copy Diagnostics** copies the version, the macOS and webview versions and your changed settings (never a document), ready to paste in an issue: <https://github.com/pdgarden/pome/issues>.
