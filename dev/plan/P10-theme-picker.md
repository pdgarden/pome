# P10 — Theme picker with live preview

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/P10-theme-picker.md`"*.

## Goal

With eleven themes, stepping through the list or reading names isn't a way to choose: the picker shows each theme on the window itself, and the key switches light / dark. Last step of Phase 9.6, then the review gate.

## Read first

- `dev/spec/EDITOR_SPEC.md` §10; `dev/spec/RENDERING_SPEC.md` §3, §16
- Earlier decisions: **P2**: `grep "· P2 ·" dev/notes/decisions/*.md`
- Code: `app/src/main.ts` (`chooseTheme`, `setTheme`, `applySettings`), `app/src/quick-pick.ts` (`onActive`, `section`), `app/src/goto.ts` (a preview that is undone), `app/src/palette.ts`

## Scope

- In:
  - **Theme: Change Color Theme…** (`theme.choose`, same id): sections System / Light / Dark. The highlighted theme applies to the window at once, without writing the setting. `Enter` writes it, once. `Esc`, a click outside or losing the focus restores the previous one.
  - **Per-theme commands** leave the palette and keep their ids: existing keybindings work.
  - **`theme.cycle`** (`Mod+Alt+K T`, preview `d`) switches light / dark within the current family. From `system`: GitHub's side opposite to the one shown. Renamed **Theme: Toggle Light / Dark**.
- Out: following the OS in another family; user theme files.

## Acceptance criteria

- [ ] Moving through the list changes the window (editor, Rich, preview, title bar) and writes nothing; other windows don't change.
- [ ] A setting changed on disk while the picker is open wins once it closes with `Esc`.
- [ ] Holding an arrow key stays smooth with Mermaid diagrams on the page.
- [ ] `npm run ci:local -- --visual` and the E2E `theme` green.

## Tests

- vitest: sections, moving never writes, `Enter` writes once, `Esc` / blur restore; toggle table; hidden commands runnable but not listed.
- E2E `theme`: the toggle writes the setting both ways.

## Owner check

- "change theme" in the palette, then the arrows: quick enough on your documents? `Esc` brings the old theme back.
- `⌥⌘K` `T` twice in the theme you use; `d` in the Preview.

Checked by Claude in the release `.app` (E2E `theme`): the toggle both ways, a preview that writes nothing, `Esc`, `Enter`, comments kept in `settings.json`. A held arrow applies only the last theme (unit test). Left to you:

- The list on a document with many diagrams: not measured on a heavy one.
- The picker in Rich, and with two windows open (only the front one should change before `Return`).

## Finish

- Spec E §10, R §3, §16; `docs/guide.md`; `npm run docs:shortcuts`; `DECISIONS.md`; `PROGRESS.md`, next step **Review gate Phase 9.6**. Rebuild the release `.app`. Commit: `feat(app): theme picker with live preview (step P10)`. Don't push.
