# Finder specification

Status: **adopted** (2026-12-16) as Phase 9 (steps F1–F4, `dev/PLAN.md`), before Windows / Linux (Phase 10). From the owner's backlog item "File browser in the spirit of yazi" (gate 5), tried first as a standalone prototype (§15). The edits listed in §13 go into `EDITOR_SPEC.md` with the step that builds each behavior. This file is the reference for the finder; it **replaces Quick Open** (`EDITOR_SPEC.md` §4.3).

Conventions: as `EDITOR_SPEC.md` (**MUST** / **SHOULD** / **MAY**, `Mod`). "E §n" = `EDITOR_SPEC.md`. "Root" = the window's root folder (E §4.1). Paths in the finder are relative to the root, `/`-separated on every OS.

---

## 1. Goals and non-goals

One keyboard-first popup to find, browse, preview, open and create files under the window's root. It mixes a fuzzy finder, shell-style path completion and yazi-style columns with a preview.

**Goals**

- Browse the folder structure and preview a file before opening it.
- Jump to a known file in a few keystrokes (fuzzy search on the path).
- Create a file, and its missing folders, by typing its path.
- Keep everything Quick Open does today: `name:42`, `@heading`, open tabs marked, recent files, open in a new window, change the root.

**Non-goals**

- No permanent sidebar or file tree: the finder is summoned, used and dismissed (E §1).
- No rename, move, copy or delete.
- No browsing above the root (changing the root is the way, §4.4).
- No search in file contents ("Find in files", E §4.3, stays a separate backlog item).
- The keys inside the popup are fixed, as in the palette and quick picks. The commands that open it are rebindable (§3).

## 2. Terms

| Term | Meaning |
|---|---|
| **Query** | The text in the finder's field. With the mode, it is the **single source of truth**: every navigation action only changes them, and the lists follow. |
| **Mode** | **Browse** or **Search**, chosen by the user, never by the text (§4). |
| **List** | What the mode and the query show: Path, Recent, Fuzzy or Headings (§4). "In Path mode" below means "while the Path list shows", and so on. |
| **Listed types** | Extensions listed by default: `md markdown mdown mkd` (as Quick Open), plus the setting `finder.extraExtensions` (§10). Case-insensitive. |
| **Text types** | What `Enter` opens in pome: the default listed types, `txt` and `mdx` (even when not listed), and the extensions added by the setting, except known binary formats (§10). |
| **All files** | A toggle that also lists the other files (§7). Off by default. |
| **Create row** | The last row, offering to create the path typed (§6). |

## 3. Opening and closing

| Command | Title | Default key | Opens with |
|---|---|---|---|
| `file.quickOpen` (id kept, so `keybindings.json` files and menus keep working) | Go to File… | `Mod+P` | an empty query in the default mode (`finder.defaultMode`, §10) |
| `file.newInFolder` | File: New File in Folder… | `Mod+Alt+K N` | Browse on the current file's folder (`notes/`); the root when the file is at or outside it, or untitled |
| `file.goToCurrentFolder` | Go to Current File's Folder | — | the current file's folder, the root changed if needed (§4.4) |

- `pome dir/` and `pome` with no tabs to restore show the finder (E §3), as Quick Open today.
- With no window open (keep running, E §13.1), `file.quickOpen` and `file.newInFolder` open a window first, as `file.quickOpen` does today; `file.goToCurrentFolder` needs a current file.
- `Esc` or a click on the backdrop closes it; the focus and cursor return to where they were. Opening a file gives the focus to its tab.
- The popup is centered over a dimmed backdrop, about 80 % of the window's width and 60 % of its height. It never overflows the window. Below about 700 px of width the preview column is hidden, then the parent column.
- No opening animation.
- It is a shell overlay (`OVERLAY_ATTR`): no pane has the focus while it is open. Opening it while another overlay has the focus does nothing.

## 4. Modes

| Query | Browse | Search |
|---|---|---|
| empty | **Path**, the root | **Recent** |
| starts with `@` | **Headings** | **Headings** |
| anything else, with or without `/` | **Path** | **Fuzzy** |

