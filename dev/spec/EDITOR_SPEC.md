# Markdown editor specification

Specification of the **editor application** around the rendered view described in `RENDERING_SPEC.md`.
It covers the app shell, the source editor, files, the three views, and how editor and preview work together.

Name: **pome** (*Paul's opinionated markdown editor*), also the binary and CLI command.

Conventions: same as `RENDERING_SPEC.md` (**MUST** / **SHOULD** / **MAY**). `Mod` = `Cmd` on macOS, `Ctrl` on Windows / Linux. "Preview" = the rendered view of `RENDERING_SPEC.md`.

---

## 1. Goals and non-goals

**Goals**

- Lightweight, fast, portable desktop app: macOS, Linux, Windows, same features everywhere.
- Mainly launched from the terminal on one file (`pome README.md`), but files can also be opened and searched from the UI.
- Editing on par with Sublime Text / VS Code for a single file: multi-cursor, column selection, line operations, command palette, find / replace with regex.
- Tabs, several windows.
- Three views: **Editor**, **Preview**, **Split** (editor + preview side by side).
- Preview with the features of `RENDERING_SPEC.md`, updated live while typing. The **features** are required; the generated HTML does not have to be byte-identical to `mdv`'s pandoc output. `RENDERING_SPEC.md` (plus §7 here) is the reference, not `mdv`.
- An architecture open to later features, see §14.

**Non-goals (first release)**

- No project / IDE features: no file tree sidebar (the finder, §4.3, is summoned and dismissed), no terminal, no build tasks, no extensions marketplace.
- No git integration (rendered diff, gutter markers): planned later, §14.
- No WYSIWYG editing in the preview (the preview is read-only). Rendered editing is the **Rich view**: the source itself, displayed rendered (`RICH_SPEC.md`).
- No sync / cloud / collaboration.
- UI in **English only** (no localization layer). Document content can be in any language / script.

## 2. Platform and stack

Recommended stack, chosen for size, speed and reuse of the rendering work:

| Layer | Choice | Why |
|---|---|---|
| Shell | **Tauri 2** (Rust) | Uses the OS webview (WKWebView / WebView2 / WebKitGTK): binary ≈ 10 MB vs ≈ 150 MB for Electron, low memory, fast start. Rust side handles files, watching, search, CLI, single instance. |
| Editor | **CodeMirror 6** | Multi-cursor, rectangular selection, huge-file performance (viewport rendering), Lezer markdown grammar with embedded code languages, accessibility, IME, bidi, optional Vim mode. |
| Markdown → HTML | **comrak** (Rust) in a `pome-render` crate, on a background thread | Port of GitHub's `cmark-gfm`: GFM, alerts, footnotes, task lists, math syntax and GitHub heading IDs built in. Source positions (line **and** column) on every node, used for sync (§9). Same crate reused by the CLI (export). See §8.1. |
| Preview behavior | Port of `mdv.js` / `mdv.css`, in a same-origin `iframe` (§7) | The iframe is its own viewport, so `mdv`'s `position: fixed`, media queries and window scrolling work almost unchanged inside the pane. |
| Highlighting, Math, Mermaid | highlight.js, Temml, Mermaid, **bundled locally** | No CDN: works fully offline (stricter than `RENDERING_SPEC.md` §19). Loaded lazily: highlight.js languages per language used, Temml only if the document has math, Mermaid only if it has a diagram (§13.1). |

Alternative considered: **markdown-it** (JS, in a Web Worker): easier to customize the HTML and no IPC, but GFM extensions come from third-party plugins of uneven quality, source maps are block-level only, and it can't be reused from the Rust CLI. Comparison in §16.

Platform constraints:

- **Windows**: WebView2 runtime (preinstalled on Windows 10/11; the installer bootstraps it otherwise).
- **Linux**: WebKitGTK ≥ 2.40 (for MathML and `:has()`); CSS Custom Highlight API may be missing on older versions → use the text-selection fallback of `RENDERING_SPEC.md` §15. WebKitGTK is the main performance risk of the stack (input latency, scrolling, IME): it MUST be measured against §13 targets before the rest of the app is built on it. Escape hatch if it fails: a Chromium-based webview runtime on Linux only, at the cost of installed size there.
- Features used in the preview MUST be checked against the oldest supported WebKit (Safari 16 equivalent), since WebKit is the lowest common denominator on macOS and Linux.
- Three engines (WebKit, Chromium in WebView2, WebKitGTK) render slightly differently: the preview is visually tested on all three (§13.4), pixel identity across platforms is not a goal.

## 3. Command line

```
pome [options] [path[:line[:col]]]...
```

| Invocation | Behavior |
|---|---|
| `pome file.md` | Opens the file in a tab (window chosen per the rules below). If it doesn't exist, opens an empty buffer that creates the file on first save. |
| `pome file.md:42` / `file.md:42:7` | Opens with the cursor at line 42 (column 7), scrolled into view. |
| `pome a.md b.md` | One tab per file, same window. |
| `pome dir/` | Focuses the window rooted at `dir/` if there is one (unless `-n` / `-r`); else opens a window rooted at `dir/` with the tabs a window rooted there had when it last closed (order, active tab; each with its remembered view and cursor, §11; files gone are skipped), or, with none, empty with the finder (§4.3) shown. Setting `app.restoreFolderTabs` (default on). |
| `pome` | Same as `pome .` (the current directory). |
| from the Dock / Finder, without a file | Same as `pome dir/` on the last folder used: the root of the window closed last, or focused when the app quit. The home folder (and any above it) and folders that are gone are skipped; with none left, the home folder. A click on the Dock icon with no window open (keep running, §13.1) does the same. |
| `pome -` | Reads stdin into an untitled buffer. |

| Option | Meaning |
|---|---|
| `--view editor\|rich\|split\|preview` | Initial view (overrides the remembered one; `rich` opens as `editor` while `rich.enabled` is off, §6). |
| `-w`, `--wait` | Block until the tab(s) opened by this command are closed. Allows `EDITOR="pome --wait"` (git commit messages, etc.). |
| `-n`, `--new-window` | Open in a new window instead of a tab. |
| `-r`, `--reuse-window` | Open in the last focused window, whatever its root. |
| `--readonly` | Open read-only (editor shows a lock, no save). |
| `--suggest-ignore [folder]` | Print the big folders to hide in a `.pomeignore` and exit; opens nothing (Finder §5.2). Options: `--paths`, `--min-files N`, `--min-percent P`, `--narrow P`, `--limit N`. |
| `--version`, `--help` | |

- The command MUST return immediately (detach from the terminal) unless `--wait` is given; no output on the terminal in normal use (`--suggest-ignore`, `--help` and `--version` print and exit).
- `--wait` exit code: `0` when all waited tabs were closed (saved or not: like `code --wait`, the caller, e.g. git, decides from the file content); `1` on error (file can't be opened); `2` if the app quit while tabs were still open (hot exit keeps the buffers, but the caller is released). `pome - --wait` waits on the untitled stdin buffer.
- **Single instance**: if the app is already running, the command forwards its arguments to it and exits, so the file opens in ≈ 100 ms. Relative paths are resolved against the caller's cwd.
- **Which window**: the last focused window whose root folder (§4.1) contains the file; if none, a new window. `-n` / `-r` override.
- Opening a file already open in a tab focuses that tab and its window (and moves the cursor if `:line` given).
- On macOS the app offers "Install `pome` command in PATH" (like VS Code's `code`); Linux and Windows packages put it on the PATH.

## 4. Windows and files

### 4.1 Window model

- Several windows per process, each with **tabs**, one document per tab.
- Window title: active tab's `file.md — parent-folder`, with a dirty marker (`●` prefix; on macOS the native "edited" dot and proxy icon).
- **Tab bar** at the top of the window:
  - setting `tabBar`: `auto` (default: hidden while the window has a single tab, so the one-file terminal use stays uncluttered), `always`, `never`;
  - tab label = file name, disambiguated with the shortest distinct parent path when two tabs share a name (`a/README.md`, `b/README.md`); full path in the tooltip; dirty dot replaces the close button;
  - overflow: tabs shrink to a minimum width, then the bar scrolls horizontally (wheel), with a dropdown listing all tabs;
  - drag to reorder; drag outside the window to move the tab to a new window (text, dirty state, cursor, folds, view move; the undo history doesn't), or onto another window's tab bar (SHOULD);
  - middle-click closes; context menu: Close, Close others, Close to the right, Close saved (when every tab is saved, the active one stays), Copy path, Reveal in file manager.
- **Each tab has its own** document, editor state (cursors, undo history, folds, scroll), view (§6) and preview state.
- **Tab shortcuts**:

  | Action | macOS | Windows / Linux |
  |---|---|---|
  | Previous / next tab (tab bar order, wrapping) | `Cmd+1` / `Cmd+2` (left hand, P1), `Cmd+Shift+[` / `Cmd+Shift+]`, `Ctrl+PageUp` / `Ctrl+PageDown` | `Ctrl+1` / `Ctrl+2`, `Ctrl+PageUp` / `Ctrl+PageDown` |
  | Previous / next window (window bar order, wrapping) | `Cmd+3` / `Cmd+4` | `Ctrl+3` / `Ctrl+4` |
  | Recently used tab (hold `Ctrl` to keep cycling) | `Ctrl+Tab` / `Ctrl+Shift+Tab` | same |
  | Go to tab 1…9 | `Ctrl+1…9` | `Alt+1…9` |
  | Move tab left / right | `Cmd+Shift+PageUp` / `Cmd+Shift+PageDown` | `Ctrl+Shift+PageUp` / `Ctrl+Shift+PageDown` |
  | Reopen closed tab (with its state) | `Cmd+Shift+T` | `Ctrl+Shift+T` |
  | Close tab (closing the last tab closes the window) | `Cmd+W` | `Ctrl+W` |

  `Ctrl+Shift+[` / `]` stays free on Windows / Linux for folding (§5.4), as in VS Code.

- Each window has a **root folder** used by the finder and file search: the git repository root containing the first file opened in it, else that file's folder, else the cwd at launch. Shown in the status bar's window bar; changeable (§4.3).
- **Window bar** (status bar, bottom left, P1): one item per window of the process, in the order the windows were opened (a closed one leaves, a new one goes at the end; never reordered by focus; drag an item to reorder it, as tabs, and every window's bar follows), named by its root folder's name, disambiguated like tab labels when two roots share a name (`a/docs`, `b/docs`); a window without a root shows its active tab's file name (or `Untitled`). With several windows the bar is one segmented group (outlined, a divider between items, as the view switcher), the current window's segment shaded; a click on another focuses it, on the current one reveals its root; tooltip: root path and window title. Items shrink with an ellipsis down to ~8 characters; past that, the bar shows a run of items around the current one (always visible) with `‹ n` / `n ›` counts of the hidden ones, which open Switch Window…; the bar takes at most about 45% of the status bar. Every window's bar follows windows opening, closing, changing root or active file. `Mod+3` / `Mod+4` (Window menu: Previous / Next Window) walk it, wrapping.
- **Switch Window…** (`Ctrl+W` on macOS, as VS Code; palette, Window menu): a quick pick of the windows (title, root), most recently focused first, the previous one highlighted (`Ctrl+W` `Enter` goes back); the window bar's `‹ n` / `n ›` counts open it too. macOS's own "Move focus to next window" shortcut (System Settings, default ``Cmd+` ``, `Shift` added goes back) cycles pome's windows in every pane (pome reads it at launch: the webview would swallow it otherwise). No Dock badge (badges mean "needs attention" on macOS; the Dock menu already lists the windows).
- **Reopen Closed Window** (`window.reopenClosed`; palette, Window menu; no default key, P6): opens at once the first folder Open Recent lists (§4.2), with its tabs. Nothing to reopen: a toast (with no window open, nothing happens).
- Window size, position and maximized state are remembered (the window used last: focused, moved or resized; Quit doesn't change them). A new window takes them, maximized if it was, else moved down-right off any window at the same place.
- Fullscreen (native) and **Zen mode** (a **toggle** over the current view, Editor or Rich only, Rich gate G1: `Mod+Alt+K Z`, the palette, the View menu or the switcher's menu, §6; Editor ↔ Rich keep it, the Zen of Rich staying rendered (`RICH_SPEC.md` §3); switching to Split or Preview turns it off; not available in Split / Preview): hides all chrome (status bar, the editor's gutters), centers the text column (width = `editor.wrapColumn`, full width when `0`; from Rich, the Rich column, the Preview's width; while in Zen the text wraps at that column even when soft wrap is off, the setting itself unchanged), the column's edges get a very faint hint (a slightly different background outside it, a few characters clear of the text on each side, fading in rather than a hard edge, theme-aware, setting `zen.columnHint`, default on); `Esc Esc` (two within 500 ms, the first keeps its own action) exits, the view unchanged.

### 4.2 Open / save

| Action | Shortcut |
|---|---|
| New untitled tab | `Mod+N` |
| New window | `Mod+Shift+N` |
| Open (native dialog, filters `.md .markdown .mdown .mkd .txt`, all files allowed) | `Mod+O` |
| Go to File… (the finder, §4.3) | `Mod+P` |
| New file in the current file's folder (the finder, `FINDER_SPEC.md` §6) | `Mod+Alt+K N` / File menu |
| Go to the current file's folder (the finder, `FINDER_SPEC.md` §4.4) | palette (`file.goToCurrentFolder`); `Ctrl+G` in the finder |
| Open recent (below) | `Mod+R` (folders) / File menu (folders and files) |
| Save | `Mod+S` |
| Save as | `Mod+Shift+S` |
| Reveal in Finder / Explorer / file manager | palette |
| Copy file path / relative path | palette |
| Close tab | `Mod+W` |
| Close window | `Mod+Shift+W` |
| Print (the preview only, per `RENDERING_SPEC.md` §18) | menu / palette |

- Opening a file opens a new tab after the active one, unless the file is already open (focus its tab), or the active tab is an empty unmodified untitled buffer (replaced).
- **Open Recent** (P6): the **folders** are the 10 whose windows closed last, the **files** the last 30.
  - `Mod+R` (`file.openRecent`, "Open Recent Folder…") is a quick pick of the folders only: name, where it is relative to home, how many tabs it reopens with; the last closed is selected at first. Recent files are the finder's job (§4.3). A folder opens as `pome dir/` does (§3): its window if it has one by then, else a new window with its tabs (`app.restoreFolderTabs`); `Enter` and `Mod+Enter` do the same.
  - Left out: a folder that is the root of an open window, folders gone from the disk, the home folder and those above it; files gone from the disk. A lone file's window has a root too (§4.1), so its folder is listed.
  - File → Open Recent lists the folders, then the files (from any folder; one opens in a tab), then **Clear Recently Opened**; it follows windows opening and closing, and works with no window open.
  - Clear Recently Opened (menu, palette) forgets the files, every folder with its tabs, and the finder's past queries (§11): `pome dir/` and a launch from the Dock (§3) then start as if new. A window open at that time is remembered again when it closes.
- A new untitled tab remembers the active tab's folder: its Save dialog starts there (like the Open dialog).
- **Saving** MUST be atomic (write to a temp file in the same folder, fsync, rename) and write through symlinks to their target. Details:
  - preserve permissions and, where possible, owner; on macOS, extended attributes (Finder tags, quarantine…); on Windows, ACLs (use `ReplaceFileW`, which keeps them, rather than a plain rename);
  - files with several **hard links**: atomic rename would detach this path from the others, so write in place instead (after writing the backup of §4.2 hot exit);
  - on Windows, if the target is locked by another process, retry briefly (≈ 1 s), then report the error and keep the buffer dirty;
  - if the folder isn't writable (temp file can't be created) but the file is, fall back to an in-place write.
- **Encoding**: UTF-8 (with or without BOM, BOM preserved) and UTF-16 LE / BE **with a BOM**. Anything else (invalid UTF-8) → open read-only with a warning, never corrupt the file; the "Reopen with encoding…" command (status bar / palette, list of common encodings: Windows-1252, ISO-8859-x, Shift-JIS, GBK…) reopens it decoded, editable, and saved back in that encoding. No heuristic auto-detection: it is unreliable (Windows-1252 accepts any byte).
- **Line endings**: detected (LF / CRLF) and preserved; mixed files keep the majority one on save; changeable from the status bar.
- **On save options** (settings): ensure final newline (default on), trim trailing whitespace (default **off**: two trailing spaces are a hard line break in markdown; when on, a run of exactly 2+ spaces after text is kept).
- **Closing a dirty tab or window** asks (one dialog listing all dirty documents when closing a window or quitting) Save / Don't save / Cancel, unless hot exit is on.
- **Hot exit** (SHOULD, default on): on quit, unsaved buffers (including untitled) are stored in the app data folder and restored on next launch, like Sublime. Unsaved content MUST survive a crash: backup written ≤ 2 s after the last change.
- **Auto save** (setting, default off): `off`, `on focus change`, `after delay` (setting `files.autoSaveDelay`, milliseconds, default `1000`, 200–60000; it waits while a suggestion popup is open, so the on-save edits can't close it). Never for pome's own `settings.json` and `keybindings.json` (§11; recognized by real path, also when opened at a symlink's target): they apply on an explicit save, so a value still being typed isn't applied.

### 4.3 Finder and file search

- **Finder** (`Mod+P`, "Go to File…"): one popup to browse, search, preview and open the files under the window's root folder. **`FINDER_SPEC.md` is its reference**; in short:
  - it opens on the root's folders and files, in columns with a preview; typing filters them, a path browses; `Mod+U` switches to a search in every folder, which lists the recent files while nothing is typed (`finder.defaultMode`, §11, to open there);
  - it lists markdown files (`.md .markdown .mdown .mkd`), without those git ignores, hidden files and `node_modules`; the `finder.*` settings (§11) widen that, `Ctrl+.` shows every type;
  - `Enter` opens in a tab (rules of §4.2), `Mod+Shift+Enter` in a new window; `:42` (or `:42:7`) after a name opens at that line (and column); `@` lists the current file's headings (§5.6);
  - `Mod+Enter` creates the path typed, a file (`.md` added) or a folder (ending with `/`), with its missing folders, never over an existing file;
  - `Ctrl+G` goes to the current file's folder; when that is outside the root, the root becomes the file's repository or folder;
  - `Mod+O` in it, or a click on the root it shows, is "Open Other Folder…": the window's root changes (native folder dialog).
- **Find in files** (`Mod+Shift+F`, SHOULD): search text / regex across the root's markdown files, results grouped by file with line previews; `Enter` opens at the match. Done with the ripgrep library (`grep` / `ignore` crates).

### 4.4 External changes

- The open file is watched (its parent folder, so that atomic saves by other tools, i.e. rename over, are seen).
- pome's own saves MUST NOT be reported as external changes (compare with the content hash / mtime recorded at save).
- Changed on disk and buffer **clean** → reload silently, keeping cursor, selections, folds and scroll as close as possible (diff-based remap).
- Changed and buffer **dirty** → non-blocking banner: "File changed on disk" with `Reload` (lose my changes), `Keep mine`, `Open disk version` (opens the disk content in a new read-only tab, to compare by eye or copy from). A real diff view comes with the later diff features (§14).
- Deleted or moved → banner "File deleted on disk"; the buffer stays dirty; save recreates it.

## 5. Source editor

Behavior follows VS Code defaults (with Sublime equivalents where they differ and are common). All bindings are customizable (§12).

### 5.1 Cursors and selection

| Action | macOS | Windows / Linux |
|---|---|---|
| Add cursor at click | `Alt+Click` | `Alt+Click` |
| Column (box) selection | `Alt+Shift+Drag` / middle-drag | same |
| Add cursor above / below | `Mod+Alt+↑/↓` | `Ctrl+Alt+↑/↓` |
| Select next occurrence of word / selection | `Mod+D` | `Ctrl+D` |
| Skip occurrence (move last to next) | `Mod+Alt+K D` | same |
| Select all occurrences | `Mod+Shift+L` | `Ctrl+Shift+L` |
| Split selection into lines (cursor at each line end) | `Alt+Shift+I` | `Alt+Shift+I` |
| Undo last cursor operation | `Mod+U` | `Ctrl+U` |
| Back to a single cursor | `Esc` | `Esc` |
| Expand / shrink selection (word → inline span → line → block → section) | `Ctrl+Shift+→/←` | `Shift+Alt+→/←` |
| Select all, by block (P5, below) | `Mod+A` | `Ctrl+A` |
| Select line (again: extends to the next line) | `Mod+L` | `Ctrl+L` |
| Move to the previous / next blank line (block boundary) | `Cmd+↑/↓` | `Ctrl+↑/↓` |
| Select to the previous / next blank line | `Cmd+Shift+↑/↓` | `Ctrl+Shift+↑/↓` |
| Document start / end (select: `+Shift`) | `Cmd+Fn+←/→` (`Cmd+Home/End`) | `Ctrl+Home/End` |

Note: block moves stop at the next line that is empty or whitespace only (a run of blank lines counts as one stop: the cursor lands at the start of its line nearest to the block left; at the document's ends they stop there; a folded range counts as text), apply to every cursor, and on macOS take `Cmd+↑/↓` from document start / end (owner's choice, rebindable, §12).

Note: VS Code's `Alt+Shift+I` is used for "cursor at each line end" on all platforms (Sublime uses `Mod+Shift+L`, which is taken by "select all occurrences").

- **Select All by block** (P5): with a single selection inside a block, `Mod+A` selects that block, and each further press the next level around it, up to the document. The levels, innermost first: a fenced code, Mermaid or math block and the front matter → what is between their fences (skipped when empty; a cursor on a fence line counts as inside); indented code, a table, a quote or alert → the whole block, `>` included (nested quotes: the outermost only); a `<details>` → the whole of it, tags included (nested ones: each is a level; unclosed: none); in a Rich table, the cell before the table (`RICH_SPEC.md` §6). Anywhere else (paragraph, heading, list, other raw HTML), with several cursors, or with a selection reaching outside the block: the document at once.
- `Mod+D` with an empty cursor selects the word; following presses are case-sensitive and whole-word if started from an empty cursor, plain substring otherwise.
- Every editing command (typing, delete, paste, line operations, formatting, completion) MUST apply to all cursors.
- Pasting N lines into N cursors puts one line per cursor.
- Multiple selections are drawn distinctly; the status bar shows "`n` selections".

### 5.2 Line and text operations

| Action | Shortcut |
|---|---|
| Move line(s) up / down | `Alt+↑/↓` |
| Duplicate line(s) / selection | `Shift+Alt+↑/↓` |
| Delete line(s) | `Mod+Shift+K` |
| Insert line below / above | `Mod+Enter` / `Mod+Shift+Enter` |
| Join lines | `Mod+J` (macOS: `Ctrl+J`) |
| Indent / outdent | `Tab` / `Shift+Tab` (with selection or in list item), `Mod+]` / `Mod+[` |
| Toggle comment (`<!-- … -->`) | `Mod+/` |
| Transform case: upper / lower | `Mod+Alt+K U` / `Mod+Alt+K L` |
| Transform case: title | palette |
| Sort lines, reverse, unique (lines of each selection; whole document when nothing is selected) | palette |
| Delete word left / right, to line start | platform standard |

- Undo / redo (`Mod+Z`, `Mod+Shift+Z` / `Mod+Y`) groups consecutive typing, restores selections, and is unlimited for the session. Undo history MUST survive a reload from disk (§4.4) and save.
- Auto-closing pairs: `()`, `[]`, `{}`, `""`, `` ` ``; typing a pair char over a selection **wraps** it (also `*`, `_`, `~`, `` ` ``, which wrap but don't auto-close on an empty cursor).
- Bracket matching highlight; jump to matching bracket `Mod+Shift+\`.

### 5.3 Markdown-aware editing

- **Lists**: `Enter` continues the list (bullet, number + 1, task `- [ ] `); `Enter` on an empty item ends the list (a nested empty item moves up one level instead); `Tab` / `Shift+Tab` nests / un-nests the item (under the previous item's content). Ordered lists are renumbered after insert / delete (line command, or any deletion that removes a line break: selected lines with Backspace / Delete / cut) / move / nest, from their starting number; lists numbered `1.` everywhere keep it.
- **Formatting** (toggle; work on all selections; with an empty cursor, apply to the word or insert the markers around the cursor):

  | Action | Shortcut |
  |---|---|
  | Bold `**` | `Mod+B` |
  | Italic `_` | `Mod+I` |
  | Inline code `` ` `` | `Mod+E` |
  | Strikethrough `~~` | `Mod+Shift+X` |
  | Link `[sel](…)`, cursor in the URL | `Mod+K` |
  | Set heading level (`0` = paragraph) | macOS `Cmd+Alt+0…6`; Windows / Linux `Ctrl+Shift+0…6` |
  | Heading level up / down (`#` count: `=` adds one, `-` removes one, 1 → paragraph) | macOS `Cmd+Alt+=` / `Cmd+Alt+-`; Windows / Linux palette |
  | Toggle task checkbox on line | macOS `Cmd+Alt+X`; Windows / Linux `Mod+Alt+K X` |
  | Blockquote / bullet / numbered list on lines | palette |

  On Windows / Linux, `Ctrl+Alt+<digit / punctuation / letter>` is avoided: it is `AltGr` on many layouts (French `AltGr+3` = `#`, `AltGr+5` = `[`…), see §12.

- **Smart paste**: pasting a one-line URL (`http(s)://`, `mailto:`) over selections makes `[selection](url)` at each one (not inside code); `Mod+K` uses a URL in the clipboard the same way; pasting HTML (from a browser) MAY be converted to markdown (`Mod+Shift+V` pastes plain).
- **Images**: pasting or dropping an image file saves it next to the document (setting `editor.imagesFolder`, default `images`, name `image-YYYYMMDD-HHMMSS[-n].ext`, never over an existing file), and inserts `![](images/…)` (spaces and brackets percent-encoded). A dropped image already inside the document's folder tree is linked where it is, not copied. Dropping a non-image file inserts a relative link. An untitled document asks to be saved first.
- **Tables**: "Format table" (palette, and on `Tab` inside a table) aligns pipes and pads cells (East Asian wide characters and emoji counted as 2; cells split as the renderer does, on every pipe not escaped with `\|`); `Tab` / `Shift+Tab` move between cells; `Enter` at the end of the last row adds a row. Insert / delete column and row, column alignment (left / center / right / none) from the palette; each table edit (format, rows, columns, alignment) is its own undo step.
- **Completion** (popup, `Ctrl+Space` or automatically after trigger characters):
  - `](#` → heading slugs of the document;
  - `](` / `![](` → relative paths from the document's folder (images first for `![`), then `#slug` of the target file after `#`;
  - `[^` → existing footnote IDs;
  - ```` ``` ```` → code fence languages (including `mermaid`), once a letter is typed after an opening fence (`Ctrl+Space` right after it).
  - `:` + 2 or more shortcode characters (`[a-z0-9_+-]`, `:tad`) → **emoji** (P2): rows of the emoji and its `:name:`, names starting with the filter first, then containing it, shorter first, up to 50. `Enter` / `Tab` replace `:filter` with `:name:` (the shortcode, not the glyph: the render, Rich and GitHub draw it, the file stays ASCII); `Esc`, a space or no match leave the text; typing the closing `:` closes the popup. Trigger rules of the insert picker (below): single cursor, not in code / math / raw HTML / front matter / link destinations / URLs, never on paste or undo; the `:` must not follow a letter or digit (`http:`, `12:30`, `a:b` stay quiet). The shortcode table is the render's (`emojis`, as comrak), fetched from Rust on the first trigger, the popup code in a lazy chunk. Setting `editor.emojiSuggest` (default on; off with `editor.suggest` too).
  - Setting `editor.suggest` (default on); `Tab` / `Enter` accept.
- **Insert picker**: typing `;;` with a single cursor (outside code spans, fenced / indented code, math, raw HTML, front matter and URLs; never on paste or undo) opens a small filterable list of structures: link, image, table (3 × 2; a filter that is a size, `4x2` / `t4x2` / `table4x2`, `x` `×` or `*`, columns × body rows up to 20 × 50, offers that table first), code block, math block, Mermaid block, footnote, task list, bullet / numbered list, quote, alert (`> [!NOTE]`…), heading 1–3, horizontal rule, collapsible `<details>`. Typing filters it (fuzzy, as the palette), `Enter` / `Tab` replaces `;;` + the filter with the snippet, block snippets on their own lines with blank lines around, and places the cursor (or a selected placeholder) at its first field, `Tab` to the next (code block: in the language, with fence language completion; table: first header cell; footnote: `[^n]`, n = highest number + 1, and the cursor in its definition added at the end); one undo restores the text before `;;`. `Esc`, a space or text matching nothing leaves what was typed. Also the palette command "Insert…" (no default key). Setting `editor.insertTrigger` (default `;;`, 2–3 characters, `""` = off).
- **Diagnostics** (SHOULD, underline + gutter marker + hover message, toggleable): broken relative link / image path, link to a missing `#anchor`, footnote reference without definition (and the reverse), duplicate heading slug.

### 5.4 Display

- Markdown syntax highlighting of the source, theme-aware; headings slightly larger (setting `editor.headingSizes`, default off: plain monospace sizes, headings bold); **fenced code highlighted with its language** (grammars loaded the first time a fence names them; a list of ~45 common languages and their highlight.js aliases, the rest stays plain in the editor); front matter (YAML / TOML, the renderer's rule) highlighted.
- Font: **monospace by default**, size `14px`, line height `1.6`. The `fontFamily` setting accepts any font, proportional ones included: it works (CodeMirror measures text) but is not polished: tables, list indentation, box selection and rulers stop lining up. "Duospace" fonts (iA Writer Duo / Quattro) are a good middle ground and SHOULD be listed in the setting's documentation. A real **prose mode** (proportional prose, monospace for code, fences and tables) is planned for later (§14).
- **Soft wrap** on by default for markdown (`Alt+Z` toggles), at the window width or at a column, whichever is narrower (setting `editor.wrapColumn`, default `100`; `0` = window width only); wrapped list item lines indented under their text.
- Line numbers (default on), current-line highlight, active-line number accent; a hairline (the border token) separates the gutter from the text.
- Rulers at configurable columns (default none).
- Whitespace rendering: `none` / `boundary` / `trailing` (default **trailing**, so hard-break double spaces are visible) / `all`. Tabs vs spaces: detected per file (setting `editor.detectIndentation`; tabs if more lines start with one, else the most frequent indentation step; fenced code ignored); defaults `insertSpaces: true`, `tabSize: 2`; `.editorconfig` honored (`indent_style`, `indent_size`, `tab_width`, `trim_trailing_whitespace`, `insert_final_newline`; `end_of_line` and `charset` for a file not yet on disk). Precedence: the status bar's choice for the window > `.editorconfig` > detection > settings. Status bar item `Spaces: 2` / `Tab Size: 4` opens indent using spaces / tabs (size), detect, convert indentation.
- Wrapped lines of list items and quotes hang under their text (after the marker and task box); other indented lines under their first character; with a tab in that prefix, the hang is rounded down to a tab stop.
- Indentation guides (on the leading whitespace of each line, setting `editor.indentGuides`); fold markers in the gutter, shown while the pointer is over it (folded ones always).
- **Folding**: by heading section (until next heading of the same or higher level), fenced code block, list item, front matter, HTML block. Fold / unfold: `Cmd+Alt+[` / `]` (macOS), `Ctrl+Shift+[` / `]` (Windows / Linux), as in VS Code; `Mod+Alt+K 0` fold all, `Mod+Alt+K J` unfold all; `Mod+Alt+K 1…6` fold the sections of headings of that level and deeper. Fold all folds nested ranges too (unfolding a section shows its subsections folded). Quotes and tables fold as well; paragraphs don't. Folds persist per file (§11).
- Scroll past end (setting, default on: half a screen).
- **Context lines**: moving the cursor with the keyboard or typing keeps 4 lines visible between it and the top / bottom edge (at most a quarter of the pane), the view following line by line, not animated (Vim's `scrolloff`). Clicks never scroll the view; jumps (find, go to line, outline) center an off-screen target as before.
- Cursor: blinking style setting (`blink` / `smooth` / `solid`; `solid` with reduced motion), width setting.
- Optional editor minimap (MAY, off by default): the preview already has one (`RENDERING_SPEC.md` §13).
- Spell check (SHOULD, off by default): native webview spell checker, language setting; ignores code spans, fences, URLs, math.

### 5.5 Find and replace (editor)

- `Mod+F` find, `Mod+Alt+F` (macOS) / `Ctrl+H` replace: inline panel at the top right of the editor.
- Toggles: match case, whole word, regex (with `$1` / `$&` groups and `\n` in replace), preserve case, **in selection** (the selections when it is turned on, or the cursors' lines; kept through edits). Keys in the panel: `Alt+C` / `W` / `R` / `P` / `L` (`Cmd+Alt+…` on macOS).
- Seeded with a one-line selection, else the word under the cursor (not when `Mod+F` is pressed in the panel itself). Live search from the cursor as you type; live highlight of all matches (+ marks along the scrollbar), counter `n of N` (`? of N` when the selection isn't a match, `No results`, `Invalid regex`; at most 20 000 matches, then `N+`).
- `Enter` / `Shift+Enter` (and `F3` / `Shift+F3` everywhere, plus `Cmd+G` / `Cmd+Shift+G` on macOS) next / previous, wrapping (status hint "Search wrapped"). With the panel closed they use the last query (seeded first if there is none). (`Ctrl+G` is Go to line, §5.6.)
- `Alt+Enter`: turn all matches into selections (multi-cursor); the editor gets the focus.
- Replace one (`Enter` in the replace field; on a selection that isn't a match, it moves to the next one) / replace all (`Mod+Enter`; one undo step).
- `Esc` (in the panel, or in the editor while it is open) closes it, the selection on the current match.
- Search history (`↑` / `↓` in the input, last 50 queries, kept across restarts), shared with preview find; a query is recorded when it is searched for (`Enter`, a step, replace, closing).

### 5.6 Navigation

- **Go to line** `Ctrl+G` (`line[:col]`, out-of-range values clamped): the cursor moves while typing, `Esc` puts it back.
- **Go to heading** `Mod+Shift+O` (also `@` in the finder, which doesn't move the panes while choosing): fuzzy list of headings (read from the source, front matter and code skipped), indented by level; the editor and the preview follow the highlighted one, `Esc` puts both back.
- Next / previous heading in the editor: `Mod+Alt+↓/↑` conflicts with add cursor → use `Ctrl+Alt+↓/↑` on macOS, `Alt+PageDown/PageUp` elsewhere (customizable).
- **Follow link** `Mod+Click` (or `F12` on it; the pointer is a hand over links while `Mod` is held): inline, reference-style (through its definition), autolinks and bare URLs, with the preview's rules (§7): `#anchor` → jump to the heading (the renderer's ids); relative `.md` → open it (§4.2) at its anchor; URL → system browser; image → the preview's zoom viewer (Editor view switches to Split); other local file → revealed.
- **Back / forward** in cursor history `Ctrl+-` / `Ctrl+Shift+-` (macOS), `Alt+←/→` elsewhere; covers jumps across files (once a document has no stop left, back returns to the tab a link left from, reopening its file if the tab was closed). A stop is left by go to line / heading, next / previous heading, follow anchor, jump to source (§9), the find panel's first jump, and any cursor move of more than 10 lines; 50 stops, following edits.
- **Outline** (`Mod+Shift+E`, `view.toggleOutline`; setting `editor.outline`, default off): a panel left of the editor pane in Editor and Rich, `240px` wide by default, titled "Contents", with the look of the preview's sidebar (`RENDERING_SPEC.md` §6): the h1–h3 of the source nested by level (front matter and code skipped), long titles cut with an ellipsis (tooltip: the whole title), "No headings" without any; it scrolls by itself.
  - **Current section**: the last listed heading at or above the cursor's line, in the accent color, kept visible in the panel; none before the first heading.
  - **Click**: the cursor on the heading, near the top, with a stop for back / forward; a folded section around it unfolds; the editor has the focus. The panel is not a pane: `F6` skips it (`Mod+Shift+O` is the keyboard's way to a heading).
  - **Width** (`editor.outlineWidth`, `180`–`400`, default `240`): drag the panel's right edge, double-click it for the default; the text keeps its place and at least `480px`, so a small window narrows the panel without changing the setting. Written once, when the drag ends; every window follows.
  - **Live**: read again `150ms` after the last edit, never on a keystroke, the list rebuilt only when the headings changed; positions follow the edits in between.
  - **Hidden** in Split and Preview (the preview has its own, `t`), in Zen, and in a window narrower than `800px`; the setting doesn't change and the panel comes back by itself. Turning it on where it can't show says so in the status bar (a toast in Zen). Every window follows the setting, live.

### 5.7 Optional modes

- **Vim keybindings** (SHOULD, off by default): `@replit/codemirror-vim`, with `:w`, `:q`, `:e file`.
- **Read-only** (`--readonly`, or file not writable): editing disabled, banner offering "Edit anyway" when the file is writable but opened read-only.

## 6. Views

Four views per tab (Rich gate G1): **Editor**, **Rich** (the source displayed rendered, `RICH_SPEC.md`; behind the setting `rich.enabled`), **Split**, **Preview**. **Zen** (§4.1) is a toggle over Editor or Rich, not a view.

| Action | Shortcut |
|---|---|
| Zen toggle (Editor, Rich; §4.1) | `Mod+Alt+K Z` (`Esc Esc` leaves) |
| Editor only, Rich (`rich.enabled`), Split, Preview only | palette, View menu, switcher (no default key since P1, `Mod+1` / `Mod+2` being the tab keys, §4.1: bind one in `keybindings.json`, §11) |
| Cycle views (the `cycleViews` list) | `Mod+;` |
| Outline panel (Editor, Rich; §5.6) | `Mod+Shift+E` |
| Swap editor / preview sides | palette |
| Toggle split orientation (side by side ↔ stacked) | palette |

- Also a **compact switcher** in the status bar (§10): the current view's name; a click opens a menu of the views (Editor, Rich, Split, Preview, the current one checked, with their keys) and Zen (checked when on, disabled in Split / Preview). The View menu lists the views and Zen (checkmarks, as for the toggles of §11). With `rich.enabled` off, Rich has no menu item, palette command or key, and a `rich` view (`--view`, `defaultView`, remembered for a file) opens as Editor; JSON files never open in Rich.
- The view is per tab; new tabs take: `--view` > for a tab opened by following a `.md` link (§7, §5.6), the view of the tab the link was in > view remembered for this file (§11) > `defaultView` setting (`auto` / `editor` / `rich` / `split` / `preview`; default **`rich`**, Rich gate G1, `editor` while `rich.enabled` is off; `auto`: `split` if the window is ≥ `1100px` wide, else `rich`). Changing `defaultView` in the settings switches the open markdown views at once (live settings, §11).
- **Cycle views** (`view.cycle`, "View: Cycle Views"): the next view of the setting `cycleViews`, a non-empty list of distinct views in order (default `["rich", "preview"]`, e.g. `["rich", "split", "preview"]`); from a view not in the list, its first view. With Rich unavailable (`rich.enabled` off, JSON files) a listed `rich` counts as Editor.
- **Split**: draggable divider, ratio remembered (global), double-click resets to 50 %; each pane has a minimum width of `320px` (stacked: minimum height `160px`); dragging a pane below its minimum collapses it (switches view). Default: editor left, preview right.
- **Focus**: one pane has focus at a time (subtle top border in accent color on the focused pane in Split). `F6` / `Shift+F6` moves focus between panes. Clicking a pane focuses it.
- **Switching view keeps the position**:
  - Editor → Preview: the preview shows the block containing the topmost visible editor line (if the cursor is visible, the block containing the cursor, at the same height).
  - Preview → Editor: the editor shows the source line of the topmost visible preview block; cursor unchanged if it is in the visible range, else moved to that line.
  - A pane shown before and after a switch keeps its top line (Editor ↔ Rich: the editor's top source line, and the cursor). Into Split with scroll sync on (§9), the newly shown pane is placed by the sync mapping from the other one (the sync would re-anchor it there at the next layout change anyway); the cursor rule above still applies to the editor.
  - A preview not rendered yet (or stale, from Editor view) is placed after its first render.
- The preview is built even in Editor view only when needed (lazily on switch), to save CPU; in Split and Preview views it is live.
- **Compact preview in Split**: a split pane is usually narrower than the `1000px` / `1300px` breakpoints of `RENDERING_SPEC.md` §2, so the minimap and the sidebar TOC rarely show there. In Split, the preview therefore never shows the in-document TOC at the top (it would push the content down on every edit); the document outline is the editor's outline panel (§5.6) instead. The minimap follows the normal pane-width rule. Preview view keeps the full `RENDERING_SPEC.md` layout.

## 7. Preview integration

The preview MUST implement `RENDERING_SPEC.md` fully, with the adaptations of its §20 made concrete here.

- **Iframe**: each preview is a **same-origin `iframe`** (served by the app, not `srcdoc`) inside the pane. Consequences:
  - the iframe is its own viewport, so the breakpoints (`700` / `1000` / `1300px`), `position: fixed` elements (TOC sidebar, minimap, toolbar, progress bar, find panel), overlays (zoom, help) and wide-block widths of `mdv.css` / `mdv.js` are automatically relative to the pane, with almost no change to the `mdv` code;
  - full style isolation both ways (the editor's CSS can't leak in, `mdv.css` can't leak out);
  - same-origin: the app reaches the iframe's DOM directly (no `postMessage` protocol) to patch blocks (§8), sync scroll (§9) and read find state;
  - printing prints only the preview's document (`RENDERING_SPEC.md` §18): command "Preview: Print…", menu **File → Print…** on macOS, no default key (`Mod+P` is the finder); from Editor view it asks to switch to Split or Preview.
  - Cost: keyboard events inside the iframe don't reach the app → the iframe forwards every key event that is not a preview shortcut to the app's keybinding dispatcher (so `Mod+P`, `Mod+1`, chords… work with the preview focused). Zoom viewer and help overlay stay inside the pane.
- **Shortcuts scope**: the single-letter shortcuts of `RENDERING_SPEC.md` §16 work **only when the preview has keyboard focus** (always the case in Preview view; in Split, after clicking the preview or `F6`). They never fire while typing in the editor. Setting `preview.singleKeyShortcuts` (default on): when off (e.g. for screen-reader browse mode, which uses the same keys), they are available only through the palette, the preview toolbar and the help overlay (clicking a row of the help runs its command). `Mod+F` opens the find of the focused pane (editor find or preview find). The `Esc` priority list adds: … zoom, help, find, then "focus back to editor" (in Split).
- **Focus and views**: a hidden pane never has keyboard focus. Opening a window in Preview view, or switching to it, gives the focus to the preview (as soon as its first render is shown); keys typed before that act as preview shortcuts and never edit the hidden document.
- **Preferences**: the preview preferences of `RENDERING_SPEC.md` §17 are stored in the app settings / state (§11), not in `localStorage`. Theme is shared by the whole app (§10); the others are `preview.*` settings (`preview.toc`, `preview.justify`, `preview.language` for hyphenation, `preview.codeMode` `scroll` / `wrap` / `wide`, `preview.lineNumbers`, `preview.tablesWide`, `preview.minimap`, `preview.singleKeyShortcuts`), written into `settings.json` by their toggles (`t`, `w`, `l`, `e`, `m`) like the theme.
- **Code highlighting**: a fence language highlight.js doesn't know is plain text; a fence without a language is auto-detected among highlight.js's common languages, only up to 20 000 characters (plain text above: detection runs every candidate language).
- **Heading anchors**: clicking a heading's `#` link copies `#id` (pastes as is into markdown as a link to that section), not a `pome-file://` or app URL; then the toast "Link copied" (`RENDERING_SPEC.md` §4).
- **Relative resources**: images, and links to local files, resolve against the document's folder through a custom protocol (`pome-file://`), with image / media MIME types for embedding. It serves only files **under the document's folder or the window root** (after resolving symlinks and `..`), and only media / image types for embedding; anything else is refused. Untitled documents resolve against the window root. SVG is served as an image (`<img>`), never inlined, so its scripts never run.
- **Links in the preview**: `#anchor` scrolls the preview; a local markdown file (relative, absolute or `file:`, with an optional `#anchor`) opens in pome (§4.2; a link to the current file just scrolls); `http(s)` / `mailto` open in the system browser / mail app; any other local file is revealed in Finder / Explorer / the file manager, never opened or executed; other schemes do nothing (toast). The preview never navigates away.
- **Raw HTML**: rendered, but sanitized on the Rust side (**ammonia**, §8.1): no scripts, no event handlers, no `iframe` / `object` / `embed`, no remote content other than images and media; `data:` URLs only as `<img src>` of PNG / JPEG / GIF / WebP / AVIF (inline base64 images; never SVG, links or other media). Strict CSP on the window and the iframe (`script-src` limited to the app's own bundles).
- **Remote images and media** (badges, screenshots in READMEs; the `src` / `poster` of `<video>`, `<audio>`, their `<source>` and `<track>`): setting `preview.remoteImages`: `allow` (default), `block` (nothing requested; placeholder with "Load remote images", which loads the media too, in a banner for this document, or beside the placeholder in Rich). These are the only network requests the app makes by default (§13.3); they reveal to the image host that the document was opened, as in any browser.
- **Mermaid** runs with `securityLevel: 'strict'` (no HTML labels, no click handlers / JS in diagrams).
- **Front matter**: a leading YAML (`---`) or TOML (`+++`) block is not parsed as markdown. It is rendered at the top of the preview as a compact two-column key / value table like GitHub's (nested values shown as inline code), collapsed by default to one line (`title` value if present, else "Front matter"), click to expand; invalid YAML / TOML falls back to a plain code block. A comment ending the line of a top-level key is shown after its value, muted, with its `#` (P5: `color: #fff` is a comment in YAML, hence an empty value); comments alone on their line, in nested values and in TOML tables are not. Excluded from TOC, find counts and minimap text.
- **Dialect additions** to `RENDERING_SPEC.md` §1 (GitHub supports them): math in `` $`…`$ `` and in ```` ```math ```` fences; emoji shortcodes (`:tada:`).
- **Task list checkboxes** (SHOULD): clicking a checkbox in the preview toggles `[ ]` / `[x]` in the source (single undo step). Otherwise read-only per `RENDERING_SPEC.md`.

## 8. Live update

- Rendering is triggered `150ms` after the last change (setting), and at most every `500ms` while typing continuously (so the preview keeps moving on long bursts).
- Parsing runs on the Rust side, off the UI thread (§8.1); typing MUST never wait on rendering. A newer edit cancels / supersedes an in-flight render (only the latest result is applied).
- **Whole-document render, incremental DOM update**: the Rust side always renders the **whole document** (comrak renders a 2 000-line document in about a millisecond). This is required for correctness: a block's HTML can depend on the rest of the document (link reference definitions, footnote numbering, deduplicated heading IDs, raw HTML such as `<details>` spanning several blocks). The frontend then diffs the result against the DOM **by top-level element**:
  - each top-level element of the new HTML gets a key = hash of its HTML **without** the source-position attributes (`data-src-*`, §9); elements are matched by key (keyed list diff, longest common subsequence, so insertions / deletions don't shift everything);
  - matched elements are kept as they are, only their `data-src-*` attributes are updated (editing a line near the top shifts every position below, but replaces nothing);
  - unmatched elements are inserted / removed;
  - a raw HTML construct spanning several markdown blocks is one top-level element after rendering, so it is diffed as one unit.
  - Consequences:
    - highlighting, MathML, Mermaid and image loads only redo work for new elements (Mermaid SVGs and highlighted code also cached by source + theme, so a block that comes back, e.g. after undo, is free);
    - per-block Wrap / Expand choices (`RENDERING_SPEC.md` §7, §8) are kept for unchanged blocks;
    - the footnote section is an ordinary part of the render, diffed like the rest; the TOC is rebuilt from `headings` (cheap);
    - minimap redraws debounced (existing `80ms`).
- During re-render the preview MUST keep: scroll position (anchored to the block at the top of the view, not raw pixels, so edits above don't make it jump), the open find query and its highlights (recomputed), TOC / minimap state. Footnote popover and zoom viewer are closed if their target changed.
- A document that fails to render (parser panic, caught) shows the last good render with a small error badge; never a blank preview.

### 8.1 Render pipeline

1. **Edit → Rust**: after the debounce, the frontend sends the text to the render thread. For large documents (> 1 MB) it SHOULD send CodeMirror change sets instead, applied to a rope kept in sync on the Rust side, so IPC stays small.
2. **Front matter**: a leading `---` / `+++` block is cut off (keeping the line offset for source positions) and parsed separately (YAML / TOML) into the front matter table of §7.
3. **Parse** the rest with comrak, options: GFM extensions (tables, strikethrough, autolinks, task lists, tag filter off), `footnotes`, `alerts`, `math_dollars` (+ `math_dollars_block`: `$$` alone on a line opens a display block, blank lines allowed), `math_code`, `shortcodes`, `header_ids` (GitHub slugs, deduplicated `-1`, `-2`…), `sourcepos`, raw HTML allowed (then sanitized, step 5).
4. **Format** with a custom pome formatter (AST walk) producing the structure `mdv.css` / `mdv.js` expect: footnote section, alert markup, task list classes, code fence `class="language-x"`, math spans for Temml, `data-src-line` / `data-src-end` attributes. Every wrapper the page needs (code box, table scroll box, Mermaid, display math, front matter) is written here, so the frontend never replaces a top-level element (§8 diff). Where `mdv.css` relies on pandoc-specific markup, `mdv.css` is adapted rather than imitating pandoc: the target is the features of `RENDERING_SPEC.md`, not pandoc's HTML.
5. **Sanitize** raw HTML with **ammonia** (§7 rules), on the whole document.
6. **Reply** `{ html, headings, footnotes, frontMatter }` for the whole document. Large payloads go through Tauri's raw IPC response (bytes, not a JSON-escaped string).
7. **Frontend**: keyed diff of top-level elements (§8), then runs the JS-only steps on new elements: math spans → MathML with **Temml**, highlight.js, Mermaid (lazy, §13.1).

Tested with HTML snapshot tests on a corpus of documents (GFM spec examples, real READMEs, edge cases of every `RENDERING_SPEC.md` feature), reviewed once and then pinned. The same crate renders whole documents for the CLI and HTML export. `mdv` MAY later switch from pandoc to `pome-render` (e.g. `pome render file.md`), so both tools share one renderer.

## 9. Editor ↔ preview sync

- Every rendered top-level block (and list items, table rows and cells, nested blocks) carries `data-src-line` / `data-src-end` from comrak's source positions (`sourcepos`). Inline nodes carry no column: the clicked word is found in the source lines by text matching (jump to source, below). These attributes are excluded from the diff keys and updated in place (§8).
- Editor positions use CodeMirror's line blocks (`lineBlockAt`), so soft-wrapped lines and folded regions map correctly.
- **Scroll sync** (Split view, setting `sync.scroll`, default on, toggle in palette / status bar / View menu):
  - The pane being scrolled by the user drives; the other follows. Mapping: find the block spanning the driving pane's top line, interpolate linearly inside it by line (editor) or pixel (preview) fraction; the gaps between blocks (blank lines, margins) are interpolated too.
  - Both panes reach their top and bottom together: within one screen of either end of the driver, the follower's offset to the mapping is eased out linearly (no jump at the edge; with scroll past end, the driver's end is the editor's last scroll position, the last line at mid-screen).
  - The follower scroll is not smooth-animated (to avoid lag), and doesn't feed back (driver lock for `100ms` after the last user scroll).
  - Expanded / wide blocks, diagrams and images loading MUST NOT break the mapping (re-anchor after layout changes): after an edit or an editor scroll, the preview is re-anchored to the editor; after a preview scroll, the preview keeps its place (its own layout anchor, R §19) and the editor isn't moved until the next scroll.
- **Cursor sync**: moving the cursor in the editor (keyboard / click, not typing) scrolls the preview so that the corresponding block is visible, only if it isn't already (it then lands at a third of the view); off with scroll sync. The element under the cursor (list item, table row, nested paragraph, else the block) gets a faint left marker in the preview, in Split view (setting `preview.cursorMarker`, default on).
- **Jump to source**: `Mod+Click` on non-link content in the preview puts the editor cursor at the source line of the clicked element (the deepest one with a position), at the clicked word when it can be matched in its source lines (whole word, case-sensitive then not; among several, the one at the nearest relative position; a table cell searches its own cell; a code block maps to the clicked code line), else at the start of its first line; the cursor is scrolled into view (centered if it was off screen), the editor focused, and Preview switches to Split first. Rendered math and diagrams jump to their block's start. Double- and triple-click keep the native word / paragraph selection (no jump), so text can be selected and copied; links, buttons and fields keep their click; overlays (zoom, help, find, toolbar, TOC, minimap, footnote popover) are never targets.
- **Jump to preview**: palette "Reveal in preview" (`Mod+Alt+K V`) scrolls the preview so the cursor's element (the cursor marker's target; the next block for a line between blocks) is at a third of the view, and flashes it (accent background fading over 600 ms; with reduced motion, a static outline for that time). From Editor view it switches to Split first and reveals after the first render; the focus stays where it is.

## 10. App chrome

- **Status bar** (bottom, `24px`, can be hidden): bottom left the window bar (§4.1); bottom right, with a non-empty selection outside Preview view, `n chars, m lines` just before `Ln x, Col y` (summed over every selection: characters as code points, a line break counting one; lines touched, a range ending at a line's start not counting that line; computed on selection change only); `Ln x, Col y` (or "`n` selections"), word count / reading time (of selection if any), language mode (Markdown), indentation, encoding, line endings, view switcher (§6), scroll sync toggle, dirty / read-only indicator. Clicking an item opens the matching action.
- **Command palette** (`Mod+Shift+P`): every command enabled in the current context, fuzzy matched (equal scores: shorter title first), showing its shortcut; commands recently run from the palette first (last 20, remembered across restarts). Every feature MUST be a registered command (this is also the extension point, §14).
- **Menus**: native menu bar on macOS (App, File, Edit, Selection, View, Go, Window, Help; the Window menu has Switch Window… and lists the windows; items run their command in the focused window, a command whose context doesn't hold there does nothing); on Windows / Linux, a native menu bar that can be hidden (toggle `Alt`).
- **Theme**: one app-wide **list of color themes** (P2), setting `theme`: `system` (default: GitHub light or GitHub dark following the OS appearance, live), `github-light`, `github-dark`, `solarized-light`, `solarized-dark`, `catppuccin-latte`, `catppuccin-mocha`, `flexoki-light`, `flexoki-dark`, `gruvbox-light`, `gruvbox-dark` (P9; `RENDERING_SPEC.md` §3), applying to the window chrome, the editor and the preview together; each entry resolves to an appearance (light / dark) and a palette (its family: GitHub, Solarized, Catppuccin, Flexoki, Gruvbox). Toggles write the setting (no status bar item, P2 owner check): **Theme: Toggle Light / Dark** (`theme.cycle`, `Mod+Alt+K T`, preview `d`) switches to the other side of the current family; from `system`, to GitHub's side opposite to the one shown. **Theme: Change Color Theme…** (`theme.choose`, P10) is a quick pick in three sections, System / Light / Dark: the theme the highlight rests on applies to the window at once, without being written; `Enter` writes the setting; `Esc`, a click outside or losing the focus goes back to the setting (its value at that moment, if it changed meanwhile). One command per entry (`theme.system`, `theme.githubLight`, `theme.catppuccinMocha`…) exists for keybindings, not listed in the palette. Editor color themes are derived from the same tokens. Text and muted text have a contrast of 4.5:1 or more on the background; accents and syntax colors are each palette's official ones, even below (Solarized, Catppuccin Latte). Print is always GitHub light. User theme files (custom tokens) are MAY (backlog). Files from before 0.3 (`theme` `auto` / `light` / `dark` with `theme.light` / `theme.dark` palettes) are migrated at startup (§11).
- **Top edge**: with no tab bar shown (a single tab, `tabBar: auto`), a hairline at the top of the content (where the tab bar's bottom border would be) separates it from the title bar.
- **Completion popup** (insert picker §5.3, the slash menu `RICH_SPEC.md` §7, link / fence suggestions): the theme's UI colors (UI background, divider border, rounded corners, shadow), system font at 13 px, the selected row in the selection tint with an accent bar on its left edge, matched letters in the accent color, details muted. Insert picker rows: a drawn glyph (accent; alerts in their Preview color), the item's name, and the markdown it inserts in a small monospace pill on the right ("Compact", Rich gate G4).
- **Notifications**: the preview toast style (`RENDERING_SPEC.md` §5) is reused for app messages (saved, reloaded, errors); errors stay until dismissed, or until their cause is gone (settings problems, §11: replaced when they change, removed once the file is valid).
- **Help**: `F1` opens a keyboard shortcut reference (searchable), including the preview shortcuts. The Help menu also has the guide, the shortcuts sheet and Check for Updates… (§15), Copy Diagnostics and Open Log Folder (§13.6).

## 11. Settings and state

- **Settings**: JSON files with comments, in the OS config folder (`~/Library/Application Support/pome/`, `%APPDATA%\pome\`, `$XDG_CONFIG_HOME/pome/`):
  - `settings.json`: user preferences (all settings mentioned in this spec, preview settings of `RENDERING_SPEC.md` §17 included). Keys are flat and dotted like VS Code (`"editor.fontSize": 14`); nested objects are accepted. Opened in the editor itself via `Mod+,` (created on first open with the `$schema` line and a comment naming the commands below, no setting written in it), with completion and validation from a JSON schema (`settings.schema.json`, written next to it, also usable by other editors through `"$schema"`). The schema is the one description of every setting: type, default, range, description, **section** (general, editor, files, preview, sync, rich, zen, finder, debug: the key's prefix, `general` for keys without one and `app.*`; pome's `section` keyword, their order and titles in `sections`), a label per enum value (`enumDescriptions`) and what it takes in words (`x-expected`); Rust and the frontend validate from it with the same answers and messages. Unknown keys and wrong values (not an empty group such as `"preview": {}`) are reported and the default is used for them (not the last valid value). The file and every pome write to it (save, toggles, the commands below, the migration) work through a **symlink** to its target (dotfiles kept in git), and changes to the target are seen; a link whose target doesn't exist is reported (defaults used), and no command replaces or fills it. Toggles that change a setting (theme) write it into the file, keeping its comments. Editing it in pome:
    - **applied on save**: changes apply on an explicit save (`Mod+S`), never by auto save (§4.2), or when the file changes outside pome; the dirty dot shows pending changes;
    - **squiggles** as you type (lint): syntax errors, wrong values (red) and unknown keys (warning), with the message Rust would give; hovering a key shows its description, type or values, default and current value (and that the default is used, for a wrong one);
    - an **error toast** only when the problems can't be seen where the user types: the file changed outside pome (another editor, `git pull`) or problems at launch, with "Open settings"; it is replaced when the problems change and removed once the file is valid. "Outside" is told by content: what is on disk isn't what pome last wrote (save, toggle);
    - **completion**: keys are grouped by section, those already in the file last ("Already set"), the description of the selected one beside the list when there is room; picking one inserts it with its default value (and a comma when another key follows), the value selected and its suggestions open, the default first: enums with their labels, booleans, a number's default with its range; `Enter` keeps the default, typing replaces it. A free number or text offers nothing while it is typed. `editor.fontFamily` lists the installed fonts, monospace ones first (macOS; the default only elsewhere until step 45), written with the `monospace` fallback; `preview.language` common language tags, found by name too, the system's first; `cycleViews` the views not listed yet; a quote already after the cursor is replaced, never doubled. The list opens by itself once a key is being typed, never after a `,` alone (`Enter` there is a new line).
  - **Commands** (palette and app menu): **Preferences: Change Setting…** (`settings.change`): a quick pick of every setting: its key, current value (`modified` when it isn't the default) and description (whole on the selected row), grouped by section; a query gives a flat list, keys matching it (fuzzy) first, then settings with its words in their description or values. `Enter` flips a boolean, the pick staying open on its row; opens a sub-pick for an enum (current and default values marked); opens an input checked by the validator for a number, text or list (JSON), the message under it, nothing written while it is wrong; `Esc` there goes back to the list. Changes apply at once. If `settings.json` is open in the window with unsaved changes, it first asks to save it or to show it; a file with a syntax error isn't written, the error says where. `Mod+Backspace` on a modified setting, or one whose value in the file is wrong (`invalid`), resets it in place (its keys are shown on the selected row; on another row they edit the query). **Preferences: Open Default Settings** (`settings.openDefaults`): a read-only tab named `Default Settings`, generated from the schema, by section (each folds), each setting with its description, its values or range, and its default; hover as in `settings.json`, no completion. It opens after the `settings.json` tab if there is one, else after the active tab; opened again, it gets the focus. It is never saved, kept in the recent files or restored. **Preferences: Show Modified Settings** (`settings.showModified`): a quick pick of the settings that differ from their default, by section: key, value, default; one whose value is wrong counts, shown as written (`invalid`, with what was expected), one written with its default doesn't; "No settings changed" if there are none. `Enter` opens `settings.json` at that line, the value selected; `Mod+Backspace` resets it, the pick staying open. **Preferences: Reset Setting to Default…** (`settings.reset`): the same list, `Enter` resets, the pick staying open. A reset removes the key from the file, wherever it is written (a nested object left with nothing in it, not even a comment, goes too), comments kept. Both ask about unsaved changes as Change Setting does. All of them write the file as toggles do: comments and order kept, a key given in a nested object changed there (everywhere if it is written twice), a new key added at the end. No settings form page (owner, Phase 9.5): the quick pick is the settings UI.
  - **Toggles** for common settings (palette, View menu, bindable): View: Toggle Line Numbers (`editor.lineNumbers`), View: Toggle Heading Sizes (`editor.headingSizes`), View: Toggle Whitespace (`editor.renderWhitespace` `all` ↔ `trailing`; from `none` / `boundary` to `all`), Rich: Toggle Reveal All Markers (`rich.revealAll`), besides theme, word wrap and scroll sync. No default key for the four; View: Toggle Outline (`editor.outline`, §5.6) has `Mod+Shift+E`. The View menu shows these toggles, the outline, word wrap and scroll sync with a checkmark (whitespace: checked for `all`); Reveal All Markers is there, and in the palette, only with `rich.enabled` on. The status bar confirms the new value, and says where it shows (the Editor, Rich) when the current view doesn't show it. **Theme migration** (P2, `0.3.0`): an old file is rewritten once at startup, comments kept: `auto` (or no `theme`) with GitHub palettes → `system`; `light` → `<theme.light>-light`; `dark` → `<theme.dark>-dark`; `auto` with a Solarized palette → the entry of the OS appearance at that moment, with a toast saying so (`system` is GitHub only); `theme.light` / `theme.dark` and the old template's commented-out lines removed. Unwritable file: the translation applies in memory (also for old keys written later), and an error toast says so.
  - `keybindings.json`: overrides, VS Code format (`key`, `command`, `when`), where `when` can test `editorFocus`, `previewFocus`, `view == split`, etc. A `"-command.id"` entry removes that command's default binding, an empty `command` unbinds the key; `"os": "mac" | "windows" | "linux"` (pome's addition) limits an entry to one platform, so one file can be shared across machines; key strings use VS Code syntax (`cmd+shift+p`, chords `ctrl+k ctrl+s`; `cmd` = the Meta key on every platform). Opened by "Preferences: Open Keyboard Shortcuts (JSON)" (created with a commented example, completion of command ids and `when` keys); applied on save as `settings.json` (no auto save); bad entries are skipped, the rest applies, and are shown as squiggles while typing (bad `key` string, unknown command id, bad `os`; as warnings, the entry kept: unknown `when` key, unknown field; a removal of a binding that isn't there), hovering a command id shows its title and default key, or by a toast with their line under the same rule as `settings.json` (changed outside pome, launch).
- `files.autoSave` (`off` / `onFocusChange` / `afterDelay`, default `off`) and `files.autoSaveDelay` (milliseconds, default `1000`, 200–60000, out of range → warning and the default; live), §4.2.
- `editor.outline` (default `false`): the outline panel in Editor and Rich (§5.6); `editor.outlineWidth` (default `240`): its width, in px.
- `rich.enabled` (default `true` since the Rich review gate, `RICH_SPEC.md` §3 "Rollout"): the Rich view (§6); turning it off moves tabs in Rich to Editor (Zen kept).
- `rich.slashMenu` (default `true`): in Rich, `/` at the start of an empty block opens the insert picker (`RICH_SPEC.md` §7). `rich.revealAll` (default `false`): Rich shows every markdown marker, not only at the cursor; drawn images, math, diagrams and tables stay (`RICH_SPEC.md` §10).
- `finder.defaultMode` (`browse` / `search`, default `browse`): the mode the finder opens in (`FINDER_SPEC.md` §4).
- `finder.showGitignored` (default `false`), `finder.showTrackedDotFolders` (default `false`), `finder.showDotFiles` (default `false`), `finder.extraExtensions` (default `[]`: extensions without the dot, e.g. `["txt", "mdx"]`): what the finder lists besides markdown files (`FINDER_SPEC.md` §5, §10); live, the indexes in use are rebuilt.
- **Defaults** MUST make the app good with no settings file.
- **Session** (SHOULD, setting `restoreSession`, default on when launched without a file): windows, their tabs, order and active tab are restored on the next launch (with hot-exit buffers, §4.2). `pome file.md` with no running instance opens just that file (plus restored windows only if the setting is `always`).
- **State** (not user-edited, app data folder): recent files, recently closed tabs, window geometry, split ratio, **per root folder** (LRU of 50) the file tabs of the last window closed with that root (§3; untitled buffers excluded), per root folder (50) the finder's past queries (200, `FINDER_SPEC.md` §9.2; cleared with the recent files and the folders' tabs by "Clear Recently Opened", §4.2), and **per file** (keyed by absolute path, LRU of 500 files): view and Zen (§6, §4.1; a `zen` stored before gate G1 as the view Zen was entered from reads as on), cursor / selections, scroll, folds, preview scroll. Reopening a file restores them (`:line` in the CLI wins for the cursor).
- **Portable mode** (MAY): if a `data/` folder exists next to the executable, settings and state are stored there (USB-stick use, like VS Code portable).
- Read / write failures of settings or state are reported once (toast) and never block the app.

## 12. Keyboard shortcut principles

- Platform conventions: `Mod` = `Cmd` / `Ctrl`; standard OS text-editing keys (word / line navigation, `Home` / `End`, emacs keys on macOS) MUST work.
- Defaults follow VS Code when VS Code and Sublime differ.
- Two-key chords supported, with a status bar hint after the first key. Chord prefix is `Mod+Alt+K` (VS Code uses `Mod+K`, which pome keeps for "insert link"); second key without modifier (`Mod+Alt+K Z` = Zen mode).
- No single-key shortcut ever acts while the editor has focus. Preview single-letter keys only with preview focus (§7).
- All bindings rebindable (§11); conflicts are reported in the shortcut reference.
- **Keyboard layouts**:
  - letters and punctuation are matched on the **character produced** (`KeyboardEvent.key`), so `Mod+/` means "the key that types `/`" on any layout (on AZERTY, `Mod+Shift+:`), whatever `Shift` (and on macOS `Option`) it needs (`Mod+]` = `⌘⌥⇧)` on a French Mac); the same rule for app keys and editing keys; letters fall back to the physical key (`code`) when the layout produces non-Latin characters (Cyrillic, Greek…), so `Mod+S` still saves, and on macOS when `Option` is held (it changes the character: `Alt+Z` is the key at the US `Z` position, `⌥W` on AZERTY);
  - a punctuation binding that names `Shift` or `Alt` (`Mod+Shift+]`, `Mod+Alt+[`) is matched on the **physical key** at that US position, modifiers exact, since those modifiers change the character typed (`Mod+Shift+]` is `⌘⇧$` on a French Mac);
  - accepted gaps (rebind if needed): characters behind AltGr can't be shortcuts on Windows / Linux (`Mod+[` / `Mod+]` on AZERTY / QWERTZ); on a German Mac `⌘⌥5` / `⌘⌥6` are the heading keys, not `Mod+[` / `Mod+]`; on German Windows / Linux `Ctrl+=` is `Ctrl+Shift+0` (heading 0; zoom in stays on `Ctrl++`). Checked by the layout tests (US, French AZERTY, German QWERTZ, both platforms);
  - digits are matched on the physical key (`Digit1`…), since on AZERTY they need `Shift`;
  - **AltGr**: on Windows / Linux, a `Ctrl+Alt+key` combination that produces a printable character on the current layout is text input, never a shortcut. Default bindings avoid `Ctrl+Alt+<character>` on Windows / Linux (only arrows, `PageUp/Down` and the `Mod+Alt+K` chord prefix use it); users of layouts where `AltGr+K` types a letter (e.g. Hungarian) rebind the prefix;
  - on macOS, `Option+key` without `Cmd` / `Ctrl` types characters (dead keys) and is never a default shortcut, except `Alt+Z`, `Alt+↑/↓` and `Alt+Click`, as in VS Code.
- **Webview defaults disabled**: the built-in shortcuts of the webviews MUST be disabled so they can't reload or break the app: reload (`F5`, `Mod+R`, `Mod+Shift+R`), print dialog (`Mod+P`), WebView2's own find bar (`Mod+F`), browser zoom (`Mod+wheel`, replaced by the app's UI zoom §13.5), back / forward navigation (`Alt+←/→`, mouse buttons 4 / 5), devtools (except in debug builds), and the default context menu (replaced by the app's). A window MUST NOT navigate away from the app's own pages: links never load in it (click handler), and the shell refuses any other URL.

## 13. Performance, reliability, accessibility

**Targets** (on a 2020-class laptop). They are measured on all 3 platforms from the very first prototype (WebKitGTK and WebView2 are the risks, §2), and only then fixed for good:

| Metric | Target |
|---|---|
| Cold start, `pome file.md` to editable text | < 500 ms (macOS), < 700 ms (Windows), < 800 ms (Linux) |
| `pome file.md` with the app already running (new tab or new window) | < 150 ms |
| Key press to screen, any document | < 16 ms (one frame); Rich too, on the 2 000-line corpus documents (`RICH_SPEC.md` §10) |
| Switch Editor ↔ Rich, 2 000-line doc | < 100 ms; Rich's complex blocks within the preview update target |
| Preview update after debounce, 2 000-line doc | < 50 ms (excluding Mermaid) |
| Open a 10 MB / 200 000-line file | editable < 1 s, and stays responsive: above 5 MB the preview is paused, with a banner "Preview paused (large file) — Render anyway" |
| Memory, one window, all its processes (app + webview + GPU) | macOS: Editor view < 250 MiB, Split on a typical 2 000-line doc < 320 MiB, rich doc (math + Mermaid) < 450 MiB (the WKWebView floor alone is ≈ 180 MiB), the Rich view ≤ Split on the same doc; Windows / Linux: set in step 26 from measurements; + < 10 MB per extra background tab; **no growth** over a long editing session (leak check) |
| Finder (`FINDER_SPEC.md` §12) | open < 50 ms, first rows on a new root < 200 ms, keystroke to results < 16 ms at 50 000 files |
| Installed size | < 20 MB (excluding OS webview) |

### 13.1 Performance techniques

**Startup**

- The window is created hidden and shown on the first paint of the editor (no white flash, theme applied before paint). The editor is shown first; the preview iframe loads right after, without delaying typing.
- Frontend: no UI framework (or a very small one); the code is split so the first screen loads only the shell + CodeMirror + markdown mode. Palette, settings UI, the finder, find in files, Vim mode, diagnostics, the Rich view (its decorations and stylesheet) are loaded on first use.
- Highlight.js: core + only the languages used by the document's fences, loaded on demand (and the editor's embedded language grammars likewise). Temml only if the document has math; Mermaid only if it has a diagram.
- Settings, state and session are read in parallel with webview startup (Rust side), and passed with the first page.
- **Keep running** (setting, default on for macOS where it's the platform norm, off elsewhere): closing the last window keeps the process alive (menu bar on macOS, no tray icon elsewhere unless enabled), so the next `pome file.md` is a warm start. With the app running, one hidden window MAY be **pre-warmed** (webview and editor loaded, no document) so a new window appears instantly; it costs one webview's memory, so it's a setting (default on with keep running).

**Typing and the editor**

- **One CodeMirror view per window**; tabs are `EditorState`s swapped into it (state switch is a few ms). Background tabs cost their text + undo history only.
- Typing never waits on rendering: the render is debounced (§8), runs on a Rust thread, and an obsolete render is dropped.
- Status bar values that cost something (word count) are computed debounced (`300ms`), on the selection or incrementally.
- Diagnostics (§5.3) run in a worker / on the Rust side, debounced, never on the keystroke path.

**Preview**

- Whole-document render in Rust + keyed DOM diff (§8): the DOM work is proportional to what changed, not to the document.
- **Lazy work by visibility**: highlight.js, math and Mermaid work on blocks near the viewport first (`IntersectionObserver`, margin one screen), the rest afterwards in idle slices; images use `loading="lazy"` and `decoding="async"`, with their size reserved when known; a later size change above the view (an image loading) keeps the block at the top of the view in place (re-anchoring, §9).
- Long documents: no special mode. `content-visibility: auto` on far blocks was tried and made scrolling worse in WebKit (measured: a 5 000-block document scrolls at one frame without it, with frames of ~180 ms with it); very long documents are not a target.
- Caches by content + theme, kept across renders and owned by the window (a reloaded preview iframe, and later the tabs of the window, reuse them), bounded by entry count and size: highlighted code, Temml output, Mermaid SVGs.
- Scroll sync, active TOC entry, progress bar: computed in one `requestAnimationFrame` per frame, from a block position table rebuilt only after layout changes (`ResizeObserver`), never by measuring the DOM on each scroll event.
- Background tabs release their preview (iframe destroyed, only the 3 most recently used tabs keep theirs); reactivation re-renders from the text (render + caches), < 100 ms for a typical doc.
- No render at all in Editor view (§6).

**IPC and Rust side**

- Render results sent as raw bytes (§8.1); text sent only after the debounce, as change sets above 1 MB.
- File walks run on a Rust thread and stop when they're no longer needed (find in files: the query changes; finder: no window is left on its root). The finder's index stays in Rust, one per root, kept current by a file watcher; matching runs beside it and only the rows shown reach the frontend (`FINDER_SPEC.md` §5.1, §12). Find in files streams its results.
- Release builds with LTO, `opt-level = 3` for the render crate.

**Measurement**

- Built-in performance log (setting `debug.perf`): startup phases, render / diff / highlight timings per update, written to the log (§13.6).
- Benchmarks in CI (§13.4): render of a corpus of documents (Rust), and startup / typing latency scripted on the 3 platforms; a regression of more than 10 % fails the build.

### 13.2 Reliability

- Never lose user text: atomic save (§4.2), crash backups (§4.2), files with unknown encoding opened read-only.
- A preview failure (rendering, Mermaid, highlighting) MUST never affect the editor.

### 13.3 Privacy and network

- Fully offline; no telemetry. No network access except the remote images and media of a document (§7, can be blocked) and an optional update check (off by default).

### 13.4 Testing

- **Render crate** (Rust): HTML snapshot tests on a corpus (GFM spec examples, real-world READMEs, one document per `RENDERING_SPEC.md` feature, edge cases: front matter, `<details>`, footnotes, duplicate headings, huge tables); fuzzing (`cargo fuzz`) for panics; benchmarks.
- **Preview diff**: property tests: for random edit sequences, the diffed DOM MUST equal a fresh full render.
- **Rust app side**: unit tests for save (atomic, symlinks, hard links, permissions, encodings, line endings), watcher, CLI argument forwarding, `--wait` exit codes.
- **Frontend**: unit tests of editor commands (multi-cursor, markdown editing, table formatting) against CodeMirror states, without a webview.
- **End to end**: WebDriver (`tauri-driver`) on Windows and Linux, scripted UI tests on macOS: open / edit / save, views, scroll sync, external changes, hot exit after a killed process.
- **Visual**: screenshots of the preview corpus in both themes on the 3 engines, compared to approved baselines; the same corpus in the Rich view (the editor and its Rich extension in a test page).
- **Keyboard**: shortcut tests with US, French AZERTY, German QWERTZ layouts (§12).

### 13.5 Accessibility

- Every action reachable by keyboard; visible focus rings.
- Screen readers: CodeMirror's ARIA support for the editor; preview is regular semantic HTML (with `preview.singleKeyShortcuts` off for browse mode, §7); palette and dialogs are labelled.
- Respect OS reduced-motion (no smooth scrolling), high-contrast and font-size settings; UI zoom `Mod+=` / `Mod+-` / `Mod+0` (whole window through the webview's zoom, steps of ×1.1, 50–300 %, kept across restarts for every window).
- IME composition and bidirectional text MUST work in the editor.

### 13.6 Logs and diagnostics

- No telemetry, so diagnosis is local: a rotating log file (5 × 1 MB) in the app data folder (`logs/`): errors, warnings, startup phases, and timings when `debug.perf` is on. Never document content.
- Rust panics and webview crashes are caught: the log gets the backtrace, the user gets a toast with "Open log folder"; the unsaved buffers are safe (hot exit backup, §4.2).
- Palette commands: "Open log folder", "Copy diagnostics" (version, OS, webview version, settings that differ from defaults as Show Modified Settings lists them, §11, without the wrong values) for bug reports.

## 14. Extensibility (for later features)

Constraints on the architecture of the first release so that later features fit without rewrites:

- **Pure render pipeline**: the `pome-render` Rust crate (§8.1), `render(markdownText, { options }) → { html, headings, footnotes, frontMatter }`, with no dependency on the editor, the UI or the file system (the JS steps — Temml, highlight.js, Mermaid — stay in the preview). It can then render any text, whatever its source.
- **Document sources**: a document is `{ text, path?, origin }` where origin is `file`, `untitled` or `stdin`; new origins can be added, read-only origins open read-only.
- **Command registry**: every action is a named command (palette, menus, keybindings, CLI all go through it); new features add commands and `when` contexts.
- **Pane layout**: the window layout is a small tree of panes (editor, preview); the first release only uses the Editor / Split / Preview layouts, but a third pane must be addable.
- **Gutter decorations API** in the editor (used by diagnostics in the first release).

Planned features (not in the first release):

- **Git integration**, including a rendered diff of the document. Specified separately when its phase comes.
- **Prose mode**: proportional font for prose with monospace kept for code spans, fences, tables and front matter; optional dimming of markdown syntax (iA Writer-like). Partly delivered by the Rich view (`RICH_SPEC.md`: proportional prose, monospace code, markers dimmed or hidden); a prose mode for the source Editor itself stays for later.
- File tree, workspace-wide find / replace, split editor groups (several tabs visible side by side).
- Export: HTML (self-contained, like `mdv` output), PDF (print path of `RENDERING_SPEC.md` §18).
- Wiki links / backlinks across a folder.

## 15. Distribution

| Platform | Packages |
|---|---|
| macOS | Universal (`arm64` + `x86_64`) `.app` in a `.dmg`, ad hoc signed, **not notarized** (no Apple Developer account: the first open needs Open Anyway / `xattr`, documented in the README and the guide); no Homebrew cask for now (backlog). macOS 12+. Built by the release workflow on a `v*` tag (`dev/RELEASE.md`). |
| Windows (after the first release) | `.msi` and per-user `.exe` installer (WebView2 bootstrap), plus a portable `.zip`; `winget`. Windows 10+. |
| Linux (after the first release) | AppImage, `.deb`, `.rpm`; Flatpak later. `x86_64` and `arm64`. |

- File associations for `.md` / `.markdown` (opt-in on Windows / Linux), "Open with pome". On macOS pome declares itself an editor of both, not the default handler (rank Alternate); files opened by the OS (Finder, `open`, a drop on the Dock icon) open like `pome <file>` (§3), cold or warm.
- CLI on PATH (§3).
- Auto-update: after the first release (Tauri's signed updater, off by default). Until then **Help → Check for Updates…** opens the Releases page in the browser.
- User docs ship with the app: a one-page guide and a keyboard shortcuts sheet generated from the default keymap (it can't drift from it), opened read-only in Preview by **Help → pome Guide** / **Keyboard Shortcuts Sheet** (`help.guide`, `help.shortcutsSheet`); `F1` stays the in-app reference with the user's own bindings.

## 16. Planning, decisions, risks

**Planning**: phases and the order in which features are implemented are defined in a separate planning document, not here. This spec describes the target of the first release (`0.1.0`) as a whole.

**Decisions**

- Tabs in the first release (§4.1).
- Name: `pome`.
- `Mod+K` inserts a link (the convention of GitHub, Notion, Obsidian, Typora…). VS Code's `Mod+K …` two-key shortcuts use the `Mod+Alt+K` prefix instead (§12).
- Parser: **comrak** (§2, §8.1). Compared with markdown-it: closer to GitHub (port of `cmark-gfm`, extensions built in), faster, column-level source positions, reusable from the CLI; costs: HTML adjustments to fit `mdv.css` are done in Rust, IPC per render (small), math still needs a Temml pass in JS.
- Whole-document render + keyed DOM diff, not per-block rendering (§8): correct by construction.
- Preview output: feature parity with `RENDERING_SPEC.md`, not HTML identity with `mdv` / pandoc (§1, §8.1).
- Preview in a same-origin `iframe`, not a shadow root (§7).
- Fonts: monospace by default, any font allowed via settings, first-class prose mode later (§5.4, §14).
- UI in English only; git integration after the first release.

**Risks to validate early** (by measurement on a prototype, before the bulk of the work)

- WebKitGTK on Linux: typing latency, scrolling, IME, MathML (§2, §13).
- WebView2 memory and cold start on Windows (§13).
- Keyboard forwarding from the preview iframe, and focus handling between editor and preview (§7).
