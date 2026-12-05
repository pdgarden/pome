# 16 — Scroll & cursor sync

> Brief for one Claude Code session. Run with: *"Implement `plan/16-scroll-cursor-sync.md`"*.

## Goal

In Split view the editor and the preview scroll together: the pane you scroll drives, the other follows without lag or feedback loops, and late layout changes (images, diagrams, Wrap / Expand) don't break the mapping. Moving the cursor in the editor brings its block into view in the preview and marks it with a faint left bar. This is priority 2 of the plan (after preview parity), and step 15 already built the base: the block position table. The step also looks into the memory rise (288 MiB vs < 150 MB), left open at the Phase 2 gate.

## Read first

- `EDITOR_SPEC.md` §9 (all), §6 "Split" and "Focus", §10 status bar (scroll sync toggle), §13.1 "Preview" (the rAF / position table bullet), §13 targets table (memory row)
- `RENDERING_SPEC.md` §19 (position after updates)
- Earlier decisions (`grep "· NN ·" docs/decisions/*.md`): **02** (top-level `data-src-line/-end`, inner ones on li / tr / nested p), **06** (pane tree, panes only hidden), **08** (per-file state: preview scroll as a fractional source line), **09** (scroll anchor, inner positions absolute), **11** (feature hooks, `scrolled` = one rAF per scroll / render / resize; programmatic scrolls `behavior: 'instant'`), **15** (layout anchor in the article's `ResizeObserver`, position table built lazily, `PreviewApi.positions()`, `scroll` perf line)
- `docs/MEASUREMENTS.md`: key → screen, scrolling and memory rows
- Code: `app/preview/positions.ts`, `app/preview/page.ts` (anchor, `scrolled`), `app/preview/main.ts` (`topLine` / `scrollToLine`), `app/src/bridge.ts` (`PreviewApi`), `app/src/preview.ts`, `app/src/editor.ts`, `app/src/views.ts`, `app/src/statusbar.ts`, `app/src/commands.ts`, `app/src/settings.ts`

## Scope

- In:
  - **Mapping module** (pure, unit tested): anchor points (block top px ↔ block first line) from the position table, plus the document end (page bottom ↔ last line); piecewise linear interpolation between consecutive anchors, so gaps (blank lines, margins) map smoothly. Both directions: editor line (fractional, from CodeMirror's `lineBlockAtHeight` so wrapped / folded lines count) → preview `scrollTop`, and back. Blocks without a line (front matter `<details>` at line 1 is fine; anything with `0`) are skipped. Inside a block with inner positions (list items, table rows) the mapping MAY use them; top-level only is acceptable if it feels right, say which in DECISIONS.
  - **Scroll sync** (Split only): the pane the user scrolls drives, the other follows with an instant scroll (no smooth animation), in the next frame. Driver lock: the follower's own scroll events are ignored while it is being driven, until `100 ms` after the driver's last user scroll. Telling user scrolls from programmatic ones is the core of the step: pick a mechanism (e.g. remember the `scrollTop` we set and ignore matching scroll events, plus the lock), record it.
  - **Edge rules**: driver at the very top → follower at the top; driver at the very bottom → follower at the bottom (the editor has no scroll past end until 21, so its last lines can't reach the top). A follower that can't scroll (short doc) just stays.
  - **Re-anchor on layout changes**: after a render, a resize, the preview's layout anchor correction (15) or a Wrap / Expand, the preview follows the editor again (the editor is the reference after an edit; the preview's own layout anchor keeps it stable while scrolling the preview). Typing in the editor must not make the preview jump around: when the follower re-anchors, the target block stays where the mapping puts it.
  - **Toggle**: setting `sync.scroll` (default `true`, live), command "Toggle Scroll Sync" in the registry (palette from 18), a status bar item showing the state (click toggles). Name the setting / command ids in DECISIONS and the schema.
  - **Cursor sync**: a selection change caused by the user (keyboard, click; not by a remote reload or a programmatic selection) scrolls the preview so the cursor's block is visible, only if it isn't already (minimal scroll, block near the top third when it moves). Also in Split only. It counts as a follower scroll (lock, no feedback into the editor).
  - **Cursor marker**: the deepest positioned element containing the cursor line (li, tr, nested p, else the top-level block) gets a faint left bar in the preview (accent color, both themes, not printed, not in the minimap / find). Setting `preview.cursorMarker` (default `true`, live). Updated after each render too (positions shift). Not shown in Preview view (no cursor visible).
  - **Per-frame work**: one `requestAnimationFrame` per frame on each side; reading `positions()` and the editor's line blocks only, no DOM measuring in scroll handlers. Add a `sync` perf line (frames, follower set time p95) under `debug.perf`.
  - **Memory investigation** (time-boxed, about a quarter of the session): measure with `bench/measure-macos.mjs` the release app on `mixed-2000.md` in Editor view (no preview), Split before any engine loads, Split after hljs / Temml / Mermaid; and the step 09 commit for comparison if quick. Attribute the rise by process (WebContent / GPU / pome). Fix it if the cause is cheap and clear (e.g. a cache bound, a retained iframe), else record the attribution in MEASUREMENTS and leave the follow-up open with what was learned.
- Out (later steps, don't build): double-click / `Mod+Click` jump to source, "Reveal in preview", flash, keeping the position on view switches (17); palette UI (18); scroll past end (21); outline panel (backlog); tabs (22).

## Acceptance criteria

- [ ] Split, `mixed-2000.md` and a rich doc (code, tables, math, Mermaid, images): scrolling either pane keeps the other on the matching block, top and bottom included, without oscillation or lag.
- [ ] Scrolling the preview while images / diagrams load, or after toggling `w` / `e`, doesn't make the editor jump; scrolling the editor afterwards lands the preview on the right block.
- [ ] Typing in the editor at mid-document keeps the preview steady on the matching block (no jumps on each render).
- [ ] Cursor moves with arrows / `Mod+End` / click bring the block into view only when needed; the marker follows the cursor (list item, table row granularity) and survives renders.
- [ ] `sync.scroll: false` (setting, command or status bar) stops both scroll and cursor-scroll sync, live; `preview.cursorMarker: false` hides the marker.
- [ ] Scrolling a 2 000-line doc in Split: no long frames attributable to sync (perf `scroll` / `sync` lines); key → screen p95 not worse than step 15 (18 ms).
- [ ] Memory: attribution recorded in `docs/MEASUREMENTS.md`; fixed or the follow-up updated.
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` / lint clean.

## Tests

vitest: the mapping (anchors with gaps, a block of height 0, last block, empty table, top / bottom clamps, both directions round-trip within a line), the driver lock state machine (user scroll → drive; programmatic scroll ignored; lock released after 100 ms with fake timers), "is the block visible / minimal scroll" for cursor sync, marker target choice (deepest positioned element for a line). Settings schema entries.

## Owner check

- Split on a long real document (a README with screenshots, `PLAN.md`): scroll the editor with the trackpad, then the preview; fling fast; jump with `Mod+Home` / `Mod+End`. The other side follows, no jitter.
- Scroll the preview through a Mermaid diagram and a wide table, press `w` and `e`, scroll again.
- Type in the middle of the doc for a while: the preview stays put on the block you are editing.
- Arrow down through a long list and a table: the marker follows item by item; click far down in the editor: the preview brings the block into view.
- Toggle sync from the status bar and from the settings file; turn the marker off.
- Resize the split divider and the window while scrolled mid-document.

Checked by Claude (release app, scripted keys): Page Down / Up × 40 in the Split editor on `mixed-2000.md` and `rich-2000.md` — the preview follows, both panes end on the same source line (± 0.1), 0 long frames; typing 500 keys at line 1000 keeps the preview on the editor's line; key → screen p95 19 ms. **Not checked (needs eyes / a trackpad):** trackpad and momentum scrolling of either pane, scrolling the preview (the editor following it), `w` / `e` and images loading while the preview drives, the marker's look in both themes and on lists / tables / footnotes, cursor sync on click, the status bar item, the settings toggles, divider / window resize. New: `View → Toggle Scroll Sync` in the menu; the `sync ·` perf line shows both panes' top lines at the end of each gesture.

## Notes and pitfalls

- The editor scroller is CodeMirror's `scrollDOM`; set `scrollTop` directly (not `scrollIntoView` effects, which animate / add margins). `lineBlockAtHeight` takes document-relative heights: subtract `documentTop` / padding.
- The preview scrolls in the iframe's window (`scrollingElement`); its `scroll-behavior: smooth` must not apply to follower scrolls (decision 11: `behavior: 'instant'`).
- The position table is invalidated by renders and the `ResizeObserver`; reading it right after an invalidation rebuilds it once (cost ≈ one layout): fine once per frame, never per scroll event.
- Wheel / trackpad momentum keeps firing scroll events on the driver for a while after the finger lifts: the lock is refreshed by each driver event, so the follower never takes over mid-fling.
- Focus is not the driver: you can scroll the unfocused pane with the trackpad; the driver is the pane that received the user scroll.
- Memory: WKWebView reports a WebContent process per webview and a shared GPU process; compare like for like (same doc, same wait after paint, crash backups removed — see the open follow-up on `measure-macos.mjs typing`).

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md` (why, link). Technical choice → `docs/DECISIONS.md` only.
- Numbers → the `docs/MEASUREMENTS.md` table (in place) + raw rows in `docs/archive/measurements-history.md`.
- Complete the **Owner check** section above with what wasn't checked.
- Update `PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups, next step.
- Commit: `step 16: scroll & cursor sync`.
