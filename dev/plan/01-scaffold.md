# 01 — Scaffold

> Brief for one Claude Code session. Run with: *"Implement `plan/01-scaffold.md`"*.

## Goal

An empty but well-structured project: the Tauri 2 app opens an empty window on macOS, both test runners work, and the conventions every later step relies on are written down.

## Read first

- `PLAN.md` (whole file: principles, tech baseline)
- `EDITOR_SPEC.md` §2 (stack), §13.1 (startup / code splitting principles), §14 (architecture constraints)

## Scope

- In:
  - Cargo workspace at the root: `crates/pome-render` (library, empty `render()` stub returning the §14 shape), `src-tauri` (Tauri 2 app, binary name `pome`).
  - Frontend in `app/`: Vite + TypeScript (strict), **no UI framework**. Multi-page Vite build ready for two entry points: `index.html` (app shell) and `preview.html` (preview iframe, empty for now). Both must be served from the app's own origin (this is how the preview iframe will be same-origin, §7).
  - Tooling: `npm` scripts (`dev`, `build`, `test`, `lint`, `typecheck`), `vitest`, ESLint + Prettier (minimal config), `rustfmt`, `clippy`. Rust dev-deps ready: `insta`, `proptest`, `criterion`.
  - `dev/reference/mdv/`: the mdv viewer's assets and its `RENDERING_SPEC.md`, with a `README.md` saying it's the behavior reference for the port.
  - `CLAUDE.md` at the root: project summary (one paragraph), **a pointer to `PROGRESS.md` as the entry point and its "Procedure for each session"**, commands (dev, test, lint, bench), repo layout, rules: *read the spec sections listed in the brief before coding*, *don't build features of later steps*, *every user action is a registered command (from step 06)*, *record deviations in `docs/DECISIONS.md`*, *no network / CDN at runtime*, *tests green before commit*.
  - `docs/DECISIONS.md` (format: one line per entry, `date · step · decision · why · link to spec § if behavior changed`), empty `docs/MEASUREMENTS.md` and `docs/FEEDBACK.md` (for the owner).
  - `CLAUDE.md` also states the "Sources of truth" rules of `PROGRESS.md` in two lines (specs win for behavior and are edited when behavior changes; status lives only in `PROGRESS.md`).
  - `.gitignore`, `.editorconfig`, minimal `README.md`.
  - Tauri config: product name `pome`, identifier (ask the owner if unsure, e.g. `dev.pome.app`), main window **created hidden** (`visible: false`, shown from the frontend later, §13.1).
- Out: any editor, rendering, file handling.

## Acceptance criteria

- [ ] `npm run tauri dev` opens one window showing a placeholder (the frontend shows it on load).
- [ ] `npm run tauri build` produces a `.app` on macOS; note its size in `docs/MEASUREMENTS.md`.
- [ ] `cargo test --workspace`, `npm test`, `npm run lint`, `npm run typecheck`, `cargo clippy --workspace -- -D warnings` all pass (one trivial test each side).
- [ ] `dev/reference/mdv/` contains `mdv.js`, `mdv.css`, `header.html`, `github-markdown.css`, `RENDERING_SPEC.md`.
- [ ] `CLAUDE.md` and `docs/DECISIONS.md` exist and match the above.

## Notes and pitfalls

- Use the current stable Tauri 2 and its official `create-tauri-app` layout as a base, then move to the layout above; record versions (Tauri, CodeMirror later, Node, Rust) in `docs/DECISIONS.md`.
- Release profile: LTO on, `opt-level = 3` for `pome-render` (§13.1).
- Keep the frontend entry tiny: later steps rely on code splitting (§13.1).

## Finish

- Manual check: `npm run tauri dev` shows the window, no white flash beyond what a hidden-then-shown window gives.
- Commit: `step 01: scaffold`.