- **Typing never changes the mode**: `proj/tauri` in Search is a part of a path, searched everywhere.
- **`Mod+U`** (also `Ctrl+U` on macOS) switches, and keeps what is typed. To Search: the filter alone (`notes/ta` → `ta`), the folder remembered. Back to Browse: that folder, filtered by what was searched; a query with a `/` is kept as it is, from the root. A heading query is dropped.
- Going to a folder (into a search result, reveal, up, `Ctrl+G`, a folder created) switches to Browse.
- In Search, a leading `/` or `./` is ignored.
- The button left of the field names the mode (`browse`, `search`, or `headings`); a click switches it.

**Line suffix.** In every mode but Headings, a trailing `:42` or `:42:7` is cut off before the query is read, and the chosen file opens at that line and column. `:42` alone offers one row: the current file at that line, without a preview. Browsing (into a folder, up, completion, reveal) writes a new query, so the suffix is dropped.

### 4.1 Path mode

The query is split at its **last `/`**: the left part is the **folder**, the right part the **filter**. `notes/proj/ta` = folder `notes/proj`, filter `ta`.

- A leading `/` or `./` means the root, as no folder at all does. `..` works while it stays inside the root; above it, the list shows "That path is outside the workspace".
- Three columns: **parent** (the folder's siblings, the folder highlighted; empty at the root), **current** (the folder's entries, filtered; it holds the selection), **preview** (§8).
- Entries are read from the disk, not from the index, so they are always current.
- Where the disk ignores case or the form of accents, a folder typed another way (`Notes/` for `notes/`) is the folder as spelled on disk.
- No filter: folders first, then files, each in case-insensitive alphabetical order. With a filter: fuzzy on the entry's name, best score first, then that same order.
- A folder shows a trailing `/` and, right-aligned, the number of listed files below it.
- A folder is shown only if it has a listed file somewhere below it, unless All files is on. While the index is being built every folder is shown, without a count; so is, once the walk stopped at its cap (§5.1), a folder where nothing was found.
- **Not-listed paths stay reachable when typed in full.** A folder the rules of §5 hide (`tmp/`, `.github/`) opens when its whole path is typed: inside it the hiding rules no longer apply, every subfolder is shown, and there are no counts. A query naming exactly an existing hidden file shows that file, tagged `hidden`.
- A folder that doesn't exist: "No folder x/" and the create row. A folder that can't be read: "Permission denied: x/".

### 4.2 Fuzzy mode

- Matches the path of every indexed file (files only, never folders), and shows the 50 best, matched characters highlighted.
- Spaces split the query; every part must match. Case-insensitive unless the query has an uppercase letter.
- A letter without an accent matches the accented one, not the reverse. Exception: a file name whose accents are stored as separate characters (common on macOS) is matched without accents.
- A query that is exactly the path, from the root, of an existing file the rules of §5 hide, or of a type not listed (`ideas.txt`, `tmp/plan.md`), shows that file first, tagged `hidden`, as Path mode does (§4.1). Part of its name finds nothing.
- A match in the **file name** ranks above a match in its folders. Of a part of a path (`proj/tauri`), what follows the last `/` counts for the name.
- Ties: most recently opened first, then the shorter path, then alphabetical.
- Row: the file name in bold, then its folder, muted.

### 4.3 Recent mode

- Up to 20 recent files under the root, most recent first, from pome's one recent list (E §11, shared with Open Recent). Missing files are skipped.
- The **current file is left out**, so the first row is the previous file.

### 4.4 Headings, root, current folder, open tabs

- **Headings**: the current file's headings, as "Go to heading" (E §5.6); no preview column. A file whose path starts with `@` is reached with `/@…`, in both modes.
- **Root**: the header shows the root's path at the right. A click on it, or `Mod+O` in the finder, runs "Open Other Folder…" (native dialog); the finder then reopens on the new root.
- **Current file's folder**: `Ctrl+G` (or `Cmd+P` on macOS) in the finder, or `file.goToCurrentFolder` from anywhere, goes to the folder of the active tab's file.
  - File inside the root: Path mode on its folder, the file selected. The root stays, so a search still covers all of it.
  - File outside the root: the window's root becomes the file's git repository, else its folder (the rule of E §4.1), then as above. A repository that is the home folder, or above it, isn't taken: the file's folder is.
  - A file the rules of §5 hide is named in full in the query, so that it shows (§4.1).
  - Untitled tab: the folder it inherited, nothing selected. Without one, nothing happens.
