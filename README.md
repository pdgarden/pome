<div align="center">

<img src="assets/app-icon.svg" width="96" alt="">

# pome

**Markdown that renders as you write it.**<br>
A fast, offline editor. Your files stay plain markdown.

[![Release](https://img.shields.io/github/v/release/pdgarden/pome)](https://github.com/pdgarden/pome/releases/latest)
[![macOS 12+](https://img.shields.io/badge/macOS-12%2B-blue)](#install)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![CI](https://github.com/pdgarden/pome/actions/workflows/ci.yml/badge.svg)](https://github.com/pdgarden/pome/actions/workflows/ci.yml)

[Download](https://github.com/pdgarden/pome/releases/latest) · [Guide](docs/guide.md) · [Shortcuts](docs/shortcuts.md) · [Changelog](CHANGELOG.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/rich-dark.webp">
  <img src="assets/readme/rich-light.webp" width="800" alt="A travel note in pome's Rich view: headings, a table, checkboxes and a tip, all rendered while editing">
</picture>

</div>

## Features

### Write in the rendered document

The **Rich view** draws headings, tables, math and diagrams while you type in them. Markers like `**` appear only where the cursor is. Tables edit as a grid, and `/` inserts a table, a to-do, a code block…

Supports GitHub-flavored markdown: tables, task lists, alerts, footnotes, math, Mermaid diagrams and highlighted code.

<p align="center">
  <img src="assets/readme/slash-menu.webp" width="600" alt="The slash menu open in the Rich view, listing link, image, table, code block and more">
</p>

### Find, preview and create files

The **finder** browses one folder or searches them all, with a preview. Type a new path to create the file.

<p align="center">
  <img src="assets/readme/finder.webp" width="600" alt="The finder: a list of markdown files with a preview of the selected one">
</p>

### Made for the keyboard

- Every action is in the command palette, with its [shortcut](docs/shortcuts.md).
- Change any shortcut in `keybindings.json`, in VS Code's format.
- Open files from the terminal with the `pome` command: `pome notes.md:42`.

### Offline

Everything is bundled, with no CDN. The app itself only uses the network to load images, video and audio your documents link to on the web, and [a setting](docs/guide.md#files-pome-keeps) can block the images.

## Install

For macOS 12 or later, Apple Silicon or Intel.

1. Download the `.dmg` from the [latest release](https://github.com/pdgarden/pome/releases/latest).
2. Open it and drag pome to Applications.
3. Open pome, and allow it the first time (below).

> [!NOTE]
> pome isn't notarized by Apple (no paid developer account), so macOS blocks its first open.
> - **macOS 15 and later:** open it once, then **System Settings → Privacy & Security → Open Anyway**.
> - **macOS 12–14:** right-click pome → **Open**.
> - **Or in a terminal:** `xattr -dr com.apple.quarantine /Applications/pome.app`

## Under the hood

A [CodeMirror 6](https://codemirror.net) editor in a small [Tauri 2](https://tauri.app) app, with a pure Rust markdown renderer.

## Status

Early and fast-moving (0.x): settings and shortcuts may still change between releases. macOS only for now; Windows and Linux come later.

## Build from source

You need Rust (stable, via rustup), Node ≥ 22 and the Xcode command line tools.

```sh
npm install
npm run tauri dev      # run the app
npm run tauri build    # release .app in target/release/bundle/macos/
```

## Contributing

pome is built mostly by coding agents, from written specs and plans.
See [CONTRIBUTING.md](CONTRIBUTING.md) for how that works, the tests and the conventions.

## License

[MIT](LICENSE)
