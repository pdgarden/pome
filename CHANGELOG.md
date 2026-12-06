# Changelog

All notable changes to pome. Versions follow [SemVer](https://semver.org); release candidates are tagged `vX.Y.Z-rc.N`. Sections after the first are generated from the commit log by `npm run release:prepare` (git-cliff), then edited.

## 0.1.0 — 2026-12-06

First release, macOS only (12+, universal). Same app as 0.1.0-rc.1, which passed the owner's daily-use review with no changes: see the 0.1.0-rc.1 notes below for the features. Not notarized: see [First open](docs/guide.md#first-open).

## 0.1.0-rc.1 — 2026-12-05

First public release candidate, macOS only (12+, universal: Apple Silicon and Intel). Not notarized: see [First open](docs/guide.md#first-open).

### Features

- **Editor**: CodeMirror 6 source editor: multiple cursors, line and block moves, find / replace, go to line / heading, follow links, folding, wrap column, smart lists and tables, image paste, insert picker (`;;`), completion.
- **Preview**: GitHub-style live preview from a Rust renderer (comrak): tables, task lists, alerts, footnotes, math (Temml), Mermaid, highlighted code, contents, minimap, find, zoom, print.
- **Views**: Zen, Editor, Split, Preview per tab, with scroll and cursor sync and jump between source and preview.
- **Files**: atomic saves, encodings, external change detection, crash backups, read-only files.
- **App**: tabs and windows rooted at folders, Quick Open, Open Recent, command palette for every action, `F1` shortcut reference, `keybindings.json` (with `os` per entry), `settings.json`, GitHub and Solarized palettes, light / dark / auto.
- **CLI**: `pome file.md:line:col`, folders, stdin, `--wait` (`EDITOR`), `-n` / `-r`, single instance.
- **Packaging**: universal `.dmg`, "Open With pome" for `.md` / `.markdown`, guide and shortcuts sheet in the Help menu.
