# 11 — mdv.js port, page chrome

> Brief for one Claude Code session (L: may need two). Run with: *"Implement `plan/11-mdv-port-chrome.md`"*.

## Goal

The preview stops being a bare article and becomes the mdv page: reading column and breakpoints, typography, heading anchors, toolbar, reading progress bar, toast, help overlay, table of contents with the active section, `j` / `k`. Above all, this step sets the **structure every later preview feature plugs into**: mdv.js rewritten as small modules that run once per page plus once per **new block** handed over by the keyed diff (09), preview commands in the app's command registry, and preview preferences in `settings.json`. Steps 12–15 then add features to this frame without touching its shape.

## Read first

- `RENDERING_SPEC.md` §2–§6, §16 (`t`, `j` / `k`, `d`, `?`, the ignore rules), §17, §20
- `EDITOR_SPEC.md` §6 last bullet (compact preview in Split: no top TOC), §7 "Iframe", "Shortcuts scope", "Preferences", §10 "Theme", "Notifications", §12 (no single key in the editor)
- `docs/DECISIONS.md`: 04 (preview owns its DOM, `window.pomePreview`, key forwarding), 06 (dispatcher in capture phase + forwarded keys, `when` clauses, theme pushed to the iframe), 08 (settings in Rust `DEFS`, toggles write the file keeping comments, toast), 09 (blocks, diff, scroll anchor), 10 (final markup)
- `dev/reference/mdv/mdv.js` (whole file, it is the behavior reference), `dev/reference/mdv/mdv.css`
- Code: `app/preview/*` (main, diff, anchor, theme, resources), `app/src/bridge.ts`, `app/src/preview.ts`, `app/src/commands.ts`, `app/src/keybindings.ts`, `app/src/keymap.ts`, `app/src/toast.ts`, `src-tauri/src/settings.rs`

## Scope

- In:
  - **Module structure** in `app/preview/`: one module per feature (`chrome`, `toc`, `anchors`, `headings-nav`, `help`, `toast`…), each exporting what it needs from a small set of hooks: `init(page)` once, `blocksInserted(elements)` after each diff (the one hook point 09 left), `rendered(info)` after each render (headings, footnotes…), `themeChanged`, `prefsChanged`, `layoutChanged` (resize / content size, one `ResizeObserver`). No feature walks the whole document on each render. Global listeners registered once, by delegation on the article where possible (blocks come and go).
  - **Layout and typography** (R §2): reading column, padding, breakpoints `700` / `1000` / `1300px` of the iframe viewport, `17px` / `1.7`, smooth scroll (off with `prefers-reduced-motion`), `24px` scroll margin on headings, hyphenation by language, optional justify. Regions reserved for the minimap (step 14) so the column is centered the same way once it exists.
  - **Heading anchors** (R §4) on the `.hlink` written by Rust (10): click → scroll, copy the link, toast "Link copied". The link copied is `#id` (pasteable in markdown), not a `pome-file://` or app URL: edit `EDITOR_SPEC.md` §7 to say so, one line in `docs/DECISIONS.md`.
  - **Toolbar** (R §5) top right: Theme (current mode icon, tooltip `Theme: <mode> (d)`), Help `?`. The Find button comes with find (14), the slot is reserved.
  - **Progress bar**, **toast** (R §5) inside the iframe: reuse `app/src/toast.ts` logic if it fits, same look as the app's toasts (one style, E §10).
  - **Help overlay** (`?`): lists the preview shortcuts **from the keymap** (the dispatcher's bindings with a preview `when`), not a hand-written list, so 12–14 appear automatically; closes on backdrop, `?`, `Esc`.
  - **TOC** (R §6) built in JS from `headings` (h1–h3) of each render, rebuilt only when the heading list changed; tree lines, active section (last heading ≤ `80px` from the top), sidebar auto-scroll (`48px`), `t` toggles. Sidebar at `≥ 1300px`; below, at the top of the document **only in Preview view**, never in Split (E §6). The shell tells the iframe its view.
  - **`j` / `k`** (R §16): next / previous h1–h3, `30px` rule, `800ms` chaining.
  - **Commands and keys**: every preview action is an app command (`preview.toggleToc`, `preview.nextHeading`, `preview.previousHeading`, `preview.help`; `d` = the existing theme-cycle command), bound to single keys with a `when` that is true only with the preview focused and not typing in an input of the iframe. Keys pressed in the iframe already reach the dispatcher (06). Each toggle confirms with a toast.
  - **Preferences** (R §17 → E §7): `preview.toc` (default `true`), `preview.justify` (`false`), `preview.language` (`"en"`, hyphenation) as settings in `DEFS`; the `t` toggle writes `preview.toc` into `settings.json` like the theme toggle does. Settings changes reach the iframe live (`PreviewApi.setPrefs` or similar). Later steps add `preview.minimap`, `preview.lineNumbers`, `preview.codeMode`, `preview.tablesWide` the same way.
  - **Theme**: `d` and the toolbar button change the app theme (one setting, E §10); the iframe keeps receiving it from the shell.
- Out (later steps, don't build): code / table toolbars and modes (12); Temml, Mermaid, footnote popover, zoom, front matter styling (13); minimap, find, `preview.singleKeyShortcuts`, full `Esc` priority list, print (14); link handling, lazy work by visibility, `content-visibility`, the rAF position table (15) — but compute TOC active section and progress bar in one `scroll` → `requestAnimationFrame` handler so 15 can move them onto the position table.

## Acceptance criteria

- [ ] Preview view at 1400 px wide: sidebar TOC on the left with active section tracking, column centered; at 900 px: TOC on top (Preview view), none in Split.
- [ ] Anchors copy `#id` with a toast; `t`, `j`, `k`, `d`, `?` work with the preview focused and never with the editor focused.
- [ ] `t` writes `preview.toc` into `settings.json` (comments kept); editing the setting by hand applies live.
- [ ] A re-render keeps scroll, TOC state and active section; typing in a 2 000-line doc: key → paint p95 not worse than step 09's 17 ms, apply p95 still ≤ 3 ms (re-measure with `bench/measure-macos.mjs typing`).
- [ ] Help overlay lists exactly the bound preview shortcuts.
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` clean.

## Tests

vitest (happy-dom): TOC build from `headings` (nesting, h4 ignored, rebuild only on change), active section computation from given rects, `j` / `k` target choice with chaining, hooks called with exactly the inserted blocks, `when` clause for preview keys (editor focus → no match). Rust: new settings defaults / validation. Manual list below.

## Notes and pitfalls

- mdv.js is one closure run on `DOMContentLoaded` over a static page: port the behavior, not the structure. Anything it does with `$$(…)` over the article must become per-block or delegated.
- `localStorage` is not used for prefs (E §7). The help overlay and the toast live inside the iframe (E §7 "zoom viewer and help overlay stay inside the pane").
- `position: fixed` inside the iframe is relative to the pane: that is the point of the iframe, nothing to emulate.
- Keep the preview bundle split from the shell's; record the preview chunk size.

## Finish

- Spec edits: §7 anchor link; any other behavior choice. Technical choices (module hooks, how prefs reach the iframe) → `docs/DECISIONS.md`.
- Manual check list for the owner: Preview view wide / narrow, Split (no top TOC), TOC tracking while scrolling, anchors + toast, `t` / `j` / `k` / `d` / `?` with preview focus (and nothing with editor focus), edit `preview.toc` / `preview.justify` by hand, both themes. Then the owner check row "preview looks and behaves like mdv" (compare with `mdv` on the same file).
- Update `PROGRESS.md` (status, log, next step).
- Commit: `step 11: mdv port, page chrome`.
