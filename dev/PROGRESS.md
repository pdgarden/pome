# pome — progress

Living state of the implementation. Start every session with:

> **Read `dev/PROGRESS.md` and do the next step.**

## Next step

**Review gate Phase 9.5** (owner): use the app, notes in `dev/notes/FEEDBACK.md`. Then history rewritten one commit per step, push / PR only with the owner's approval, `v0.5.0`.

## Sources of truth

Each fact lives in one file. When files disagree, the owner below wins; fix the other file.

| File | Owns | Updated when | Read |
|---|---|---|---|
| `dev/spec/EDITOR_SPEC.md`, `dev/spec/RENDERING_SPEC.md`, `dev/spec/RICH_SPEC.md` (Rich view, Phase 8), `dev/spec/FINDER_SPEC.md` (finder, Phase 9); settings: `EDITOR_SPEC.md` §11 (Phase 9.5) | target behavior | a decision changes behavior: **edit the spec itself** (it always describes the app as intended, never a stale wish) | sections listed in the brief |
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

Status: `todo` · `in progress` · `done` · `blocked` · `skipped`. Rows of finished phases: `dev/archive/progress-phases-0-2.md`, `dev/archive/progress-phase-3.md`, `dev/archive/progress-phase-4.md`, `dev/archive/progress-phase-5.md`, `dev/archive/progress-phase-6.md`, `dev/archive/progress-phase-7.md`, `dev/archive/progress-phase-8.md`, `dev/archive/progress-phase-8.5.md`, `dev/archive/progress-phase-9.md`.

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
| 32–36 | **Phase 8**: Rich view (spike go, inline, complex blocks, grid, slash menu), owner checks passed | `dev/plan/32`–`36` | done | 2026-12-09 | `feat(editor): slash menu, rich finish (step 36)` |
| — | **Review gate Rich**: `rich.enabled` default on, `v0.2.0` | | done | 2026-12-11 | `chore(release): v0.2.0` (#13) |
| P1–P3 | **Phase 8.5**: tab / window keys, window bar, one theme list, emoji popup, visual flake, owner checks passed | `dev/plan/P1`–`P3` | done | 2026-12-12 | `fix(editor): keep an emoji ending a rich grid cell inside its box` |
| — | **Review gate Phase 8.5**: owner use, gate PR with CI baselines, `v0.3.0` | | done | 2026-12-12 | `chore(release): v0.3.0` (#16) |
| F1–F4 | **Phase 9**: finder (backend, popup replacing Quick Open, creation, Browse / Search modes, `.pomeignore` + `pome --suggest-ignore`, dot files), owner checks done | `dev/plan/F1`–`F4` | done | 2026-12-19 | `fix(files): folder preview follows all files` |
| — | **Review gate Phase 9**: daily use by the owner, `v0.4.0` | | done | 2026-12-19 | `chore(release): v0.4.0` (#21) |
| 37 | **Phase 9.5**: settings fixes (toast, no auto save, completion quotes, symlinks) | `dev/plan/37` | done | 2026-12-21 | `fix(settings): toast, no autosave, completion quotes, symlinks (step 37)` |
| 38 | Schema sections / labels, frontend validator | `dev/plan/38` | done | 2026-12-21 | `feat(settings): schema sections, labels and a frontend validator (step 38)` |
| 39 | Lint + hover in `settings.json` / `keybindings.json`, toast only from outside | `dev/plan/39` | done | 2026-12-21 | `feat(settings): squiggles and hover in settings and keybindings files (step 39)` |
| 40 | Better completion (values, fonts, languages, views) | `dev/plan/40` | done | 2026-12-21 | `feat(settings): completion inserts values, fonts and languages (step 40)` |
| 41 | "Change Setting…" quick pick | `dev/plan/41` | done | 2026-12-21 | `feat(settings): change setting quick pick (step 41)` |
| 42 | "Open Default Settings", short new `settings.json` | `dev/plan/42` | done | 2026-12-21 | `feat(settings): default settings tab, short new settings file (step 42)` |
| 43 | Show Modified Settings, Reset Setting to Default | `dev/plan/43` | done | 2026-12-21 | `feat(settings): show modified settings, reset to default (step 43)` |
| 44 | Common toggles, settings guide | `dev/plan/44` | done | 2026-12-21 | `feat(settings): common toggles, settings guide (step 44)` |
| — | **Review gate Phase 9.5**: owner use, history rewritten, push / PR only with the owner's approval, `v0.5.0` | | todo | | |
| 45–47 | **Phase 10**: Windows & Linux hardening, CI / E2E, packaging (were 37–39) | — | todo | | |

Backlog items pulled into a release get a row here (e.g. `B1`) placed where they'll be done.

## Blocked / waiting on the owner

Nothing.

## Open follow-ups

One line each, with the step that should handle it (or `?`). Removed when done.

- `pome --suggest-ignore` prints nothing on Windows release builds (no console, `windows_subsystem`) → 45.
- Finder opened on the home folder: `~/Library` fills the index (`~/work` not found by Fuzzy) and keeps the watcher busy (3–69 % CPU) → accepted by the owner, don't fix unless asked.
- Finder: a hidden file named in full in Fuzzy mode (`ideas.txt`, no `/`) shows nothing, and no create row either; only Browse finds it (§4.1) → `?`.
- Finder: changes inside a linked folder that leads outside the root aren't watched (as Quick Open) → `?`.
- Possible focus bug: `F6`, `Cmd+P`, `a`, `Esc` right after launch, then `d` did nothing in the preview in 4 of 13 runs, with the Mac in use during some; 0 of 72 with the Mac left alone (F2 screen checks), cause unknown → watch.
- `measure-macos.mjs startup` times out when the user's `defaultView` is `rich` or `editor` (no preview paint) and leaves its app running: use a temp `HOME` with `"defaultView": "split"`, as `typing` does → `?`.
- Visual baseline `rich · 90-readme-mdv` fails at times under load (before F2: 2 of 40 runs; after: 9 of 60): captured before parsing ended, code colors and last bullets missing; 22 of 30 at load ~30, 0 of 20 with `--workers=1` once calm → `?`.
- vitest `rich/grid.test.ts` "a picked cell: arrows pick…" failed once in a full run (F2, file untouched), passed 12 / 12 alone; parsing cut short under load? → watch.
- `Ctrl+PageDown` from a focused preview scrolled it by a page (seen in part 1); not reproduced in 22 with real key events → watch.
- `settings.json` / `keybindings.json` turned into a symlink (or re-pointed) while pome runs: later changes of the new target are seen only after a restart (watcher resolves the link at launch) → `?`.
- Print (WebKit limits): no code block backgrounds, a heading can end a page → accept or revisit after 0.1.
- Raw HTML can forge `class="code"` / `data-*` (treated as hints only); single-line `$$x$$` renders inline → `?`.
- Scroll sync maps top-level blocks only (linear inside long lists / tables) → revisit if the owner sees drift.
- A new window with keep running (no window open) paints the editor in ~300 ms vs the §13 150 ms (new tab: 35 ms) → pre-warmed window (MAY, backlog) if the owner wants it.
- WebKitGTK typing / IME / scroll unchecked → owner's VM list (brief 32 Owner check), else 45.
- Rich: tables / `$$` inside list items or quotes stay styled source (only top-level render blocks drawn) → owner's call after 34's check.
- E2E `crash-backup` timed out once in a full run (36), passed alone twice → watch.
- Rich: ordered list numbers ≥ 10 overflow the marker slot; code lines in lists use the code font's `em` for their indent → watch.
- Fence grammars: ~45 languages in the editor (hand list), the rest plain (preview has all 193) → add on request.
- Main bundle 716 KB (+23.7 in 20, +28 in 21 vs ~10 target): `StreamLanguage` (~8 KB) rides in `@codemirror/language`; dropping legacy modes (shell, TOML…) or lazy palette-only table / list ops (~4 KB) would trim it; startup A/B shows no regression → `?`.
- `pome` with no app running but another pome of the same bundle id open (an old build, a dev `POME_INSTANCE`): `open -a` activates that one and the command times out → not seen in 31; watch (remove old `.app` copies when installing the rc).
- Once in step 06, `rou` appeared at the top of a file during scripted key tests; never reproduced → watch.

## Log

Newest first. Full logs (with each step's manual checks and numbers): `dev/archive/progress-phases-0-2.md`, `dev/archive/progress-phase-3.md`, `dev/archive/progress-phase-4.md`, `dev/archive/progress-phase-5.md`, `dev/archive/progress-phase-6.md`, `dev/archive/progress-phase-7.md`, `dev/archive/progress-phase-8.md`, `dev/archive/progress-phase-8.5.md`, `dev/archive/progress-phase-9.md`.

- 2026-12-21 — **Step 44**: toggles for line numbers, heading sizes, whitespace, Rich markers, with checkmarks in the View menu (word wrap and scroll sync too); guide's Settings section rewritten; E2E `settings-toggles`. No deviation. Owner check passed.
- 2026-12-21 — **Step 43**: "Preferences: Show Modified Settings" and "Reset Setting to Default…" (`modified-settings.ts`, `settings::modified` shared with Copy Diagnostics), `Mod+Backspace` resets, in Change Setting too; E2E `settings-modified`. Deviation: Copy Diagnostics no longer lists a number written with its default. Owner check passed.
- 2026-12-21 — **Step 42**: "Preferences: Open Default Settings" (`settings::defaults_document`, a named read-only tab with hover and section folds), short new `settings.json`; E2E `settings-defaults`. Deviation: a tab after `settings.json`, not side by side. Owner check passed.
- 2026-12-21 — **Step 41**: "Preferences: Change Setting…" (`change-setting.ts` over an extended quick pick: flip in place, enum sub-pick, checked input), `jsonc::set_key` edits nested keys and keeps line comments; E2E `settings-change`. No deviation. Owner check passed.
- 2026-12-21 — **Step 40**: `settings.json` completion rewritten (`settings-complete.ts`: keys by section with their value selected, labels, fonts from `fonts.rs`, languages, views), nested objects too. Deviations: suggestions also open on numbers / texts (their default), the key list no longer opens on a `,` alone. Owner check passed.
- 2026-12-21 — **Step 39**: squiggles and hover in both config files (`config-lint.ts`, `keybindings-lint.ts`), problems toast only for outside changes and at launch. Deviation: main bundle +8.7 KB (hover / panel code of `@codemirror/view`). Owner check passed.
- 2026-12-21 — **Step 38**: schema with sections, enum labels and expected texts; `settings-validate.ts` (same messages as Rust, with positions), shared cases. Not imported yet: enters the lazy settings chunk with 39. Deviation: section derived from the key, not a `Def` field.
- 2026-12-21 — **Step 37**: one settings / keybindings toast replaced then removed, no auto save for the two config files, completion quotes, symlinks (links kept, dangling ones reported); E2E `settings-edit`. No deviation. Owner check passed.
- 2026-12-21 — **Plan**: settings adopted as Phase 9.5 → `0.5.0` (steps 37–44, owner's approved brainstorm), Windows / Linux renumbered 45–47; briefs 37–44 and the E §4.2, §10, §11 edits written; local branch `feat/settings`.
- 2026-12-19 — **Review gate 9 passed**; history rewritten one commit per step (PR #20, rebase-merged); **`v0.4.0` released** (PR #21, universal `.dmg`; owner skipped the smoke test, checksum / archs / version checked by Claude).
- 2026-12-19 — **Review gate 9**: owner used the finder daily, happy; phase compacted.
- **Phase 9 — finder (steps F1–F4 + owner requests, 2026-12-16 → 19), owner checks done.** Rust finder backend (rules, index, watcher per root, search with `nucleo`, recent, preview); popup replacing Quick Open with Browse / Search modes (`Mod+U`, `finder.defaultMode`), columns, preview, creation (`Mod+Enter`, create row), `Ctrl+G` / `Cmd+P` to the current file's folder, past-query suggestions; Dock launch opens the last folder; `.pomeignore`, `pome --suggest-ignore`, `finder.showDotFiles`. Deviations: main bundle +1.1 KB (vs ≤ 1); in-editor F4 dropped for the CLI. Details: `dev/archive/progress-phase-9.md`.
- 2026-12-12 — **Review gate 8.5 passed**; history rewritten one commit per step (PR #15, rebase-merged), CI's visual baselines identical to P3's; **`v0.3.0` released** (PR #16, universal `.dmg`).
- 2026-12-12 — **Review gate 8.5**: owner used the app, happy, no notes; memory A/B vs `v0.2.0` (no leak); release notes links made absolute at the tag; phase compacted.
- **Phase 8.5 — polish (steps P1–P3 + owner fixes, 2026-12-11 → 12), owner checks passed.** `Mod+1`/`Mod+2` previous / next tab, `Mod+3`/`Mod+4` previous / next window (views lose their digits), window bar as a segmented control (drag to reorder), `n chars, m lines`, `files.autoSaveDelay`; `theme` = `system` + GitHub / Solarized light / dark (breaking, old files migrated by Rust), `:` emoji popup; visual pages sized after drawing (flake explained). Deviations: main bundle +1.4 KB in P2 (vs ~1); theme item dropped from the status bar. Details: `dev/archive/progress-phase-8.5.md`, `dev/archive/progress-phase-9.md`.
- **Phase 8 — Rich view (steps 32–36 + gate G1–G4, 2026-12-07 → 11), owner checks passed.** Spike go (32); Rich = CodeMirror decorations / widgets over the source (inline reveal, line prefixes), complex blocks from the render (math, Mermaid, HTML, front matter, images), tables edited as a grid through the main caret, slash menu, fold chevrons, `rich.revealAll`, Rich visual harness; gate: views Editor | Rich | Split | Preview with Zen a toggle, compact switcher, `cycleViews`, `rich.enabled` on by default → **`v0.2.0`**. Deviations: main bundle +7 KB over the phase (vs ≤ 5), G3 selection clamp reverted. Details: `dev/archive/progress-phase-8.md`.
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
