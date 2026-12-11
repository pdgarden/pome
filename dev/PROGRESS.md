# pome — progress

Living state of the implementation. Start every session with:

> **Read `dev/PROGRESS.md` and do the next step.**

## Next step

**Review gate Rich**: the owner uses Rich daily (notes in `dev/notes/FEEDBACK.md`; main bundle +7.1 KB accepted). **Gate notes 2026-12-10 (FEEDBACK → "Review gate Rich", G1–G4)**: decided; fix one note per session (G2 done, G3 rolled back: won't fix; G4 done; G1 done, owner checked; owner request Cycle Views done, owner checked; `rich.enabled` default on done), each a fix-up commit on `feat/rich-view` with its spec edit; next: **owner check of the default** (fresh settings: new tabs open in Rich; `"rich.enabled": false` turns it off), then history rewrite if wanted, gate PR to `main` (CI `update-visual` for the Rich baselines), `v0.2.0`; then write the Phase 8.5 briefs (P1–P2, `dev/PLAN.md`). Phase 8 lives on the local branch `feat/rich-view` (`AGENTS.md` → Git conventions): never push without the owner's approval.

## Sources of truth

Each fact lives in one file. When files disagree, the owner below wins; fix the other file.

| File | Owns | Updated when | Read |
|---|---|---|---|
| `dev/spec/EDITOR_SPEC.md`, `dev/spec/RENDERING_SPEC.md`, `dev/spec/RICH_SPEC.md` (Rich view, Phase 8) | target behavior | a decision changes behavior: **edit the spec itself** (it always describes the app as intended, never a stale wish) | sections listed in the brief |
| `dev/PLAN.md` | step list, order, dependencies, sizes, backlog | the plan changes (a step added / split / moved: update the **Steps** table here too) | every session |
| `dev/PROGRESS.md` (this file) | status, next step, blockers, open follow-ups, log | every session. Status lives **only** here | every session |
| `dev/plan/NN-*.md` | scope of one step + its owner check list | written before its phase starts, frozen once the step is done | its own step |
| `dev/notes/DECISIONS.md` (+ `dev/notes/decisions/phase-N.md`) | *why* something was decided or changed | each decision: one line, linking the spec § or step it changed | entries the brief cites; current phase when writing briefs |
| `dev/notes/MEASUREMENTS.md` | current numbers vs §13 targets (history in `dev/archive/`) | each measurement | if the step has a perf target |
| `dev/notes/FEEDBACK.md` | the owner's notes from real use | by the owner | when writing briefs |
| `dev/archive/` | old logs, step tables, measurement history | at phase gates | never at session start |

Precedence: **specs** win for behavior · the **brief** wins for this step's scope (what to build now vs later) · **this file** wins for status. A brief that contradicts the spec is a bug: stop and ask.

**Size rules** (this file, `dev/PLAN.md` and `DECISIONS.md` are read every session; keep `dev/PROGRESS.md` under ~10 KB):
- A **Log** entry is 1–2 lines: what was built, deviations. No manual check lists (they live in the brief's **Owner check** section), no numbers (they go to `MEASUREMENTS.md`), no repeat of `DECISIONS.md`.
- Anything left open goes to **Open follow-ups** (one line, removed when done), not into the log.
- At each phase gate: the phase's log entries become a 3–5 line summary, its rows in **Steps** collapse into one, its `DECISIONS.md` section moves to `dev/notes/decisions/phase-N.md`. The old text goes to `dev/archive/`.

## Procedure for each session (Claude Code)

1. Read this file and `dev/PLAN.md` (principles, phase table).
2. Take the step named in **Next step**.
   - If its brief `dev/plan/NN-*.md` exists: read it, the spec sections it lists, and the earlier decisions it cites (by step number, `grep "· 12 ·" dev/notes/decisions/*.md`).
   - If it doesn't exist (a new phase starts): **don't implement yet**. Write the briefs for the whole phase from `dev/plan/_TEMPLATE.md`, the rows of `dev/PLAN.md`, **Open follow-ups**, and what `dev/notes/DECISIONS.md`, `dev/notes/MEASUREMENTS.md`, `dev/notes/FEEDBACK.md` say (grep `dev/notes/decisions/` for related earlier steps). Show them to the owner, update this file, stop.
   - If something blocks the step (needs an owner decision, a manual task, a failed check): say so, record it under **Blocked / waiting** below, stop.
3. Implement the step within its scope (no features of later steps). Tests, lint and typecheck green.
4. Update this file:
   - the step's row in the table: status `done`, date, commit;
   - a 1–2 line entry in **Log**; new open items → **Open follow-ups**, solved ones removed;
   - **Next step** → the following step (or "write Phase N briefs", or the phase review gate);
   - a choice that changes behavior → edit the spec section, and add one line to `dev/notes/DECISIONS.md` (why + link). A purely technical choice (library, API, structure) → `dev/notes/DECISIONS.md` only. Numbers → `dev/notes/MEASUREMENTS.md`.
5. Complete the brief's **Owner check** section with what Claude couldn't check itself and point the owner to it, then commit including this file, in Conventional Commits form (`AGENTS.md` → Git conventions): `type(scope): <title> (step NN)`, e.g. `feat(editor): insert picker (step 27)`; on a branch, the PR is squash-merged with that title. If the owner wants to review before committing, ask.

**Phase review gates**: the last step of each phase is followed by a review row in the table. Claude doesn't pass it alone: it writes a short summary for the owner (what was built, deviations, open issues, what to try in the app) and stops. The owner tries the app, notes issues in `dev/notes/FEEDBACK.md`, and marks the gate `done` (or asks Claude to). Fixes found there come before the next phase's briefs. Then the phase is compacted (size rules above).

One step per session unless the owner asks for more. A step marked "may need two sessions" can end half done: status `in progress`, with what remains in **Log**.

## Steps

Status: `todo` · `in progress` · `done` · `blocked` · `skipped`. Rows of finished phases: `dev/archive/progress-phases-0-2.md`, `dev/archive/progress-phase-3.md`, `dev/archive/progress-phase-4.md`, `dev/archive/progress-phase-5.md`, `dev/archive/progress-phase-6.md`, `dev/archive/progress-phase-7.md`.

| # | Step | Brief | Status | Date | Commit |
|---|---|---|---|---|---|
| 01–05 | **Phase 0**: foundations, risk spike, gate (Linux VM skipped) | `dev/plan/01`–`05` | done | 2026-11-27 | `phase 0 review gate` |
| 06–09 | **Phase 1 → M1** (+ 09 keyed diff pulled forward), gate M1 | `dev/plan/06`–`09` | done | 2026-11-29 | `phase 2 briefs` |
| 10–15 | **Phase 2**: preview parity, steps done, owner checks passed | `dev/plan/10`–`15` | done | 2026-11-29 | `owner check 15: passed` |
| — | **Review gate Phase 2**: preview parity | | done | 2026-11-29 | `phase 2 review gate` |
| 16–17 | **Phase 3**: editor ↔ preview sync, owner checks passed | `dev/plan/16`–`17` | done | 2026-11-29 | `phase 3 review gate` |
| 18–21 | **Phase 4**: editor power features, owner checks passed | `dev/plan/18`–`21` | done | 2026-11-30 | `phase 4 review gate` |
| 22–24 | **Phase 5**: tabs, windows & CLI, Quick Open & rest, owner checks passed | `dev/plan/22`–`24` | done | 2026-12-02 | `owner check 24: passed` |
| — | **Review gate Phase 5**: feature-complete on macOS (owner's notes → Phase 6) | | done | 2026-12-02 | `phase 5 review gate` |
| 25–27 | **Phase 6**: polish (editing keys, Zen, Solarized, insert picker) + owner requests | `dev/plan/25`–`27` | done | 2026-12-04 | `owner request: task list checkboxes…` |
| — | **Review gate Phase 6**: polish | | done | 2026-12-05 | `phase 6 review gate` |
| 28–31 | **Phase 7**: repo + conventions, CI, E2E / visual tests, packaging + release (macOS) | `dev/plan/28`–`31` | done | 2026-12-06 | `build: macOS dmg, docs, release workflow (step 31)` (#7) |
| — | **Review gate 0.1**: first macOS release, `v0.1.0` | | done | 2026-12-06 | `chore(release): v0.1.0` |
| — | *Write Phase 8 briefs (32–36)* | `dev/plan/32`–`36` | done | 2026-12-08 | `docs(dev): phase 8 briefs` |
| 32 | Rich spike (prototype on `spike/rich`, go / no-go): **go** | `dev/plan/32` | done | 2026-12-08 | `docs(dev): rich spike, go / no-go (step 32)` |
| 33 | Rich view + inline rendering, `rich.enabled` | `dev/plan/33` | done | 2026-12-08 | `feat(editor): rich view and inline rendering (step 33)` |
| 34 | Rich complex blocks from the render | `dev/plan/34` | done | 2026-12-08 | `feat(editor): rich complex blocks from the render (step 34)` |
| 35 | Table grid editing (source styled as a grid, 32) | `dev/plan/35` | done | 2026-12-08 | `feat(editor): table grid editing in rich (step 35)` |
| 36 | Slash menu, finish (baselines, targets, docs) | `dev/plan/36` | done | 2026-12-09 | `feat(editor): slash menu, rich finish (step 36)` |
| — | **Review gate Rich**: `rich.enabled` on by default, `v0.2.0` | | todo | | |
| P1–P2 | **Phase 8.5**: polish from the owner's notes (navigation keys, window bar, status bar, auto save delay, one palette list, emoji popup) → `0.3.0` | — | todo | | |
| 37–39 | **Phase 9**: Windows & Linux hardening, CI / E2E, packaging | — | todo | | |

Backlog items pulled into a release get a row here (e.g. `B1`) placed where they'll be done.

## Blocked / waiting on the owner

- None.

## Open follow-ups

One line each, with the step that should handle it (or `?`). Removed when done.

- `Ctrl+PageDown` from a focused preview scrolled it by a page (seen in part 1); not reproduced in 22 with real key events → watch.
- Print (WebKit limits): no code block backgrounds, a heading can end a page → accept or revisit after 0.1.
- Raw HTML can forge `class="code"` / `data-*` (treated as hints only); single-line `$$x$$` renders inline → `?`.
- Scroll sync maps top-level blocks only (linear inside long lists / tables) → revisit if the owner sees drift.
- Settings / keybindings errors have no inline diagnostics (toast with lines; needs `@codemirror/lint` + Rust positions) → backlog.
- A new window with keep running (no window open) paints the editor in ~300 ms vs the §13 150 ms (new tab: 35 ms) → pre-warmed window (MAY, backlog) if the owner wants it.
- WebKitGTK typing / IME / scroll unchecked → owner's VM list (brief 32 Owner check), else 37.
- Rich: tables / `$$` inside list items or quotes stay styled source (only top-level render blocks drawn) → owner's call after 34's check.
- Rich main bundle +7.1 KB over the phase vs ≤ 5 (math parser in the editor language, Rich plumbing; 36 moved the palette table ops out) → owner's call at the Rich gate.
- Rich visual baselines are local only (git-ignored `e2e/visual/__screenshots__/rich-*`) → at the gate PR: CI `update-visual`, commit them, drop the `.gitignore` line.
- E2E `crash-backup` timed out once in a full run (36), passed alone twice → watch.
- Rich: ordered list numbers ≥ 10 overflow the marker slot; code lines in lists use the code font's `em` for their indent → watch.
- Fence grammars: ~45 languages in the editor (hand list), the rest plain (preview has all 193) → add on request.
- Main bundle 716 KB (+23.7 in 20, +28 in 21 vs ~10 target): `StreamLanguage` (~8 KB) rides in `@codemirror/language`; dropping legacy modes (shell, TOML…) or lazy palette-only table / list ops (~4 KB) would trim it; startup A/B shows no regression → `?`.
- `pome` with no app running but another pome of the same bundle id open (an old build, a dev `POME_INSTANCE`): `open -a` activates that one and the command times out → not seen in 31; watch (remove old `.app` copies when installing the rc).
- Release notes (`scripts/release.mjs notes`) copy the `CHANGELOG.md` section as is: relative `docs/…` links break on the Release page (fixed by hand for `v0.1.0`) → make them absolute at the next release.
- Once in step 06, `rou` appeared at the top of a file during scripted key tests; never reproduced → watch.

## Log

Newest first. Full logs (with each step's manual checks and numbers): `dev/archive/progress-phases-0-2.md`, `dev/archive/progress-phase-3.md`, `dev/archive/progress-phase-4.md`, `dev/archive/progress-phase-5.md`, `dev/archive/progress-phase-6.md`, `dev/archive/progress-phase-7.md`.

- 2026-12-11 — Rich gate: `rich.enabled` default on (settings, guide, specs; e2e `rich-views` turns it off then on); ci:local and full E2E green.
- 2026-12-11 — Owner request: View: Cycle Views follows the `cycleViews` setting (default Rich, Preview), default key `Mod+;`. Owner checked.
- 2026-12-10 — Rich gate G1: views Editor | Rich | Split | Preview, Zen a toggle over Editor / Rich (`Mod+Alt+K Z`), compact status bar switcher (native menu), `Mod+1` Rich / `Mod+2` Preview, `defaultView` default `rich`; per-file `zen` migrated to a boolean; E2E `views` / `rich-views` rewritten. Owner checked.
- 2026-12-10 — Rich gate G4: owner picked "C · Compact" from the proposals (now `dev/archive/slash-menu-proposals.html`); completion popup in theme colors, glyph + markdown pill rows (E §10, Rich §7). Owner checked.
- 2026-12-10 — Rich gate G3: selection clamped to the text column, then reverted at the owner's request (preferred as before); won't fix.
- 2026-12-10 — Rich gate G2 fixed: `text` + a lone `-` / `- ` line under a cursor draws as paragraph + list item in progress, not a setext h2 (Rich §5); fix-up: the paragraph's heading bold reset too. Owner checked.
- 2026-12-09 — 36 owner check: passed (bundle +7.1 KB accepted; IME / VoiceOver left unchecked, trusted); fix-up: auto save `afterDelay` waits while a completion popup is open (its final newline closed the picker at the end of a file).
- 2026-12-09 — 36 done: slash menu (`/` in an empty block in Rich, `rich.slashMenu`, empty items turn into the block, full aliases rank first), heading fold chevron, `rich.revealAll`, Rich visual harness (46 local baselines, git-ignored until the gate), E2E `rich-edit`, guide Rich section, spec edits; palette table ops lazy; typing / memory re-measured (≈ Editor, Rich < Split).
- 2026-12-09 — 35 owner check fix-ups: clicks land in the cell under the pointer (WebKit hit the next cell), `Esc` selects the whole cell (arrows move cell to cell, `Esc` again leaves), `Cmd+A` selects the cell first; then drag selection in a cell (broken by the click fix) via the browser's caret hit test, checked in WebKit (Playwright); Japanese IME left unchecked by the owner (trusted). Owner check 35 passed.
- 2026-12-08 — 35 done: the cursor's top-level table edits as a grid (source lines styled as cells, caret clamp, cell keys, `\|` / `<br>` / paste escaping, hover `+` and handle menus), click on a drawn cell lands in it; align / "Edit as Source" palette commands; table edits isolated in undo (Editor too).
- 2026-12-08 — 34 owner check fix-ups: `<summary>` click toggles (it revealed the source) and open `<details>` stay open, code-line background translucent (hid the selection, from 33), `mermaid` label on hover; remote images, Japanese IME and the large file left unchecked by the owner (trusted). Owner check 34 passed.
- 2026-12-08 — 34 done: math / Mermaid / tables / HTML / front matter drawn from the render (per-tab `rich:` stream, same-source placement, reveal + live result), `$$` and inline math in the editor's Lezer tree, inline math and images, zoom in the main window, large-file banner; memory Rich < Split; main +2.8 KB (phase +5.5, over by 0.5).
- 2026-12-08 — 33 owner check fix-ups: full-height blank line under a cursor (short caret), Preview-drawn bullets and task boxes, E2E `rich-views`; Japanese IME and `preview.tablesWide` dropped by the owner; `Mod+5` "not working" was the owner's Karabiner rule (`Cmd+5` → `[`), not pome. Owner check 33 passed.
- 2026-12-08 — 33 done: Rich view behind `rich.enabled` (switcher, `Mod+5`, menu, CLI, per-file, Zen from Rich), inline reveal + line-prefix blocks from the Lezer tree, Preview-like stylesheet, lazy chunk (+2.7 KB main); emoji via the render's table; typing bench on a temp `HOME`.
- 2026-12-08 — 32 done: **go**, no scope cut; grid = source styled as a grid (main caret), 0.1.x `rich` fallback accepted (Rich §3 edited); briefs 33–35 adjusted; a mis-aimed typing bench toggled the owner's `preview.tablesWide`.
- 2026-12-08 — 32 part 1: Lezer / comrak block-range test kept (agree except `<details>` groups, `$$`, footnotes), `typing --palette`; prototype + happy-dom checks on `spike/rich`; 0.1.0 check done; UI session next.
- 2026-12-08 — Phase 8 briefs 32–36 written; the phase moves to one local branch `feat/rich-view` (commit per step, `npm run ci:local`, one PR at the gate), pushes only with the owner's approval.
- 2026-12-07 — Rich view spec adopted (`dev/spec/RICH_SPEC.md`) as Phase 8 (32–36), Windows / Linux moved to Phase 9 (37–39); trunk-based behind `rich.enabled`.
- 2026-12-06 — **Review gate 0.1 passed** by the owner (daily use of rc.1, no notes); `v0.1.0` released; phase compacted.
- **Phase 7 — macOS first release 0.1 (steps 28–31, 2026-12-05 → 06).** Public repo `pdgarden/pome` (one squashed commit), `AGENTS.md`, trunk-based PRs + Conventional Commits; CI (Linux checks, macOS `.app`, visual baselines, fuzz / bench on `main`, release checks); macOS E2E (8 scenarios), layout tests, memory check after WebKit reclaim; universal ad hoc signed `.dmg`, Open With, Help guide / shortcuts sheet, git-cliff changelog, release workflow. Deviations: version 0.1.0 (not 1.0.0), no Homebrew tap. Details: `dev/archive/progress-phase-7.md`.
- 2026-12-05 — **Review gate Phase 6 passed** by the owner (happy with the app, no feedback notes); phase compacted. Owner is rethinking Phase 7 (cross-platform maybe not in the first release).
- **Phase 6 — polish (steps 25–27 + owner requests, 2026-12-02 → 04), owner checks passed.** Editing keys (block moves `Cmd+↑/↓`, `Cmd+L`, `Cmd+Y`, case chords), overlay fields get editing keys, list inline colors; Zen as a 4th view (per tab, per file) with column hint; hairlines; preview jump on `Cmd+Click`; Solarized palettes; insert picker `;;` (typed table size); cursor context lines; folder tabs restored; drawn task checkboxes. Deviations: main bundle +3.1 KB in 27. Details: `dev/archive/progress-phase-6.md`.

- 2026-12-02 — **Review gate Phase 5 passed** by the owner; their general notes (`dev/notes/FEEDBACK.md`) became Phase 6 (polish, 25–27), cross-platform moved to Phase 7 (28–31); briefs 25–27 written, spec edited for the owner's choices; phase compacted.
- **Phase 5 — tabs, windows, CLI (steps 22–24, 2026-12-02), owner checks passed.** One `EditorView` + an `EditorState` per tab, previews per tab (3 MRU); single instance over a Unix socket, windows with roots, CLI `-n -r -w -nw - dir/`, native menus, Switch Window; Quick Open (Rust walk, cached + watched), Open Recent, `keybindings.json`, keep running, Copy Diagnostics. Deviations: undo history doesn't move with a dragged-out tab; cold start ~730 ms accepted; warm new window ~300 ms. Details: `dev/archive/progress-phase-5.md`.
- 2026-11-30 — **Review gate Phase 4 passed** by the owner ("works well", no feedback notes); startup re-measured on an idle machine (`MEASUREMENTS.md`); phase compacted.
- **Phase 4 — editor power features (steps 18–21, 2026-11-30), owner checks passed.** Palette + `F1` reference, multi-cursor / line / selection commands, auto-pairs; own find / replace (history shared with the preview), go to line / heading, follow link, cursor back / forward; lists, toggles, headings, tables, smart / image paste, completion; lazy fence grammars, front matter, folding, wrap column + hanging indents, whitespace, rulers, guides, `.editorconfig`, Zen, UI zoom. Deviations: `@codemirror/search` dropped, `arboard` / `ec4rs` added, main bundle 646 → 716 KB. Details: `dev/archive/progress-phase-4.md`.

- 2026-11-29 — **Review gate Phase 3 passed** by the owner ("works well", no feedback notes); phase compacted.
- **Phase 3 — editor ↔ preview sync (steps 16–17, 2026-11-29), owner checks passed.** Scroll sync on a block-anchor mapping (`sync-map.ts`) with driver lock and re-anchoring, cursor sync + marker, `sync.scroll` / `preview.cursorMarker` / `view.toggleScrollSync`; jump to source by word matching (no renderer columns), `preview.reveal` (`Mod+Alt+K V`) with flash, view switches keep the position (`view-switch.ts`). Deviations: into Split with sync on, panes placed by the mapping; §13 memory target revised per view. Details: `dev/archive/progress-phase-3.md`.
- **Phase 2 — preview parity (steps 10–15, 2026-11-29), all owner checks passed.** Rust writes every wrapper; the preview is a `Page` with feature modules (mdv port). Built: highlight.js, Temml + Mermaid (lazy), footnotes, zoom, minimap, find, print, links, remote image blocking, caches in the shell, block position table. Deviations: anchor click copies `#id`, `.md` links open a new window until 22–23, local files revealed in Finder, `content-visibility` mode removed. Details: archive, step 15 entry.
- **Phase 1 — M1 (steps 09, 06–08, 2026-11-27; gate M1 passed 2026-11-29 after daily use, no issues).** Keyed DOM diff pulled forward (apply 31 → 2 ms). Command registry + `when`, keybinding dispatcher (layouts, AltGr, chords), pane tree, Editor / Split / Preview, focus + `F6`, theme. Robust files: atomic save, encodings, watcher, crash backups, dirty-close dialog, large-file preview pause. Settings (JSONC, live, schema), per-file state, detached CLI + PATH install, logs. Deviations: `Mod+Alt+K T` cycles the theme, stacked panes min 160 px.
- **Phase 0 — foundations (steps 01–05, 2026-11-27; gate passed, Linux VM skipped by the owner).** Workspace + Tauri 2 shell, `pome-render` (comrak → ammonia → `data-src-*`, snapshots, bench, fuzz), CodeMirror editor with atomic save, live preview iframe (render thread, `pome-file://`, CSP), `debug.perf` log + `bench/` scripts. Decision: go with conditions; step 09 pulled forward, large-file pause moved to 07.
- 2026-11-27 — Planning: specs read, `PLAN.md`, briefs 01–08, `PROGRESS.md` written, `git init`.
