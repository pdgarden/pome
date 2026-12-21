# Archive — PLAN.md step table, Phase 9.5

Verbatim copy, moved out of `PLAN.md` once the phase was done.

### Phase 9.5 — Settings → `0.5.0`

Make `settings.json` pleasant to edit and add a quick pick for fast changes; no form page (owner, 2026-12-21: developer users, ~60 settings). The app works after each step. Spec: `EDITOR_SPEC.md` §4.2 (auto save), §10 (notifications), §11 (settings).

| # | Step | Spec | Size |
|---|---|---|---|
| 37 | **Settings fixes**: the error toast replaced then removed, no auto save for `settings.json` / `keybindings.json`, completion quotes, symlinked files | §4.2, §10, §11 | M |
| 38 | → 37 **Schema as the single description**: sections, enum labels; frontend validator with Rust's answers (shared fixture) | §11 | M |
| 39 | → 38 **Lint + hover** in `settings.json` and `keybindings.json`; toast only for changes outside pome | §10, §11 | M |
| 40 | → 38 **Better completion**: key inserts its value and opens its suggestions, installed fonts, language tags, view names | §11 | M |
| 41 | → 38 **"Preferences: Change Setting…"** quick pick (flip, enum sub-pick, checked input), comment-keeping writes | §10, §11 | M |
| 42 | → 38 **"Preferences: Open Default Settings"**: read-only tab from the schema; short new `settings.json` | §11 | S |
| 43 | → 41 **Show Modified Settings / Reset Setting to Default** (shared with Copy Diagnostics) | §11, §13.6 | S |
| 44 | → 41 **Common toggles + docs**: line numbers, heading sizes, whitespace, `rich.revealAll`; guide, shortcuts sheet | §5.4, §11 | S |

Optional, only if a step turns out small and the owner asks: an Appearance panel (theme, font and size with a live preview). Not in this phase: a settings form page, per-folder settings (`.pome/settings.json`; `.editorconfig` covers most of it).
