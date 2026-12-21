# Archive — PROGRESS.md steps table and log, Phase 9.5 (as of 2026-12-21)

Verbatim copy, moved out of `PROGRESS.md` at the Phase 9.5 review gate. Not read at session start.

## Steps

| # | Step | Brief | Status | Date | Commit |
|---|---|---|---|---|---|
| 37 | **Phase 9.5**: settings fixes (toast, no auto save, completion quotes, symlinks) | `dev/plan/37` | done | 2026-12-21 | `fix(settings): toast, no autosave, completion quotes, symlinks (step 37)` |
| 38 | Schema sections / labels, frontend validator | `dev/plan/38` | done | 2026-12-21 | `feat(settings): schema sections, labels and a frontend validator (step 38)` |
| 39 | Lint + hover in `settings.json` / `keybindings.json`, toast only from outside | `dev/plan/39` | done | 2026-12-21 | `feat(settings): squiggles and hover in settings and keybindings files (step 39)` |
| 40 | Better completion (values, fonts, languages, views) | `dev/plan/40` | done | 2026-12-21 | `feat(settings): completion inserts values, fonts and languages (step 40)` |
| 41 | "Change Setting…" quick pick | `dev/plan/41` | done | 2026-12-21 | `feat(settings): change setting quick pick (step 41)` |
| 42 | "Open Default Settings", short new `settings.json` | `dev/plan/42` | done | 2026-12-21 | `feat(settings): default settings tab, short new settings file (step 42)` |
| 43 | Show Modified Settings, Reset Setting to Default | `dev/plan/43` | done | 2026-12-21 | `feat(settings): show modified settings, reset to default (step 43)` |
| 44 | Common toggles, settings guide | `dev/plan/44` | done | 2026-12-21 | `feat(settings): common toggles, settings guide (step 44)` |

## Log

- 2026-12-21 — **Step 44**: toggles for line numbers, heading sizes, whitespace, Rich markers, with checkmarks in the View menu (word wrap and scroll sync too); guide's Settings section rewritten; E2E `settings-toggles`. No deviation. Owner check passed.
- 2026-12-21 — **Step 43**: "Preferences: Show Modified Settings" and "Reset Setting to Default…" (`modified-settings.ts`, `settings::modified` shared with Copy Diagnostics), `Mod+Backspace` resets, in Change Setting too; E2E `settings-modified`. Deviation: Copy Diagnostics no longer lists a number written with its default. Owner check passed.
- 2026-12-21 — **Step 42**: "Preferences: Open Default Settings" (`settings::defaults_document`, a named read-only tab with hover and section folds), short new `settings.json`; E2E `settings-defaults`. Deviation: a tab after `settings.json`, not side by side. Owner check passed.
- 2026-12-21 — **Step 41**: "Preferences: Change Setting…" (`change-setting.ts` over an extended quick pick: flip in place, enum sub-pick, checked input), `jsonc::set_key` edits nested keys and keeps line comments; E2E `settings-change`. No deviation. Owner check passed.
- 2026-12-21 — **Step 40**: `settings.json` completion rewritten (`settings-complete.ts`: keys by section with their value selected, labels, fonts from `fonts.rs`, languages, views), nested objects too. Deviations: suggestions also open on numbers / texts (their default), the key list no longer opens on a `,` alone. Owner check passed.
- 2026-12-21 — **Step 39**: squiggles and hover in both config files (`config-lint.ts`, `keybindings-lint.ts`), problems toast only for outside changes and at launch. Deviation: main bundle +8.7 KB (hover / panel code of `@codemirror/view`). Owner check passed.
- 2026-12-21 — **Step 38**: schema with sections, enum labels and expected texts; `settings-validate.ts` (same messages as Rust, with positions), shared cases. Not imported yet: enters the lazy settings chunk with 39. Deviation: section derived from the key, not a `Def` field.
- 2026-12-21 — **Step 37**: one settings / keybindings toast replaced then removed, no auto save for the two config files, completion quotes, symlinks (links kept, dangling ones reported); E2E `settings-edit`. No deviation. Owner check passed.
- 2026-12-21 — **Plan**: settings adopted as Phase 9.5 → `0.5.0` (steps 37–44, owner's approved brainstorm), Windows / Linux renumbered 45–47; briefs 37–44 and the E §4.2, §10, §11 edits written; local branch `feat/settings`.
