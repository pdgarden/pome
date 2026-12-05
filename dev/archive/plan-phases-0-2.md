# Archive — PLAN.md step tables, Phases 0–2

Verbatim copy, moved out of `PLAN.md` once the phases were done.

### Phase 0 — Foundations and risk spike

| # | Step | Spec | Size | → |
|---|---|---|---|---|
| 01 | **Scaffold**: workspace, Tauri 2 + Vite/TS, test runners, `dev/reference/mdv`, `CLAUDE.md`, `docs/DECISIONS.md` | §2 | S | — |
| 02 | **`pome-render` v0**: comrak with §8.1 options, front matter cut (line offset kept), `data-src-line/-end` on top-level blocks, ammonia, `render() → {html, headings, footnotes, frontMatter}`; snapshot corpus started, criterion bench (2 000 lines), fuzz target | §8.1, §14 | M | 01 |
| 03 | **Editor shell**: CodeMirror 6 + markdown, open `argv` file (`path[:line[:col]]`), simple atomic save, dirty title, window shown on first paint, webview default shortcuts / context menu disabled | §3, §4.2, §12, §13.1 | M | 01 |
| 04 | **Preview iframe + live render**: same-origin iframe via custom protocol, render thread with debounce 150 / 500 ms and supersede, raw-bytes IPC, full `innerHTML` replace (diff comes in 09), `github-markdown.css` + `mdv.css`, fixed 50/50 split, key forwarding iframe → app, CSP, `pome-file://` with path restrictions | §7, §8, §8.1 | L | 02, 03 |
| 05 | **Measure & go / no-go**: `debug.perf` log; §13 targets on macOS; Linux ARM VM functional check (typing, IME, MathML, `:has()`, Custom Highlight API, scrolling); results in `docs/MEASUREMENTS.md` | §2, §13, §16 risks | S | 04 |

**Step 09 (keyed DOM diff) is done right after Phase 0**, before 06 (decision of step 05: the full `innerHTML` apply blocks typing, key-to-screen p95 41 ms). Its row stays in Phase 2 below.

### Phase 1 — M1: daily driver (macOS)

| # | Step | Spec | Size | → |
|---|---|---|---|---|
| 06 | **Commands, keys, views, theme**: command registry, keybinding dispatcher (`key` vs `code`, digits physical, AltGr rule, `Mod+Alt+K` chords + status hint), Editor / Split / Preview (`Mod+1/2/3`, divider, 320 px min, collapse), focus + `F6`, app-wide theme auto / light / dark, minimal status bar, pane tree | §6, §10, §12, §14 | L | 04 |
| 07 | **Files done right**: full atomic save (perms, xattrs, symlinks, hard links, read-only folder fallback), encodings + "Reopen with encoding", line endings, on-save options, file watching (clean → silent reload with remap; dirty → banner; deleted → banner), own saves ignored, dirty-close dialog, **crash backup ≤ 2 s + restore**, large file (> 5 MB) preview pause + banner (moved from 15) | §4.2, §4.4, §13.2 | L | 03 |
| 08 | **Settings, state, CLI install**: `settings.json` (JSONC + schema, live apply, `Mod+,`), state store (per-file LRU 500: view, cursor, scroll, folds), CLI detaches, `--view`, `--readonly`, "Install `pome` command in PATH", rotating logs, panic → toast | §3, §11, §13.6 | M | 06, 07 |

**✅ M1** — use pome daily on macOS from here.

### Phase 2 — Preview parity (`RENDERING_SPEC.md`)

| # | Step | Spec | Size | → |
|---|---|---|---|---|
| 09 | **Keyed DOM diff** *(done after Phase 0, before 06)*: keys = hash without `data-src-*`, LCS match, attributes updated in place, scroll anchored on the top block, last-good render + error badge; property test "diff == fresh render" | §8, §13.4 | M | 04 |
| 10 | **pome formatter**: alerts, footnotes section, task lists, code fence classes, math spans (`$…$`, `$$…$$`, `` $`…`$ ``, ```` ```math ````), GitHub heading IDs, emoji, front matter table; `mdv.css` adapted where it relied on pandoc markup; one snapshot document per R-spec feature | R §1, §7 front matter, §8.1 step 4 | M | 02 |
| 11 | **mdv.js port, page chrome**: mdv.js split into modules that run per new element (diff-friendly); layout regions + breakpoints in the iframe; typography, hyphenation / justify settings; heading anchors; toolbar, progress bar, toast, help; TOC (active section, sidebar autoscroll, `t`, hidden in Split); `j` / `k`; prefs in app state | R §2–6, §16, §17; E §6 compact, §7 prefs | L | 09, 10, 06 |
| 12 | **Code blocks & tables**: highlight.js bundled, languages lazy, auto-detect; label, Wrap / Expand / Copy, modes + `w` `l` `e`, line numbers, rulers; table scroll box, sticky header, content-based widths, expand; per-block modes kept across re-renders | R §7, §8 | M | 11 |
| 13 | **Math, Mermaid, footnotes, zoom**: Temml (lazy), display math scroll; Mermaid lazy, `strict`, theme re-render, offline fallback, cache source + theme; footnote popover; zoom viewer; front matter collapse / expand | R §10–12, §14; E §7 | M | 11 |
| 14 | **Minimap, find, shortcuts scope, print**: minimap canvas (+ match marks, slider, drag, tooltip, debounce); find panel (Custom Highlight API + fallback); single-key shortcuts only with preview focus + `preview.singleKeyShortcuts`; `Mod+F` routing; `Esc` priority; print styles | R §13, §15, §16, §18; E §7 | L | 11 |
| 15 | **Links, resources, preview perf**: link handling (anchor / `.md` / browser, never navigate), `preview.remoteImages` + banner, lazy-by-visibility highlight / Mermaid, `content-visibility` > 1 000 blocks, caches shared per window, rAF position table | E §7, §13.1 | M | 12, 13, 14 |

