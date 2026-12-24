# Measurements

Current numbers vs `EDITOR_SPEC.md` §13 targets. **Update the table in place**; append each raw measurement row (date, step, what, value, target, machine) to `dev/archive/measurements-history.md`, which is not read at session start.

Machine: Apple M3 (2023, faster than the "2020-class laptop" of §13), macOS 26 (Darwin 25.6), release `.app` (LTO), unless noted.

## macOS vs §13 (as of the Phase 4 gate)

| §13 metric | Target | Latest | Trend | OK? |
|---|---|---|---|---|
| Cold start, `pome file.md` → editable (`mixed-2000.md`) | < 500 ms | **455 ms** median (gate 4, idle, 3 × 8–10 runs: 452 / 550 / 457); bimodal ~445 / ~550 (the editor's first paint sometimes landed with the preview's; fixed in 24: preview started after the editor's first paint) | 636 (05) → 606 (09) → 488 (08) → 442–536 (13, noisy) → 425 (15) → 455; A/B under load (22, 23, 24): ~730–920 for both builds, no regression; gate 5 (load 1.3–1.6): **~730** median (726 / 734 / 728), window shown ~640; 26 A/B (load 2.6): 746 / 749 / 722 vs 733 / 726 / 740 before, no regression; F2 A/B (load 1.5): **689 / 678 / 705** vs 721 / 699 / 689 before, no regression | ✗ at gate 5, accepted by the owner (small regression OK) |
| `pome file.md` with the app running | < 150 ms | **37 ms** median to the editable tab (max 44), command exits in 17 ms, preview painted 122 ms (`mixed-2000`, 10 runs, `forward` mode, 23) | 68 ms detached CLI, new process (08) → 37 ms forwarded | ✓ |
| `pome file.md`, keep running, no window (new window) | < 150 ms | editor first paint **304 ms** median, command exits 18 ms, preview 511 ms (`warm` mode, 6 runs, 24) | 498 → 304 (preview after the editor's first paint, 24) | ✗ (a new window is a new webview; pre-warm is MAY, backlog) |
| Finder popup (Finder §12; replaced Quick Open) | open < 50 ms · first rows on a new root < 200 ms · keystroke < 16 ms · preview < 100 ms | **F3**, `tree.noindex` (60 000 files), p50 / p95 / max: `Mod+P` → field **1 / 2 / 2 ms**, → first rows **8 / 9 / 9** · cold (`pome dir/`, code not loaded): field 55 / 86 / 86, first rows **83 / 110 / 110** · key → rows **8 / 11 / 11**, all files 8 / 9 / 10 · preview (after its debounce) **27 / 32 / 33** | Quick Open (24): first files 75 ms, filter 5–13 ms per key | ✓ |
| Finder backend (Finder §12), Rust side | first rows < 200 ms · query < 16 ms at 50 000, < 50 ms all files at the caps | **F1**: first `/` rows 5–17 ms, first fuzzy rows 7–26 ms (`tree.noindex`) · query (threads share small blocks since the owner check) at 50 000 listed and at both caps (200 000) ≤ **5 ms**, all files ≤ **26 ms** · index `tree.noindex` 0.2–0.6 s, `~/work` (56 000 files) 0.8 s, home without macOS's protected folders (64 000) 2.3 s · memory +40 MiB at both caps · change → index 0.21–0.23 s · CPU during a `cargo build` in the root **0.7 %** · **whole home folder**: both caps reached, `/` rows 3–8 ms, index 17–26 s (16–19 s CPU), +102–132 MiB, query p50 8–12 ms (two noisy runs 18–22), watcher **3–69 %** CPU over 30 s; `~/Library` holds 49 793 of the 50 000 listed files, `~/work` is never reached | home query 27 → 8–12 ms (one thread had half the listed files) | ✓ except home: watcher CPU, coverage (accepted by the owner) |
| Key press → screen | < 16 ms | p95 17 ms, p50 10 (`mixed-2000`, all display features on, step 21); outline panel open, A/B vs P6 (P7, 300 keys): Editor p50 11–12 / p95 17–19 vs 12–13 / 19–20, Rich 11 / 17 vs 10 / 16 | 36–41 (05) → 17 (09) → 19–22 (11–14) → 18 (15) → 19 (16) → 17 | ≈ (tail = next 60 Hz frame) |
| Key press → screen, Rich (Rich §10) | < 16 ms | **36** (500 keys at line 1000, temp HOME, load 1.8–3.2, Editor back to back): `mixed-2000` Rich p50 **10** · p95 **17** · max 24 vs Editor 11 · 16 · 30; `rich-2000` Rich **12** · **17** · 25 vs Editor 11 · 17 · 32 | spike (32) 12 / 20–22 → 33 (load 2.3–3) Rich 20–21 / 27–30 ≈ Editor → 36 Rich 10–12 / 17 | ≈ (p50 ✓; p95 17 = the Editor's next-frame tail, E §13, not Rich's) |
| Preview update after debounce, 2 000 lines | < 50 ms | render + ipc + apply p95 19–25 ms, apply p95 2–5 ms (step 15, Mermaid excluded) | 52–54 (05) → 22 (09) → 23–25 | ✓ |
| Mermaid draw while typing in a diagram | — | 34–42 ms per draw after each debounced render (13) | — | — |
| Scrolling, 5 000 top-level blocks | no long frames | p95 17 ms, 0 long frames (15) | — | ✓ |
| Scroll sync (Split, 2 000 lines) | no long frames | follower set p95 3 ms; preview p95 18 ms, 0 long; panes within 0.1 line (16) | — | ✓ |
| Open a 10 MB / 200 000-line file | editable < 1 s | editor first paint 440–483 ms, preview paused (08) | frozen 8–15 s (05) → 0.9–1.3 s dev (07) → 0.44–0.48 s | ✓ |
| Memory, one window (macOS) | Editor < 250 · Split < 320 · rich < 450 MiB; no growth | **289 MiB** Split / 228 Editor (`mixed-2000`, 16). WebKit floor (tiny doc, Editor) 181: GPU 71 + WebContent 77 + pome 28. Split adds the iframe (~26) + its DOM (~20) + highlighted code (~33); `rich-2000` Split 400 (math + Mermaid). **Long session (30)**: 10 min of typing, scrolling, ~1 000 view and ~500 tab switches (`mixed-2000` + `rich-2000`, Split): after WebKit reclaim (`org.WebKit.lowMemory`) 343 → 345 MiB, **retained growth 1 MiB**; the plain footprint climbs 345 → ~570 (garbage and freed pages kept until memory pressure, all returned). **P1** (Rich on by default since the gate, same script): reclaimed 372 → 403 MiB, **retained growth 30 MiB**, plain max 856 (one run, no A/B). **Gate 8.5 A/B** (interleaved, idle machine, 2 runs each): `v0.2.0` retained growth 10 / 5 MiB (reclaimed 357 → 368, 343 → 347; max 663 / 613) vs this branch **2 / 7 MiB** (343 → 346, 342 → 349; max 624 / 614): no leak, P1's 30 was noise | 210 (05, 09) → 226–232 (08) → 288 (15) → 289 | ✓ (target revised in 16; no leak, 30) |
| Memory, Rich (Rich §10) | Rich ≤ Split | **36** (grid in), `npm run e2e:memory -- --minutes 3 --view rich` vs `split`: Rich reclaimed **317 → 325 MiB**, max 380 vs Split 353 → 349, max 465 · 34: Rich reclaimed 334 → 328, max 411 vs Split 348 → 366, max 551 · spike (32), `rich-2000` scrolled, plain / reclaimed: Editor + prototype 423 / 236 vs Split 473 / 293. Split after a full scroll is above E §13's rich < 450 (400 was at startup) | 34 → 36 | ✓ |
| Installed size | < 20 MB | 10.36 MiB (22) | 4.93 (01) → 7.45 (05) → 8.47 (12) → 9.88 (13) → 9.92 (15) | ✓ |
| Render, `render_2000_lines` (criterion) | — | 5.77 ms (10) | — | ✓ |
| CI run time (GitHub Actions, 29) | `checks` < ~5 min · `macos` < ~15 min (warm cache) | cold cache: `checks` 3m45s, `macos` 13m19s (clippy 3.6, test 3.9, `tauri build` 4.6 min) · warm: **`checks` 1m24s, `macos` 7m23s** | — | ✓ |
| CI `visual` job (30) | < ~5 min | cold cache 3m39s, warm **46 s** (46 screenshots, Playwright WebKit on `macos-latest`) | — | ✓ |
| Rich widgets (Rich §10) | debounce + < 50 ms | `rich-2000` first render: rust 9.3 ms · round trip 30 ms · apply 11 ms (34); widgets kept across renders (same key, no redraw) | — | ✓ |
| Switch Editor ↔ Rich (Rich §10) | < 100 ms | **47–56 ms** each way (`mixed-2000`, cursor at 1000, 5 round trips, `view · editor → rich` incl. one frame), top line kept within 2 lines, cursor kept (33) | — | ✓ |
| Fuzz, 60 s | no panic | 82 939 runs, clean (10) | — | ✓ |
| Bundles | small first screen | main 752 KB (27) · preview entry 54 KB · engines, palette, quick pick, shortcut reference, find panel, go to, follow link, completion sources, fence grammars, tab bar, `Ctrl+Tab` list, context menu, finder, user keybindings (2.1 KB) lazy (24) | 634 (15) → 646 (17) → 658 (18) → 664 (19) → 688 (20) → 716 (21) → 734 (22) → 740 (23) → 744 → 747 (25) → 748 (26: Solarized CSS in the preview bundle) → 752 (27: insert picker trigger; list + snippets lazy, 5.8 KB) → 754.7 → 757.5 (33: Rich plumbing +2.7 KB; Rich chunk 11.6 KB JS + 4.8 KB CSS, lazy) → 760.2 (34: math parser in the editor language +1.7, render plumbing; Rich chunk 28.6 KB JS + 10.7 KB CSS) → 761.7 (35: table ops at a cell, align / source commands; Rich chunk 44.0 KB JS + 13.5 KB CSS) → 761.8 (36: slash trigger + `revealAll`, palette table ops lazy `md-table-ops` 1.5 KB; Rich chunk 47.7 KB JS + 14.5 KB CSS, insert picker 6.6 KB) → 766.8 (P1) → **768.2** (P2: theme list, menu, quick pick, commands ~1 KB + emoji trigger ~0.4 KB; emoji popup lazy 0.75 KB + shared context check 1.3 KB, table from Rust) → 768.0 (F2: finder lazy, Quick Open gone) → **768.8** (F3: two commands; +1.1 over `v0.3.0` vs ≤ +1; finder chunk 23.0 KB) → **777.6** (39: `hoverTooltip` / `showPanel` of `@codemirror/view`, pulled by `@codemirror/lint`; settings chunk 2.8 → 27.9 KB, lazy) → **785.3** (P7: +1.5 over P6's 783.8; outline chunk 3.0 KB JS + 1.7 KB CSS, lazy) → 785.6 (P7 fix-up: resizable; outline chunk 4.3 KB JS + 1.8 KB CSS) | ✗ Rich phase **+7.1 KB** vs ≤ +5 (math parser +1.7 in the editor language, Rich plumbing in the shell): owner's call at the Rich gate |
| Tabs (§4.1, §13.1) | switch < 16 ms · released preview back < 100 ms · + < 10 MB per background tab | switch 6–10 ms Editor, 8–15 ms Split; re-created preview first paint 83–93 ms (`mixed-2000`); 6 vs 1 tab (Editor) +2–6 MiB; Split, 6 tabs visited (3 previews kept) 317 MiB (22) | — | ✓ |
| Webview features (§2) | MathML, `:has()`, Custom Highlight API | all present (WKWebView, macOS 26) | — | ✓ |

## Method

`POME_DEBUG_PERF=1` log + `bench/measure-macos.mjs` (see its header). Times run from the script's `spawn()` of `pome.app/Contents/MacOS/pome <file>` to the logged phase. Webview timestamps are whole milliseconds (WebKit coarsens `performance.now()`). The first launch after a build is slow (≈ 1.2–1.5 s, signature scan), so it is excluded from medians.

```sh
node bench/gen-docs.mjs                       # mixed-2000, rich-2000, blocks-5000, large-200k
node bench/measure-macos.mjs size
node bench/measure-macos.mjs startup bench/docs/mixed-2000.md --runs 6
node bench/measure-macos.mjs forward --runs 10            # pome file.md with the app running
node bench/measure-macos.mjs typing "$PWD/bench/docs/mixed-2000.md:1000" --keys 500
node bench/measure-macos.mjs scroll bench/docs/blocks-5000.md
node bench/gen-tree.mjs && node bench/measure-macos.mjs finder --runs 4   # bench/tree.noindex (Spotlight skips it)
FINDER_BENCH_ROOT=bench/tree.noindex cargo test --release -p pome finder::bench -- --ignored --nocapture --test-threads=1   # finder backend; FINDER_BENCH_WATCH=30: CPU while the root changes
node bench/measure-macos.mjs warm                                    # keep running: close the last window, then pome file.md
```

`typing` needs the screen unlocked and the terminal allowed under Privacy & Security → Accessibility. It runs the app on a temp `HOME` (33) whose settings open the file in `--view` (default `split`; `--rich`: Editor, then "View: Rich"), so keys never reach a view of the user's settings (32: `defaultView: preview` turned `e` into a preview command ~470 times); the killed app's crash backup goes away with that `HOME`.

Key-to-screen: the keydown's `timeStamp` → just after the next paint (`requestAnimationFrame` + a posted message). It doesn't include the OS input path, the compositor or the display. Keys come from System Events, one every ~60 ms.

## Linux VM

Skipped at the Phase 0 gate (`dev/notes/LINUX_VM.md`). WebKitGTK: the functional check of step 32 is the owner's (brief 32 Owner check); timings on real hardware in Phase 10 (45, was 37).
