# pome

[![CI](https://github.com/pdgarden/pome/actions/workflows/ci.yml/badge.svg)](https://github.com/pdgarden/pome/actions/workflows/ci.yml)

A fast, offline desktop markdown editor: a CodeMirror 6 source editor next to a live, GitHub-style preview, in a small Tauri 2 app with a pure Rust renderer.

**Status:** macOS, pre-1.0 (`0.x`). Windows and Linux come after v1.

![pome in Split view: markdown source on the left, live preview on the right](assets/screenshot.png)

- Editor, Split, Preview and Zen views; scroll and cursor sync between source and preview.
- GitHub-flavored markdown: tables, task lists, alerts, footnotes, math (Temml), Mermaid, highlighted code.
- Tabs, windows, Quick Open, a command palette for every action, a `pome` command line tool.
- No network at runtime: every library is bundled.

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
