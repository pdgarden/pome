# pome — implementation plan

Planning document for `dev/spec/EDITOR_SPEC.md` (§16 "Planning"), `dev/spec/RENDERING_SPEC.md` and, from Phase 8, `dev/spec/RICH_SPEC.md`.
The specs describe the target behavior; this file decides **the order** in which it gets built.

## Principles

- **Progress is tracked in `dev/PROGRESS.md`** (next step, status of every step, log). A session starts with *"Read `dev/PROGRESS.md` and do the next step"*.
- **Implemented mostly by Claude Code**, one step = one session. Each step has a brief in `dev/plan/NN-*.md`: goal, spec sections, scope in / out, acceptance criteria, tests. Run it with: *"Implement `dev/plan/NN-….md`"*, review the diff, commit.
- **macOS first.** A short spike measures the risks (§16) on macOS and, functionally, in a Linux ARM VM (UTM). The first release (`0.1.0`, Phase 7) is macOS only; the Rich view comes next (Phase 8, owner), Windows / Linux after it (Phase 9). VM timings are not trusted: §13 targets are confirmed on real hardware there.
- **Usable early**: Milestone M1 (end of Phase 1) = `pome file.md` opens an editor + live split preview, saves safely. Used daily from then on, polished afterwards.
- **Priority after M1** (owner's choice): 1. preview parity with `dev/spec/RENDERING_SPEC.md` → 2. editor ↔ preview sync → 3. editor power features → 4. tabs / windows / CLI polish.
- **First release scope = required features** (MUST and unqualified ones). SHOULD / MAY items go to the [Backlog](#backlog) and can be pulled in at any time.
- **Architecture constraints of §14 from day one**: pure `pome-render` crate, command registry, document sources, pane tree, gutter decorations API. Cheap to do early, expensive to retrofit.
- Every step leaves the app building, tests green, and ends with a commit.
- **The specs stay true**: a decision that changes behavior is made by editing the spec section; `dev/notes/DECISIONS.md` keeps one line on *why*. Which file owns what, and which wins on conflict: `dev/PROGRESS.md` → "Sources of truth".
- **Review gates**: each phase ends with an owner review of the running app (listed in `dev/PROGRESS.md`); fixes from it come before the next phase.
- **Briefs are written one phase ahead**: `dev/plan/01`–`31` exist (all frozen); Phase 8 briefs (32–36, Rich view) are written and adjusted to 32's spike (go). The briefs for a phase are written (from `dev/plan/_TEMPLATE.md`) when it starts, using `dev/notes/DECISIONS.md` (+ `dev/notes/decisions/`), `dev/notes/MEASUREMENTS.md`, `dev/notes/FEEDBACK.md` and the open follow-ups in `dev/PROGRESS.md`, so they don't go stale.

## Tech baseline (fixed in step 01)

| Area | Choice |
|---|---|
| Repo | Cargo workspace: `crates/pome-render` (pure), `src-tauri` (app); frontend in `app/` |
| Frontend | TypeScript, Vite, **no UI framework** (§13.1), CodeMirror 6 |
| Tests | Rust: `cargo test`, `insta` snapshots, `proptest`, `criterion`, `cargo fuzz`. Frontend: `vitest` (+ `happy-dom` for the preview diff) |
| mdv reference | the mdv viewer the preview is ported from, in `dev/reference/mdv/` (behavior reference, not edited; ported code lives in `app/preview/`) |
| Conventions for coding agents | `AGENTS.md` at the root (`CLAUDE.md` imports it): git conventions, commands, layout, "read the spec sections listed in the brief before coding", "don't build features of later steps" |

## Phases and steps

`→` = depends on. Size: S ≈ half a session, M ≈ one session, L ≈ may need two.

### Phases 0–7 — done (steps 01–31)

Full step tables: `dev/archive/plan-phases-0-2.md`, `dev/archive/plan-phase-3.md`, `dev/archive/plan-phase-4.md`, `dev/archive/plan-phase-5.md`, `dev/archive/plan-phase-6.md`, `dev/archive/plan-phase-7.md`. What was built: `dev/PROGRESS.md` → Log.

| Phase | Steps | Result |
|---|---|---|
| 0 — Foundations and risk spike | 01–05 | workspace, `pome-render` v0, editor shell, live preview, measurements; go with conditions |
| 1 — M1: daily driver (macOS) | 06–08 (+ 09 pulled forward) | commands / keys / views / theme, robust files, settings / state / CLI → **✅ M1** |
| 2 — Preview parity (`RENDERING_SPEC.md`) | 09–15 | keyed diff, pome formatter, mdv port, code / tables, math / Mermaid / footnotes / zoom, minimap / find / print, links / resources / perf |
| 3 — Editor ↔ preview sync | 16–17 | scroll & cursor sync, cursor marker, jump to source, reveal in preview, view switches keep the position |
| 4 — Editor power features | 18–21 | palette & core editing, find / replace & navigation, markdown-aware editing, editor display |
| 5 — Tabs, windows, CLI | 22–24 | tabs, windows + single instance + CLI, Quick Open, open recent, `keybindings.json`, keep running → **feature-complete on macOS** |
| 6 — Polish (owner's notes) | 25–27 | editing keys, Zen as a 4th view, hairlines, Solarized, insert picker `;;`, owner requests |
| 7 — macOS first release (0.1) | 28–31 | public repo + conventions, CI, E2E / visual tests, universal `.dmg`, docs, release workflow → **✅ `v0.1.0`** |


### Phase 8 — Rich view (after 0.1)

Spec: `dev/spec/RICH_SPEC.md` ("Rich §n" below). Built on the local branch `feat/rich-view` (one commit per step, merged by one PR at the gate, `AGENTS.md`), behind `rich.enabled` (off until the gate, Rich §3 "Rollout"). Briefs written at phase start, adjusted to the spike (32: go, grid through the main selection).

| # | Step | Spec | Size |
|---|---|---|---|
| 32 | **Rich spike** (prototype on a throwaway branch off `feat/rich-view`): Lezer vs comrak block ranges, cursor / IME around hidden markers in WKWebView, cell editing in a widget, keystroke timing, memory with engines loaded, WebKitGTK check in the UTM VM, 0.1 reading a `rich` view → go / no-go + fallbacks | Rich §14 | M |
| 33 | **Rich view + inline rendering**: `rich.enabled`, the view (switcher, `Mod+5`, CLI, per-file state, Zen from Rich, position on switch), inline reveal, line-prefix blocks, look (Rich stylesheet from `mdv.css`) | Rich §2–§5 (line-prefix), §8, §9 | L |
| 34 | **Complex blocks** from the render: display math, Mermaid, raw HTML, front matter, images, tables as source-revealing blocks; render pipeline in Rich; zoom on double-click | Rich §2, §5 (replaced), §6 stage 1, §10 security | L |
| 35 | **Table grid editing**: the source styled as a grid, the main caret edits cells (spike 32), `Tab` handler | Rich §6 | L |
| 36 | **Slash menu, finish**: `/` picker + aliases, the §9 differences (no gutter, fold chevrons, column selection), perf / memory / accessibility targets, Rich visual harness + baselines, docs | Rich §7, §9, §10, §8 | M |

Then **review gate Rich**: `rich.enabled` default on → release `0.2.0`.

### Phase 8.5 — Polish (owner's notes, after `v0.2.0`)

From `dev/notes/FEEDBACK.md` → "Rich gate use (2026-12-11)". Briefs written after the Rich gate; the phase lives on the local branch `feat/phase-8.5` like Phase 8 (`AGENTS.md` → Git conventions). Release `0.3.0` (breaking settings change in P2).

| # | Step | Spec | Size |
|---|---|---|---|
| P1 | **Tabs & windows navigation, status bar**: `Mod+1` / `Mod+2` previous / next tab (view keys lose their default), window bar bottom left + `Mod+3` / `Mod+4` previous / next window, selected characters / lines, auto save delay setting | §4.1, §4.2, §6, §10, §11 | M |
| P2 | **One palette list + emoji popup**: GitHub light / dark, Solarized light / dark as one theme choice (settings migration, `auto` / toggles redesigned); `:` shortcode popup (insert picker rules) | §5.3, §10, §11, `RENDERING_SPEC.md` §3 | M |
| P3 | **Visual test flake**: preview spec sizes the viewport before math / Mermaid are drawn (`07-mermaid-code · dark` 1403 vs 1249 px in CI): size it after the draw wait, explain the 1432 px Mermaid height seen with a re-measure first, same check in `rich.spec.mjs`, stable over `--repeat-each=5`; new baselines (`05-math`, `07-mermaid-code`) from CI's `update-visual` on the published branch at the gate (this branch isn't pushed) | §13.4 | S |

### Phase 9 — Windows & Linux

Briefs written after the Rich gate; scope may change with what 0.1 / 0.2 teach. Covers the Rich view on WebView2 / WebKitGTK too.

| # | Step | Spec | Size |
|---|---|---|---|
| 37 | **Windows & Linux hardening**: `ReplaceFileW` + ACLs, locked-file retry, WebView2 / WebKitGTK quirks and fallbacks (Rich included), layouts; §13 measured on real hardware | §2, §4.2, §12, §13 | L |
| 38 | **CI & E2E on Windows / Linux**: jobs on both, `tauri-driver` flows, visual baselines per engine (preview + Rich) | §13.4 | M |
| 39 | **Packaging Windows / Linux**: `.msi` / `.exe` / portable `.zip`, winget; AppImage / `.deb` / `.rpm`; file associations (opt-in) | §15 | M |

## Backlog

SHOULD / MAY items, deferred from the first release. Pull any of them into a phase when wanted (cheap ones marked ★).

- ★ Task checkbox click in preview toggles the source (E §7)
- ★ Hot exit on quit + session restore (E §4.2, §11). Crash backup itself is in step 07.
- ★ Outline panel in Editor view (E §5.6)
- Find in files (E §4.3)
- Diagnostics: broken links / anchors / footnotes, duplicate slugs (E §5.3)
- Vim mode (E §5.7)
- Spell check (E §5.4)
- Drag a tab onto another window's tab bar (E §4.1)
- CodeMirror change sets instead of full text above 1 MB (E §8.1)
- Smart HTML → markdown paste (E §5.3, MAY)
- Pre-warmed hidden window (E §13.1, MAY)
- Editor minimap, user theme files / custom tokens, portable mode (MAY)
- File browser in the spirit of yazi (side panel, keyboard-driven) + a command to move the Quick Open root (owner, gate 5)
- User-defined snippets for the insert picker (27)
- Memory trims (§13, measured in step 16): release the preview after a while in Editor view (≈ 46 MiB); draw Mermaid / Temml in a throwaway iframe so the engines are freed; color code with the Custom Highlight API instead of hljs `<span>`s (≈ 33 MiB on `mixed-2000`)
- Homebrew tap `pdgarden/homebrew-tap` (`brew install pdgarden/tap/pome`): cask generator ready (`scripts/release.mjs cask`), dropped from 0.1 (owner, 31)
- Later features of E §14: git integration, prose mode, export, file tree, wiki links

## Risks and checkpoints

| When | Check | If it fails |
|---|---|---|
| ~~Step 05~~ Step 37 (VM check skipped at gate 0; functional look in 32) | WebKitGTK typing / IME / scroll acceptable | Note in `dev/notes/DECISIONS.md`; plan the Chromium-runtime escape hatch (§2) for Phase 9 |
| Step 05 | macOS key-to-screen < 16 ms, render < 50 ms on 2 000 lines | Profile before going further; nothing else is built on a slow base |
| Step 06 | Key forwarding iframe → app and focus handling feel right (§16 risk 3) | Revisit before Phase 2, which relies on it heavily |
| ~~Step 32~~ done: go (`DECISIONS.md`) | Rich spike risks (Rich §14) | Fallbacks of Rich §14; Rich scope reduced (grid → later) or phase stopped |
| Step 37 | §13 targets on real Windows / Linux hardware | Platform-specific fixes; WebKitGTK escape hatch |
