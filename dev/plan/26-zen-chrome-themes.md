# 26 — Zen, chrome & themes

> Brief for one Claude Code session. Run with: *"Implement `plan/26-zen-chrome-themes.md`"*.

## Goal

Visual polish from the owner's Phase 5 gate notes (`docs/FEEDBACK.md`): Zen becomes a first-class mode next to Editor / Split / Preview (`Mod+4`, switcher, menu) with a faint column hint and a real centered column even with soft wrap off; separator lines at the top (single tab) and after the gutter; preview → editor jump on `Cmd+Click` only, so double / triple clicks select text again; a Solarized palette (light and dark) next to GitHub.

## Read first

- `EDITOR_SPEC.md` §4.1 (Zen, tab bar), §5.4 (gutter hairline), §6 (views + Zen), §9 (jump to source: `Mod+Click` only), §10 (status bar switcher, theme palettes, top edge), §11 (settings + schema)
- `RENDERING_SPEC.md` §3 (theme tokens, Solarized), §5 (toolbar theme icon unchanged), §8 / §10 (highlight.js, Mermaid theme)
- Earlier decisions (`grep "· NN ·" docs/decisions/*.md`): **06** (theme, CSS variables on `<html data-theme>`, `theme.cycle`), **11** (preview tokens), **12–13** (hljs themes, Mermaid re-render on theme change), **17** (jump to source, `Mod+Click`), **21** (Zen, wrap column, gutters), **22** (tab bar `auto`)
- Open follow-up "Zen doesn't center when `editor.softWrap` is off" (`PROGRESS.md`): solved here
- Code: `app/src/zen.ts`, `views.ts`, `statusbar.ts`, `tab-bar.ts`, `shell.css`, `theme.ts`, `editor.ts` (highlight style, `--syn-*`), `settings.ts` (`DEFS`, schema), `app/preview/jump.ts`, `app/preview/theme.ts` and its CSS / hljs / Mermaid theme code, `src-tauri/src/menu.rs`

## Scope

- In:
  - **Zen as a mode**: `Mod+4` toggles `view.toggleZen` (keep `Mod+Alt+K Z`); a Zen button after the status bar's view switcher (entering Zen hides the bar, so it only enters); View menu: Editor / Split / Preview / Zen (checkmark), with accelerators. The view under Zen is unchanged.
  - **Zen column**: centered at `editor.wrapColumn` and wrapping there **even when soft wrap is off** (the setting unchanged, restored on exit); `0` = full width. **Column hint** (setting `zen.columnHint`, default on): the area outside the column a shade off the background (theme token, both palettes, both appearances), barely visible; nothing in the column changes.
  - **Separators**: with no tab bar shown, a hairline (border token) at the top of the content, at the tab bar's bottom-border position; between the line-number gutter (or the fold gutter when it is last) and the text, a hairline. Both theme-aware, hidden in Zen.
  - **Jump to source on `Mod+Click` only**: remove the double-click trigger in `app/preview/jump.ts`; double / triple click do native selection; `Mod+Click` on non-link content jumps as before (links keep `Mod+Click` = follow, as now). Update the preview help (`?`) and `F1` texts if they mention double-click.
  - **Solarized palette**: settings `theme.light` / `theme.dark` (`"github"` default | `"solarized"`), live, in the schema; tokens for the shell, the editor (`--syn-*`) and the preview with Solarized values (base03…base3 + accents; keep contrast ≥ 4.5:1 for text, check muted text); highlight.js Solarized light / dark in the preview; Mermaid `base` theme with Solarized `themeVariables`; minimap colors. The mode cycle (`auto → light → dark`) and the `d` key are unchanged. Palette command "Theme: Choose Color Palette…" (quick pick, writes the setting for the current appearance). Print stays GitHub light. Applied before first paint (no flash) like the mode.
