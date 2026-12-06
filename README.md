# pome

[![CI](https://github.com/pdgarden/pome/actions/workflows/ci.yml/badge.svg)](https://github.com/pdgarden/pome/actions/workflows/ci.yml)

A fast, offline desktop markdown editor: a CodeMirror 6 source editor next to a live, GitHub-style preview, in a small Tauri 2 app with a pure Rust renderer.

**Status:** early and fast-moving (0.x): macOS only for now, settings and shortcuts may still change between releases. Windows and Linux come later.

![pome in Split view: markdown source on the left, live preview on the right](assets/screenshot.png)

- Editor, Split, Preview and Zen views; scroll and cursor sync between source and preview.
- GitHub-flavored markdown: tables, task lists, alerts, footnotes, math (Temml), Mermaid, highlighted code.
- Tabs, windows, Quick Open, a command palette for every action, a `pome` command line tool.
- No network at runtime: every library is bundled.

## Install

macOS 12 or later, Apple Silicon or Intel.

- **Download** the `.dmg` from the [latest release](https://github.com/pdgarden/pome/releases), open it, drag pome to Applications.
- **Homebrew**: `brew install pdgarden/tap/pome`

pome isn't notarized by Apple (no paid developer account), so macOS blocks its first open: open it once, then **System Settings → Privacy & Security → Open Anyway** (macOS 12–14: right-click → Open), or run `xattr -dr com.apple.quarantine /Applications/pome.app`.

Then: [the guide](docs/guide.md) (the `pome` command, views, settings, `keybindings.json`) and [the keyboard shortcuts](docs/shortcuts.md), also in the app's Help menu. Changes: [CHANGELOG.md](CHANGELOG.md).

## Build from source

Requirements: Rust (stable, via rustup), Node ≥ 22, Xcode command line tools.

```sh
npm install
npm run tauri dev      # run the app
npm test               # frontend tests (vitest)
cargo test --workspace # Rust tests
npm run tauri build    # release .app in target/release/bundle/macos/
```

## Contributing

The project is built step by step, mostly by coding agents, from written specs and plans:

- [`AGENTS.md`](AGENTS.md): commands, layout, rules, git conventions (Conventional Commits, trunk-based).
- [`dev/spec/`](dev/spec/): target behavior ([`EDITOR_SPEC.md`](dev/spec/EDITOR_SPEC.md), [`RENDERING_SPEC.md`](dev/spec/RENDERING_SPEC.md)).
- [`dev/PLAN.md`](dev/PLAN.md) (phases, steps) · [`dev/PROGRESS.md`](dev/PROGRESS.md) (status, next step) · [`dev/plan/`](dev/plan/) (step briefs) · [`dev/notes/`](dev/notes/) (decisions, measurements).

## License

[MIT](LICENSE).
