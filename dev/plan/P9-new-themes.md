# P9 — Catppuccin, Flexoki, Gruvbox

> Brief for one Claude Code session. Run with: *"Implement `dev/plan/P9-new-themes.md`"*.

## Goal

Six new color themes, chosen by the owner on 2026-12-24 among 26 mockups: Catppuccin Latte / Mocha, Flexoki Light / Dark, Gruvbox Light / Dark.

## Read first

- `dev/spec/EDITOR_SPEC.md` §10, §11; `dev/spec/RENDERING_SPEC.md` §3
- The definitions of P8; `src-tauri/src/settings.rs` (`THEMES`)

## Scope

- In:
  - `theme` values `catppuccin-latte`, `catppuccin-mocha`, `flexoki-light`, `flexoki-dark`, `gruvbox-light`, `gruvbox-dark`, applying everywhere: window, editor, Rich, preview, code, Mermaid.
  - Every color checked against the official palette, licenses noted. Shades that aren't official are marked in the definition.
  - Text and muted text ≥ 4.5:1 on the background. **Accents and syntax colors stay official**, even below (owner; as Solarized): Catppuccin Latte's links are at 4.3:1.
- Out: the picker (P10); `system` following another family (owner: stays GitHub); the other mockups.

## Acceptance criteria

- [ ] Each theme looks right in the four views, with code, alerts, diagrams, find, selection.
- [ ] Rust and TypeScript list the same themes.
- [ ] `npm run ci:local -- --visual` green; GitHub and Solarized baselines unchanged.

## Tests

- vitest: every token of a theme defined, contrast of text and muted text; syntax colors measured (reported here, not enforced); Rust ↔ TypeScript list through the schema fixture.
- Visual: new baselines on the three documents Solarized uses.

## Owner check

- Write for a while in each theme you may use: selection, find highlights and comments readable?
- A diagram and a code block in the Preview.

Checked by Claude: 36 baselines (Preview and Rich), gantt / pie / sequence diagrams in the six themes. Contrast on the background, official colors kept: Catppuccin Latte orange 2.6, yellow and pink 2.3, green 3.0, cyan 3.3, links 4.3, comments 3.5; Flexoki Light yellow 3.4, comments 3.6; Gruvbox Light yellow 3.3, comments 3.2; Flexoki Dark comments 3.7; Gruvbox Dark comments 4.0. The other colors are at 4.3 or more.

## Finish

- Spec E §10, R §3; `docs/guide.md`; schema fixture (`UPDATE_SCHEMA=1`); `DECISIONS.md`; `PROGRESS.md`. Commit: `feat(app): Catppuccin, Flexoki and Gruvbox themes (step P9)`. Don't push.
