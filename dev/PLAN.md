# pome — implementation plan

Planning document for `dev/spec/EDITOR_SPEC.md` (§16 "Planning"), `dev/spec/RENDERING_SPEC.md` and, from Phase 8, `dev/spec/RICH_SPEC.md`; from Phase 9, `dev/spec/FINDER_SPEC.md`.
The specs describe the target behavior; this file decides **the order** in which it gets built.

## Principles

- **Progress is tracked in `dev/PROGRESS.md`** (next step, status of every step, log). A session starts with *"Read `dev/PROGRESS.md` and do the next step"*.
- **Implemented mostly by Claude Code**, one step = one session. Each step has a brief in `dev/plan/NN-*.md`: goal, spec sections, scope in / out, acceptance criteria, tests. Run it with: *"Implement `dev/plan/NN-….md`"*, review the diff, commit.
- **macOS first.** A short spike measures the risks (§16) on macOS and, functionally, in a Linux ARM VM (UTM). The first release (`0.1.0`, Phase 7) is macOS only; the Rich view comes next (Phase 8, owner), then the finder (Phase 9, owner), settings (Phase 9.5, owner) and a polish phase (Phase 9.6, owner), Windows / Linux after them (Phase 10). VM timings are not trusted: §13 targets are confirmed on real hardware there.
- **Usable early**: Milestone M1 (end of Phase 1) = `pome file.md` opens an editor + live split preview, saves safely. Used daily from then on, polished afterwards.
- **Priority after M1** (owner's choice): 1. preview parity with `dev/spec/RENDERING_SPEC.md` → 2. editor ↔ preview sync → 3. editor power features → 4. tabs / windows / CLI polish.
- **First release scope = required features** (MUST and unqualified ones). SHOULD / MAY items go to the [Backlog](#backlog) and can be pulled in at any time.
- **Architecture constraints of §14 from day one**: pure `pome-render` crate, command registry, document sources, pane tree, gutter decorations API. Cheap to do early, expensive to retrofit.
- Every step leaves the app building, tests green, and ends with a commit.
- **The specs stay true**: a decision that changes behavior is made by editing the spec section; `dev/notes/DECISIONS.md` keeps one line on *why*. Which file owns what, and which wins on conflict: `dev/PROGRESS.md` → "Sources of truth".
- **Review gates**: each phase ends with an owner review of the running app (listed in `dev/PROGRESS.md`); fixes from it come before the next phase.
- **Briefs are written one phase ahead**: `dev/plan/01`–`36` exist (all frozen); Phase 8.5 briefs `P1`–`P3` too; Phase 9 briefs `F1`–`F4` too; Phase 9.5 briefs `37`–`44` too; Phase 9.6 briefs `P4`–`P10` are written. The briefs for a phase are written (from `dev/plan/_TEMPLATE.md`) when it starts, using `dev/notes/DECISIONS.md` (+ `dev/notes/decisions/`), `dev/notes/MEASUREMENTS.md`, `dev/notes/FEEDBACK.md` and the open follow-ups in `dev/PROGRESS.md`, so they don't go stale.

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

### Phases 0–9.5 — done (steps 01–44, P1–P3, F1–F4)

Full step tables: `dev/archive/plan-phases-0-2.md`, `dev/archive/plan-phase-3.md`, `dev/archive/plan-phase-4.md`, `dev/archive/plan-phase-5.md`, `dev/archive/plan-phase-6.md`, `dev/archive/plan-phase-7.md`, `dev/archive/plan-phase-8.md`, `dev/archive/plan-phase-8.5.md`, `dev/archive/plan-phase-9.md`, `dev/archive/plan-phase-9.5.md`. What was built: `dev/PROGRESS.md` → Log.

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
| 8 — Rich view (`RICH_SPEC.md`) | 32–36 | spike (go), inline rendering, complex blocks from the render, table grid, slash menu; gate: views Editor \| Rich \| Split \| Preview, Zen a toggle, Rich on by default → **✅ `v0.2.0`** |
| 8.5 — Polish (owner's notes) | P1–P3 | tab / window keys `Mod+1`–`4`, window bar, selection info, auto save delay; one color theme list (breaking, migrated), emoji popup; visual flake fixed → **✅ `v0.3.0`** |
| 9 — Finder (`FINDER_SPEC.md`) | F1–F4 | one popup to find, browse, preview, open and create files (replaces Quick Open), Browse / Search modes, `.pomeignore` + `pome --suggest-ignore` → **✅ `v0.4.0`** |
| 9.5 — Settings (`EDITOR_SPEC.md` §11) | 37–44 | squiggles, hover and better completion in `settings.json` / `keybindings.json`, Change Setting quick pick, default settings tab, modified / reset, common toggles; no form page (owner) → **✅ `v0.5.0`** |

### Phase 9.6 — Polish (owner's notes) → `0.6.0`

Scoped with the owner on 2026-12-23 (`dev/notes/FEEDBACK.md`). One local branch, `feat/phase-9.6`.

| # | Step | Spec | Size |
|---|---|---|---|
| P4 | **Fixes**: a link never replaces the app (Rich badges), find traces in the Preview, remote media blocked with images, finder Search finds a hidden file typed in full, flaky Rich baseline | E §7, §12; R §15; F §4 | M–L |
| P5 | **`Mod+A` by block, front matter comments** | E §5.1, §7; Rich §6 | M |
| P6 | **Recent folders**: closed windows reopened with their tabs from Open Recent (→ none) | E §4.1, §4.2, §11 | M |
| P7 | **Outline panel** in Editor and Rich | E §5.6; R §6 | M |
| P8 | **One definition per color theme** (refactor, nothing changes on screen) | E §10; R §3 | M |
| P9 | **Catppuccin, Flexoki, Gruvbox**, light and dark (→ P8) | E §10; R §3 | M |
| P10 | **Theme picker** with live preview, light / dark toggle (→ P9) | E §10; R §16 | S–M |

### Phase 10 — Windows & Linux

Was Phase 9 until 2026-12-16, and steps 37–39 until 2026-12-21 (renumbered 45–47 when settings became Phase 9.5; older briefs, decisions and notes still say 37–39). Briefs written after the Phase 9.6 gate. Covers the Rich view, the finder and the settings features on WebView2 / WebKitGTK too.

| # | Step | Spec | Size |
|---|---|---|---|
| 45 | **Windows & Linux hardening**: `ReplaceFileW` + ACLs, locked-file retry, WebView2 / WebKitGTK quirks and fallbacks (Rich included), layouts; §13 measured on real hardware | §2, §4.2, §12, §13 | L |
| 46 | **CI & E2E on Windows / Linux**: jobs on both, `tauri-driver` flows, visual baselines per engine (preview + Rich) | §13.4 | M |
| 47 | **Packaging Windows / Linux**: `.msi` / `.exe` / portable `.zip`, winget; AppImage / `.deb` / `.rpm`; file associations (opt-in) | §15 | M |

## Backlog

SHOULD / MAY items, deferred from the first release. Pull any of them into a phase when wanted (cheap ones marked ★).

- ★ Task checkbox click in preview toggles the source (E §7)
- ★ Hot exit on quit + session restore (E §4.2, §11). Crash backup itself is in step 07.
- Find in files (E §4.3)
- Diagnostics: broken links / anchors / footnotes, duplicate slugs (E §5.3)
- Vim mode (E §5.7)
- Spell check (E §5.4)
- Drag a tab onto another window's tab bar (E §4.1)
- CodeMirror change sets instead of full text above 1 MB (E §8.1)
- Smart HTML → markdown paste (E §5.3, MAY)
- Pre-warmed hidden window (E §13.1, MAY)
- Minimap in Rich (owner, 2026-12-23: the outline is enough for now; Rich only draws the visible lines, so it needs another drawing than the Preview's)
- Editor minimap, user theme files / custom tokens, portable mode (MAY)
- User-defined snippets for the insert picker (27)
- Memory trims (§13, measured in step 16): release the preview after a while in Editor view (≈ 46 MiB); draw Mermaid / Temml in a throwaway iframe so the engines are freed; color code with the Custom Highlight API instead of hljs `<span>`s (≈ 33 MiB on `mixed-2000`)
- Homebrew tap `pdgarden/homebrew-tap` (`brew install pdgarden/tap/pome`): cask generator ready (`scripts/release.mjs cask`), dropped from 0.1 (owner, 31)
- Later features of E §14: git integration, prose mode, export, file tree, wiki links

## Risks and checkpoints

| When | Check | If it fails |
|---|---|---|
| ~~Step 05~~ Step 45 (VM check skipped at gate 0; functional look in 32) | WebKitGTK typing / IME / scroll acceptable | Note in `dev/notes/DECISIONS.md`; plan the Chromium-runtime escape hatch (§2) for Phase 10 |
| Step 05 | macOS key-to-screen < 16 ms, render < 50 ms on 2 000 lines | Profile before going further; nothing else is built on a slow base |
| Step 06 | Key forwarding iframe → app and focus handling feel right (§16 risk 3) | Revisit before Phase 2, which relies on it heavily |
| ~~Step 32~~ done: go (`DECISIONS.md`) | Rich spike risks (Rich §14) | Fallbacks of Rich §14; Rich scope reduced (grid → later) or phase stopped |
| Steps F1–F2 | Finder risks (Finder §17): indexing a home folder, watcher on a busy root, keys vs the dispatcher / menus | Fallbacks of Finder §17 |
| Step 45 | §13 targets on real Windows / Linux hardware | Platform-specific fixes; WebKitGTK escape hatch |