- **Open tabs**: files open in this window carry the tag `open`, in every mode.

## 5. What is listed

**By default, exactly what Quick Open listed**; settings (§10) widen it. One set of rules serves the index, the folder listings and the watcher, so they can't disagree.

| Rule | Default | Changed by |
|---|---|---|
| Types | `md markdown mdown mkd` | `finder.extraExtensions`, e.g. `["txt", "mdx"]` |
| Ignored files (`.gitignore`, global excludes, `.git/info/exclude`; also outside a repository) | hidden | `finder.showGitignored` |
| Files matched by a `.ignore` file (also read by ripgrep, fd…) | hidden | — |
| Files matched by a `.pomeignore` file (read by pome alone; wins over `.ignore` and `.gitignore`, so `!dir/` shows a folder they hide) | hidden | — (the way to hide something from pome only) |
| Dot files | hidden | `finder.showDotFiles` (only in folders that are listed: a dot folder still needs `finder.showTrackedDotFolders`) |
| Dot folders | hidden | `finder.showTrackedDotFolders`: folders holding a git-tracked file (`.github/`, `.claude/`) are shown. `.git` never is |
| `node_modules` | hidden | — |
| `__pycache__`, `venv`, `site-packages`, `target`, `dist`, `build` | as any folder | hidden when `finder.showGitignored` is on, since `.gitignore` no longer keeps them out |
| Symlinks | followed, loops skipped | — |

- With `finder.showTrackedDotFolders`, untracked files inside such a folder are shown too. The folders come from `git ls-files`, run once per repository and read again when its `.git/index` changes. No `git`, no repository, or the setting off: no dot folder, and `git` is never run.

### 5.1 Index

- **Per root**, shared by the windows on it, built on a thread at the first finder opening there and dropped with the last window using the root. Nothing is indexed at startup.
- **The home folder, or one above it, is indexed only once a name is searched everywhere** (Fuzzy): walking it takes ~20 s of CPU and watching it goes on as long as the window. Until then Path and Recent modes read the disk, every folder is shown without a count, nothing is watched, and the footer says `not indexed`.
- It holds every file the rules let through, flagged as listed type or not, and the number of listed files below each folder.
- **Two caps**: 50 000 files of listed types (E §4.3; the walk stops there) and 150 000 others (the walk goes on without adding more of them), so a huge root such as the home folder can't push markdown files out. Reaching one shows `index truncated` in the footer.
- The finder is usable while indexing: Path mode reads the disk, Fuzzy searches what is indexed so far and refreshes; the footer says `Indexing…`.
- A recursive watcher on the root applies changes to the index within about a second. A changed `.gitignore`, `.ignore` or `.pomeignore`, or a very large burst, rebuilds it. Changing a `finder.*` setting rebuilds it too.
- After a change the open finder runs its query again and keeps the selection on the same path.

### 5.2 Writing a `.pomeignore`

`pome --suggest-ignore [folder]` (E §3) prints the **folders holding the most listed files** below the folder (default: the current one), each as the `.pomeignore` line that hides it, and exits. It never writes a file, opens no window and doesn't talk to the running app: the user does what they want with the text.

```
$ pome --suggest-ignore
/dev/                               86 files  71%
/dev/plan/                          45 files  37%
/crates/pome-render/tests/corpus/   20 files  17%
121 listed files in /Users/me/pome; 3 big folders (at least 20 files and 5 %)
```

