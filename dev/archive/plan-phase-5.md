# Archive — PLAN.md step table, Phase 5

Verbatim copy, moved out of `PLAN.md` once the phase was done.

### Phase 5 — Tabs, windows, CLI

| # | Step | Spec | Size | → |
|---|---|---|---|---|
| 22 | **Tabs**: one CodeMirror view per window with `EditorState` swap, tab bar (`tabBar` setting, disambiguation, overflow, reorder, context menu), tab shortcuts, reopen closed tab, background tabs release their preview (3 MRU) | E §4.1, §13.1 | L | 08, 17 |
| 23 | **Windows & CLI**: multi-window, root folder, single instance + forwarding (< 150 ms), window choice rules, `-n` / `-r`, `pome dir/`, `pome -`, `--wait` + exit codes, read-only banner, geometry, native menus | E §3, §4.1, §10 | L | 22 |
| 24 | **Quick Open & rest**: Rust walk (`ignore`), fuzzy scoring, streaming, `:42` / `@`, "Open other folder"; open recent; `keybindings.json` with `when`; keep running on macOS; "Copy diagnostics" / "Open log folder" | E §4.3, §11, §12, §13.1, §13.6 | M | 23 |