- Out (backlog, don't build): user theme files / custom tokens, more palettes, the insert picker (27).

## Acceptance criteria

- [ ] `Mod+4` enters / leaves Zen from every view; the status bar button and View menu do too; menu checkmark right.
- [ ] Owner's `settings.json` (soft wrap off): Zen shows a centered column wrapping at `wrapColumn`; leaving Zen restores no-wrap; hint visible but faint in light and dark; `zen.columnHint: false` removes it.
- [ ] One tab: a hairline under the title bar; two tabs: the tab bar border only (no double line). Gutter hairline in both themes; none in Zen.
- [ ] In Preview: double-click selects a word, triple-click a paragraph, no view change; `Cmd+C` copies. `Cmd+Click` on a word jumps to Split at that word.
- [ ] `theme.light: "solarized"`, `theme.dark: "solarized"`: shell, editor, preview, code blocks, a Mermaid diagram, the minimap and toasts all Solarized, switching live and on mode change; restart: no flash. Back to `github`: unchanged from before the step (compare screenshots).
- [ ] Main bundle growth small (Solarized preview CSS / hljs theme lazy or in the preview bundle); startup median not worse than the gate 5 number (`docs/MEASUREMENTS.md`).
- [ ] `cargo test --workspace` and `npm test` green, `cargo clippy` / `tsc --noEmit` / lint clean.

## Tests

vitest: theme resolution (mode × appearance × palette → token set; settings validation of `theme.light` / `theme.dark`), Zen wrap state (soft wrap off → wrapping in Zen → restored), jump trigger (dblclick no longer jumps; `Mod+Click` does: `happy-dom` events on the jump module). Rust: settings defaults / schema for the new keys. Contrast check of Solarized text tokens in a unit test (WCAG ratio on the token values).

## Owner check

- Use Zen for a while with `Mod+4`, in Editor and Split; the column hint in both appearances.
- Look at the top hairline with one file, then open a second tab.
- In Preview: select and copy text with double / triple click; `Cmd+Click` to jump.
- Try Solarized light and dark for a writing session; Mermaid and code blocks.

Not checked by Claude (screen locked during the session; tests, lint, typecheck, startup A/B and size were run):
- Everything visual: Zen column + hint (light / dark, GitHub / Solarized), both hairlines (and no double line with two tabs), the Zen status bar button, View menu checkmarks following the focused window (two windows in different views).
- `Mod+4` on the AZERTY keyboard (same physical-digit rule as `Mod+1…3`).
- Double / triple click + `Cmd+C` in Preview, `Cmd+Click` jump (unit tests cover the events).
- Solarized: set `"theme.light": "solarized"` / `"theme.dark": "solarized"` (or palette "Theme: Choose Color Palette…"), check editor syntax colors, preview prose / code / alerts / tables, a flowchart, sequence, class and gantt Mermaid diagram, the minimap, toasts, find highlights; restart with a forced mode: no flash. Back to `github`: unchanged.

## Notes and pitfalls

- `Mod+4` may already be taken on some layouts (AZERTY: `Cmd+4` is `'`… check with the dispatcher's layout rules, decision 06); record what was done.
- The Zen wrap must not touch the user's `editor.softWrap` setting file or the per-file state.
- Mermaid's `base` theme ignores some variables per diagram type: check flowchart, sequence, class and gantt.
- Solarized dark's background (`#002b36`) needs its own scrollbar / selection / find highlight colors; don't derive them by opacity from GitHub's.
- Behavior changes are already written in the spec at brief time; record technical choices in `docs/DECISIONS.md`.

## Finish

- Behavior changed vs the spec → edit the spec section + one line in `docs/DECISIONS.md` (why, link). Technical choice → `docs/DECISIONS.md` only.
- Numbers → the `docs/MEASUREMENTS.md` table (in place) + raw rows in `docs/archive/measurements-history.md`.
- Complete the **Owner check** section above with what wasn't checked.
- Rebuild the release `.app` for the owner.
- Update `PROGRESS.md`: status, a log entry of 1–2 lines, open follow-ups (remove the Zen soft-wrap one), next step (27).
- Commit: `step 26: zen, chrome & themes`.