- **stdout**: one folder per line, biggest first in a depth-first order (a child right after its parent): the pattern, its listed files, its share of the root's. `--paths`: the patterns alone (`pome --suggest-ignore --paths >> .pomeignore`).
- **stderr**: the summary line; when the walk stopped at its cap (§5.1), a warning that the counts are partial. Nothing big: `No big folders` there, stdout empty.
- **A pattern MUST hide exactly that folder**: anchored (`/…/`), special characters (`*`, `?`, `[`, `]`, `{`, `}`, `!`, `#`, `\`, spaces) escaped with `\`. A folder whose path holds a line break is never suggested (no pattern names it).
- **Same rules as the finder** (§5): one walk with the user's `finder.*` settings and every ignore file, `.pomeignore` included, so a folder already hidden is never suggested. Same caps as the index (§5.1).
- Exit code `0`; `1` when the folder doesn't exist or isn't a folder; `2` on a bad option.

**Which folders.** From the number of listed files below each folder, at any depth. `total` = listed files in the folder.

1. A folder is **big** when it holds at least `max(N, P % of total)` listed files (`--min-files N`, default 20; `--min-percent P`, default 5).
2. **Narrowed**: while one subfolder of a big folder holds at least 75 % of its files (`--narrow`) and is big itself, that subfolder is suggested in its place (`crates/` → `crates/pome-render/tests/corpus/`).
3. **Nested**: inside each suggestion, its big subfolders are suggested in turn, so the user picks the parent or a child.
4. **At most 10** (`--limit`): the biggest (a parent before its child on a tie), then listed depth-first, siblings biggest first by their count once narrowed.

## 6. Creating files and folders

In Fuzzy and Path modes, when the query names nothing that exists, the last row is `+ Create notes/idea.md` with the exact path that will be created. It is selected when nothing else matches; in Fuzzy mode, not before the index is complete, so that `Enter` can't create a file about to be found. A name that exists without `.md` (`notes` beside `notes/`, `logo.png`) gets no row, but `Mod+Enter` still creates `notes.md`.

- `Mod+Enter` creates the path typed, **whatever row is selected**; `Enter` creates when the create row is selected.

**From query to path**

1. Trim spaces; cut the line suffix (§4); a leading `/` or `./` means the root. In Fuzzy mode the path is relative to the root (`tauri ed` → `tauri ed.md`).
2. A trailing `/` creates a **folder** and its missing parents, then browses it. Nothing opens.
3. Otherwise `.md` is added unless the name ends with a text type: `todo` → `todo.md`, `todo.txt` unchanged, `img.png` → `img.png.md`.
4. Missing parent folders are created.

**Refused**, with the reason under the field and the finder still open: a path outside the root (`..`, or a folder that is a symlink leading outside), an empty segment or query, a character the OS rejects, an existing target, a failed disk operation. Checked in Rust, and the file is created with "create new" semantics: **an existing file is never overwritten**. Folders made for a creation that then fails are removed.

**After**: the file exists on disk, empty, and opens as in §7. It is in the index at once. (This differs from `pome new.md`, which creates the file at its first save.)

## 7. Opening

| Row | `Enter` | `Mod+Shift+Enter` |
|---|---|---|
| file of a text type | opens in a tab, rules of E §4.2 | opens in a new window |
| other file (All files on) | opens in the OS default app | same |
| folder | browses it | — |
| create row | creates (§6) | — |
| heading | jumps to it | — |

- Opening goes through the existing open flow (`openTargets`, `open_in_new_window`): tabs, unsaved changes, encodings, large files and the recent list behave as everywhere else.
- **All files**: `Ctrl+.` toggles it, for the window, not remembered. It lists files of every type and folders without markdown. The other rules of §5 still apply.
- Other files carry a `↗` mark. **A file the OS would run is revealed in the file manager instead of opened**: any execute permission on macOS / Linux, or an executable type on any OS: programs, installers and launchers (`.command`, `.pkg`, `.exe`, `.bat`, `.ps1`, `.desktop`…), links to other places (`.url`, `.inetloc`, `.lnk`) and scripts an interpreter may open (`.sh`, `.py`, `.jar`; `.js` on Windows). A symlink is judged by its own name and by its target. A message says the file was only revealed. Links in documents keep their stricter rule (E §7: never opened).
- A file gone since it was listed: an error under the field, and the list refreshes.

## 8. Preview column

| Selected | Shown |
|---|---|
| file of a text type | the start of its **source**, monospace, wrapped: at most 80 lines and 64 KB, `…` when cut |
| other file | size, modification date |
| folder | its entries as its column would list them (markdown only unless All files, §7; at most 200), and its number of listed files |
| create row | "New file" / "New folder", the path, what will happen |

- Requested 50 ms after the selection settles; kept while the finder is open, dropped when the files change.
- The file on disk is shown, not unsaved changes of an open tab.
- Binary content, text that isn't UTF-8, no permission: a short message in the column, never a dialog.
- The text is inserted as text, never as HTML.

## 9. Keys in the finder

The field **always keeps the focus**; nothing needs the mouse.

| Key | Action |
|---|---|
| `↓` / `Ctrl+J` / `Ctrl+N`, `↑` / `Ctrl+K` / `Ctrl+P` | next / previous row, wrapping |
| `Mod+↓` / `Mod+↑` | 3 rows down / up, no wrapping |
| `PageDown` / `PageUp` | one page |
| `Enter`, `Mod+Enter`, `Mod+Shift+Enter` | open or browse (§7), create (§6), new window (§7) |
| `Tab` | complete (§9.1) |
| `Ctrl+L`, or `→` at the end of the field | browse the selected folder; on a file in Fuzzy / Recent: **reveal** it (Path mode on its folder, the file selected) |
| `Ctrl+H`, or `←` at the end of the field (Path mode) | up one folder, the folder just left selected |
| `Ctrl+W` | delete the last path segment or word |
| `Mod+U`, `Ctrl+U` | Browse ↔ Search (§4) |
| `Ctrl+.` | All files on / off |
| `Mod+O` | Open Other Folder… |
| `Ctrl+G`, `Cmd+P` (macOS) | go to the current file's folder (§4.4): `Cmd+P` twice from a file starts there, to create a file beside it |
| `Esc` | close |

- **These keys win over pome's own while the finder is open.** Today the dispatcher runs before an overlay's handler, so `Ctrl+W` (Switch Window), `Mod+P`, `Mod+O`, and on Windows / Linux `Ctrl+N`, `Ctrl+H` and `Ctrl+W` (Close Tab) would fire first. The finder MUST get its keys before the dispatcher, including `keybindings.json` entries and menu accelerators. Other app shortcuts keep working as over a quick pick.
- Every key above calls `preventDefault()` (WebKit binds `Ctrl+H`, `Ctrl+K`, `Ctrl+N`, `Ctrl+P` to text editing on macOS). Nothing acts during IME composition.
- **No key is lost or acts on old rows**: keys typed while the finder's code loads, or while a key that needs the rows (`Enter`, moving, completing) waits for the answer to the current query, are kept and played in order.
- `Ctrl+.` is matched on the character produced, with or without `Shift` (E §12: `.` needs `Shift` on AZERTY).
- **Mouse**: click selects, double-click = `Enter`; a click in the parent column goes there. A click never takes the focus from the field.

### 9.1 Completion

- **Path mode**: extends the filter to the longest prefix shared by the visible entries (case-insensitive). A single folder left is entered. When nothing can be extended, the selected entry is completed.
- **Fuzzy / Recent**: reveals the selected file.

### 9.2 Suggestion from past queries

As in zsh-autosuggestions: the most recent past query starting with what is typed is shown in grey after the caret.

- `→`, `End` or `Ctrl+E` at the end of the field accepts it; `Alt+→` accepts up to the next `/`. While a suggestion is shown, `→` accepts it rather than browsing.
- Recorded when a file is opened or created: its full path (`/notes/a.md`, the `/` telling it from a search) from Path mode, the query itself, without its line suffix, from Fuzzy mode; nothing from the other modes. Each mode suggests its own.
- Nothing is suggested for an empty query or `/`, when the caret isn't at the end, or on a folder reached by browsing (`→` goes on browsing) until something is typed.
- Stored per root in the app state (E §11): 200 queries, for the 50 roots used last. "Clear Recently Opened" clears them too. Never logged.

## 10. Settings

| Setting | Default | Meaning |
|---|---|---|
| `finder.defaultMode` | `"browse"` | the mode it opens in: `browse` or `search` (§4) |
| `finder.showGitignored` | `false` | list files ignored by git |
| `finder.showTrackedDotFolders` | `false` | list dot folders that git tracks a file in |
| `finder.showDotFiles` | `false` | list dot files (`.notes.md`) |
| `finder.extraExtensions` | `[]` | more extensions to list, without the dot, e.g. `["txt", "mdx"]` |

Applied live, in the schema, errors reported as for any setting (E §11). `finder.showGitignored`, `finder.showTrackedDotFolders` and `finder.extraExtensions` together give what the prototype lists:

```jsonc
"finder.showGitignored": true,
"finder.showTrackedDotFolders": true,
"finder.extraExtensions": ["txt", "mdx"]
```

An extension added here is a text type (§2) unless it is in a short built-in list of binary formats (images, PDF, archives, media, office files): `png` lists images, which still open in the default app.

## 11. Look and accessibility

- pome's theme tokens (`shell.css`), all color themes; no new color unless a token is missing. Minimalist: no gradients, no decoration.
- Rows 28 px high; the selected row has a solid background and is always scrolled into view; matched characters in the accent color, bold, underlined.
- 16 px line icons in `currentColor`: folder, markdown, text, code, image, other. By extension, and constant markup only (a file name never goes into it).
- A long folder path is cut with `…` before its last folder, which stays whole; a file name is never cut that way.
- Footer, one muted line: the mode's main keys at the left; at the right `1,204 md · 3,310 files`, or `Indexing…`, or `not indexed` (§5.1), then `md only` / `all files`, then `index truncated`.
- Errors: one line under the field, cleared by the next keystroke.
- Empty lists say why: `No recent files`, `No markdown files`, `No matching files`, `Nothing matches`, `Empty folder`.
- Field `role="combobox"` with `aria-activedescendant`; lists `listbox` / `option` with `aria-selected`; the popup is a labelled modal dialog; errors `role="alert"`.

## 12. Performance, reliability, architecture

| Metric | Target |
|---|---|
| `Mod+P` to a focused field | < 50 ms (after the first use, which loads the code) |
| First rows on a root never indexed | < 200 ms (as Quick Open) |
| Keystroke to results | < 16 ms for 50 000 listed files; < 50 ms with All files on at the cap |
| Selection to preview | < 100 ms after the 50 ms debounce |
| Main bundle | ≤ +1 KB: the finder is a lazy chunk |
| Memory of a full index (200 000 files) | measured, noted in `MEASUREMENTS.md` |

- **No keystroke waits**: each request carries a sequence number, and an answer older than the last request is dropped.
- Commands that touch the disk run off the main thread. No startup cost: no walk, watcher or chunk before the first use.
- **Matching moves to Rust** (`nucleo-matcher`), beside the index: one round trip returns everything the popup shows for a query. `path-fuzzy.ts` and the streamed list are gone. New dependency: `nucleo-matcher` only. Its license (MPL-2.0) is to be confirmed as fine for pome when it is added.
- **Paths from the frontend are checked in Rust**: relative, no `..` above the root. The root is the window's own (`Windows::root(label)`), never sent by the frontend. Reading follows symlinks as Quick Open does; creating resolves them and refuses to leave the root (§6).
- Change events go only to the windows on that root.
- The root deleted or unmounted: a message in the list, nothing crashes.

Shape (a guide, not a contract):

| Where | What |
|---|---|
| `src-tauri/src/finder/` | `filter` (rules of §5), `index`, `watch`, `tracked`, `list`, `search`, `create`, `preview`, `paths`; per-root registry from `quick_open.rs` |
| commands | `finder_query(query, search, showAll, current, open)` → the mode's rows (`open` tags included), parent column, create plan · `finder_preview(path)` · `finder_create(query)` · `finder_place(file, dir, showAll, changeRoot)` → where a file is (`Ctrl+G`, `file.newInFolder`) · `finder_history()`, `finder_record(query)` · `finder_status()` · `finder_path(path, open)` → the absolute path to open, the open tab's own spelling if there is one · `finder_open_external(path)` |
| `app/src/finder/` | `popup.ts` (DOM, keys), `logic.ts` (pure, tested), `icons.ts`, `finder.css` |
| removed | `quick-open.ts`, `path-fuzzy.ts`, `quick_open.rs`. Open Recent (`Mod+R`; folders only since P6) keeps the quick pick: `recentPick` moves out first |

## 13. Spec and doc edits when adopted

Done (F2, F3).

| File | Edit |
|---|---|
| E §1 | non-goals: "no file tree sidebar" stays; point to the finder |
| E §3, §4.1 | "Quick Open" → the finder |
| E §4.2 | `Mod+P` row; new row `Mod+Alt+K N`; `file.goToCurrentFolder` (no default key) |
| E §4.3 | Quick Open's bullets → a short summary linking here; "Find in files" stays |
| E §5.6 | `@` in the finder |
| E §11 | `finder.*` settings; state: past queries per root |
| E §13, §13.1 | targets of §12; file walks (no more streaming to the frontend) |
| `dev/PLAN.md` | the phase (§14); remove the backlog line "File browser in the spirit of yazi" |
| `dev/PROGRESS.md` | step rows, next step, this file under "Sources of truth" |
| `AGENTS.md` | this file in the spec lists |
| `dev/notes/DECISIONS.md` | one line per decision of §16 |
| `docs/guide.md`, `docs/shortcuts.md` | the finder, its settings; shortcuts generated. Say that `Mod+Enter` now creates, and `Mod+Shift+Enter` opens a window |

## 14. Steps

**Phase 9 — Finder → `0.4.0`**. Briefs from `dev/plan/_TEMPLATE.md`, one step per session. The app works after each step.

| # | Step | Sections | Size |
|---|---|---|---|
| F1 | **Backend**: rules, index, watcher, per-root registry, listing, search, recent, preview; the three settings. No UI; Quick Open untouched | §4–5, §8, §10, §12 | L |
| F2 | **Popup**: the four modes, columns, preview, keys before the dispatcher, opening, line suffix, new window, root change, All files. Takes over `file.quickOpen`; Quick Open removed | §3–4, §7–9, §11 | L |
| F3 | **Create and finish**: creation, `file.newInFolder`, the current file's folder (`Ctrl+G`), past-query suggestions, E2E, measurements, docs | §4.4, §6, §9.2, §12–13 | M |
| F4 | **`.pomeignore` suggestions** (owner, gate 9): `pome --suggest-ignore`, big-folder detection | §5.2, E §3 | S |
| — | **Review gate**: daily use by the owner | | |

### Tests

- **Rust** (temp folders): each row of §5 in both states of its setting; the two caps; folder counts after create / delete / rename; watcher bursts and ignore-file changes; ranking; query splitting; creation, including `..`, a symlink leading outside, an existing file left intact; preview limits, binary and non-UTF-8 files; two windows on two roots.
- **vitest**: mode of a query, line suffix, completion, segment deletion, suggestions, highlighting on non-ASCII names, stale answers dropped, keys taken before the dispatcher on both platforms, US / AZERTY / QWERTZ.
- **E2E**: `e2e/macos/quick-open.mjs` rewritten for the finder (it opens on the root now), plus browse, preview, create. The `quickopen` mode of `bench/measure-macos.mjs` follows the new log lines.

### Acceptance criteria

With default settings, in a root holding `notes/projects/tauri-editor.md`, a gitignored `tmp/plan.md`, a git-tracked `.github/pull_request_template.md`, `notes/ideas.txt` and `images/logo.png`:

1. `Mod+P` shows the root's folders and files in three columns; `no` then `Tab` enters `notes/`; `Ctrl+H` goes back with `notes` selected.
2. `Mod+P`, `Mod+U`, `tauedit`, `Enter` opens `notes/projects/tauri-editor.md`; so does `proj/tauri`. With `tauedit:12` it opens at line 12.
3. `Mod+P`, `Mod+U`, `Enter` goes back to the previous file.
4. `Mod+P`, `notes/new-idea`, `Mod+Enter` creates `notes/new-idea.md`, opens it and closes the finder. `drafts/2027/` creates both folders and browses the second.
5. `../outside` with `Mod+Enter` shows an error and creates nothing.
6. `tmp/`, `.github/`, `ideas.txt` and `images/` aren't listed. Typing `tmp/` in full lists `plan.md`. With the settings of §10, `tmp/plan.md`, the `.github` file and `ideas.txt` are listed, without a restart.
7. `Ctrl+.` shows `images/logo.png`; `Enter` opens it in the default app. A file with execute permission is revealed instead.
8. `Mod+Shift+Enter` opens the selected file in a new window; `@` lists the current file's headings; `Mod+O` changes the root.
9. In the finder, `Ctrl+W` deletes a segment and never switches window or closes a tab.
10. A file created from the terminal appears in the open finder within about a second.
11. Two windows on different roots each list their own files.
12. An existing `keybindings.json` entry for `file.quickOpen` opens the finder.
13. The targets of §12 are met, and startup is unchanged.
14. `Ctrl+G` shows the current file selected in its folder, the root unchanged. With a file outside the root, the root becomes its repository, or its folder without one.

## 15. Prototype

A standalone Tauri app (commit `cd0978d`, 2026-12-16), used by the owner, who is happy with its features. It has the same stack as pome (vanilla TypeScript, Tauri 2, `ignore`, `notify`), so most of its code can be ported. At adoption its `src/finder/`, `src-tauri/src/finder/` and fixture script are copied to `dev/reference/finder/` (read only, as `dev/reference/mdv/`). **This spec wins** where they differ:

| Subject | Prototype | pome |
|---|---|---|
| Root | one per process | one per window, index shared per root |
| Files listed | gitignored, tracked dot folders, `.txt`, `.mdx` | Quick Open's rules; the rest by settings (§5) |
| Hidden paths typed in full | file: nothing shown; folder: its subfolders may be missing | shown (§4.1) |
| Symlinks | skipped | followed, as today |
| Cap | 200 000 files of any type | two caps (§5.1) |
| Recent files | own JSON file per root | pome's list |
| Past queries | `localStorage` | app state |
| Other files | always the default app, through `tauri-plugin-opener` | executables revealed; no plugin |
| New file here | `Mod+Shift+N` | `Mod+Alt+K N` (`Mod+Shift+N` is New Window) |
| `:line`, `@`, new window, change root, `open` tag | — | added |
| `--pick`, stand-in editor | yes | dropped |

## 16. Decisions

**By the owner (2026-12-16)**

1. The finder replaces Quick Open rather than living beside it.
2. It opens browsing the root, not on recent files; a setting since decision 13.
3. `Mod+Enter` creates, as in the prototype; a new window moves to `Mod+Shift+Enter`.
4. pome's current rules for what is listed stay the default, with settings to widen them.
5. The finder is Phase 9, before Windows / Linux (now Phase 10), so that the per-platform pass covers it once.
6. `Mod+Alt+K N` for a new file in the current folder.
7. Executables are revealed, not opened (§7).
8. Symlinks are followed, as Quick Open does (§5).
9. A path hidden by the rules still opens when typed in full (§4.1): without it, typing the name of a gitignored file would offer neither the file nor its creation.
10. The preview shows the source. A rendered preview (through `pome-render`) is left for later.
11. Typing a name right after `Mod+P` filters the root folder only; a search through all folders takes `Mod+U`, before or after typing. Alternative not taken: opening with the `/` selected, so that typing a name replaces it and searches everywhere.
12. `Ctrl+G` goes to the current file's folder and changes the root only when the file is outside it (§4.4). Alternative not taken: always making that folder the root, which would narrow the search to it.
13. (2026-12-17) The mode is chosen (`Mod+U`, `finder.defaultMode`), no longer read from the text: a `/` typed in a search turned it into browsing, so a part of a path couldn't be searched.
14. (2026-12-19) Help writing a `.pomeignore`: a command-line report (§5.2), biggest folders at any depth, narrowed to the folder that holds the files; the user does what they want with the text. Alternatives not taken: suggestions in the editor buffer with two commands and a toast (built, then dropped by the owner: they want plain text, no UI), a fixed depth (misses deep folders, lists parent and child for one cause), new default hides.

## 17. Risks

| Risk | Check | If it fails |
|---|---|---|
| Muscle memory from Quick Open (decision 11, `Mod+Enter`) | the owner's daily use after F2 | the alternative of decision 11 |
| The finder's keys and the dispatcher / native menus (§9) | first thing in F2, on macOS with a real `keybindings.json` | a `finderFocus` context excluding those bindings |
| Indexing every file, not only markdown, on a home folder | F1: time and memory on the home folder and on `bench/tree.noindex` | index other files only once All files is turned on |
| The watcher on a busy root (builds, checkouts) | F1: CPU during a `cargo build` in the root | longer debounce, rebuild at the next opening (today's behavior) |
