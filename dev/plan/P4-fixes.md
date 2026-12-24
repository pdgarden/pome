# P4 — Fixes: links in Rich, find traces, remote media, finder, visual flake

> Brief for one Claude Code session (may need two). Run with: *"Implement `dev/plan/P4-fixes.md`"*.

## Goal

The bugs come first. A click on a README badge in Rich no longer replaces pome with a web page, find in the Preview leaves no trace of earlier queries, `preview.remoteImages: "block"` really stops every request, the finder's Search finds a hidden file typed in full, and the `rich · 90-readme-mdv` baseline is stable before Phase 10 adds baselines per engine. First step of Phase 9.6 (polish → `0.6.0`).

## Read first

- `dev/spec/EDITOR_SPEC.md` §7 (links, raw HTML, remote images), §12 (webview defaults disabled), §13.3; `dev/spec/RENDERING_SPEC.md` §15; `dev/spec/RICH_SPEC.md` §5 (clicks on widgets); `dev/spec/FINDER_SPEC.md` §4.1 (last bullets), §4.2, §6
- Earlier decisions: **14** (find), **15** (links, remote images), **34** (Rich blocks), **F1**–**F3** (finder rows, creation), **P3** (visual sizing): `grep "· 14 ·\|· 15 ·\|· 34 ·\|· F[123] ·\|· P3 ·" dev/notes/decisions/*.md`
- Code: `tmp/rich-link-navigation.patch` (untracked, owner's machine), `app/src/webview-guard.ts`, `app/preview/find.ts`, `app/preview/css/mdv.css` (`::highlight`), `app/preview/resources.ts`, `app/preview/remote.ts`, `app/src/rich/hydrate.ts`, `src-tauri/src/finder/` (`mod.rs` `query`, `list.rs` `exact`, `search.rs`), `e2e/visual/settle.mjs`, `e2e/visual/rich.spec.mjs`

## Scope

- In, one after the other (one commit; the step can stop between two items):
  1. **Links never navigate the window.** Apply the patch: `git apply --exclude=dev/notes/DECISIONS.md tmp/rich-link-navigation.patch` (its `DECISIONS.md` line is added by hand under Phase 9.6). Two barriers: `click` / `auxclick` on any link prevented in the shell, and Rust's `on_navigation` refusing every URL outside the app's pages. A plain click reveals the block's source, `Mod+Click` follows the link, as today. Review it as new code: check that the preview iframe's own page and `Mod+Click` still work in the release `.app`.
  2. **Find traces in the Preview.** Reproduce first, in the release `.app` (WebKit), typing then changing a query, with matches in prose, code and tables. The code replaces the `mdv-hit` / `mdv-cur` highlights on each search, so the likely cause is WebKit not repainting ranges that left a highlight (not confirmed). Fix what is found; if it is the repaint, prefer clearing / mutating one kept `Highlight` object over forcing a layout. Check closing the panel and `↑` / `↓` in the history too.
  3. **Remote media blocked too.** With `"block"`, remote `src` / `poster` of `<video>`, `<audio>`, their `<source>` and `<track>` are held back as images are, in the Preview and in Rich's HTML blocks; "Load remote images" and the setting's live change bring them back (`media.load()` where needed). The setting keeps its name. A blocked player shows a placeholder, and counts for the banner.
  4. **Finder, Search mode: a hidden file named in full.** A query that is exactly the path, from the root, of an existing file the rules hide (`ideas.txt`, `tmp/plan.md`) shows that file first, tagged `hidden`, as Browse does (§4.1). Same for a file of a type not listed. No create row for it (the target exists).
  5. **Flaky baseline `rich · 90-readme-mdv`.** Captured before CodeMirror finished parsing: make the harness wait for the whole syntax tree (and the fence grammars it loads) before measuring, in `settle.mjs` / the harness page. No raised threshold, no retry.
- Out (later steps / backlog, don't build): finder Fuzzy matching of hidden files by part of a name; watching linked folders outside the root; the finder on the home folder (accepted); a setting per media type; other flakes of the follow-ups list.

## Acceptance criteria

- [ ] Rich: a click on a badge opens the block's source and pome stays; `Cmd+Click` opens the browser. A middle click does nothing. The E2E scenario `rich-link` passes.
- [ ] Rust refuses `https://…`, `file:` and other localhost ports; the dev server still loads (`npm run tauri dev`).
- [ ] Find: typing `the`, then `them`, then clearing leaves no highlight of the earlier query (before / after screenshots). Not reproducible: say so, with what was tried, and leave the follow-up open.
- [ ] `"preview.remoteImages": "block"`: a document with remote `<img>`, `<video poster>`, `<audio>` and `<source>` makes no request, in Preview and Rich; "Load remote images" loads them all.
- [ ] Finder in Search: `ideas.txt` at the root is listed, tagged `hidden`, and opens with `Enter`.
- [ ] `rich · 90-readme-mdv` (light and dark) passes 60 of 60 under the load that failed 9 of 60; the baselines are unchanged, or the diff is reviewed.
- [ ] `npm run ci:local -- --visual` and `npm run e2e` green.

## Tests

- vitest: the patch's DOM test; find highlights replaced between queries (stub `CSS.highlights`); `blockRemoteImages` / `unblockRemoteImages` on media, `poster` and `<source>`.
- Rust: the patch's `app_pages`; finder query in Fuzzy mode: hidden file in full, unlisted type, partial name (nothing), missing file (create row).
- E2E: `rich-link` (from the patch).

## Owner check

- Open a README with badges in Rich: click one, then `Cmd+Click` it.
- Preview, `/`: type a word, change it, delete it letter by letter. No leftover highlight.
- `⌘P`, `⌘U`, the full name of a dot file or an ignored file.

Checked by Claude in the release `.app` (not needed again): find traces before / after (reproduced on 0.5.0, gone now), badge click and middle click, `Cmd+Click` on a badge linking to a local `.md`, `ideas.txt` in Search opened with `Enter`; no request with `"block"` (Playwright WebKit, Preview and Rich); the dev build loads under the guard; the Rich baseline 60 / 60 under load.

Left for the owner: `Cmd+Click` on a badge with a web link (the browser opens), a document with a remote video and `"preview.remoteImages": "block"` (look of the placeholder, then "Load remote images").

## Notes and pitfalls

- `on_navigation` also sees the iframe: `preview.html`, `about:blank` and `about:srcdoc` must pass. `tauri.localhost` (Windows) is checked for real in 45.
- `elements removed` ≠ `requests stopped`: hold attributes back before the fragment enters the page, as images do.
- Never log a link target or a file name (§13.6): the scheme only.

## Finish

- Spec: E §12 (in the patch), E §7 / §13.3 (media held back too), F §4.2 (hidden file in full); `docs/guide.md` (network sentence: images **and media**). One line each in `dev/notes/DECISIONS.md`.
- Complete the **Owner check**; rebuild the release `.app` for the owner.
- Update `dev/PROGRESS.md`: status, log, the follow-ups solved here removed, next step P5.
- `npm run ci:local`, then commit on `feat/phase-9.6`: `fix(app): links, find traces, remote media, finder hidden files (step P4)`. Don't push.
