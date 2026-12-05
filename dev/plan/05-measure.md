# 05 — Measure & go / no-go

> Brief for one Claude Code session **plus a manual part for the owner** (VM). Run with: *"Implement `plan/05-measure.md`"*.

## Goal

Know, with numbers, whether the stack is fast enough before building the app on it (§16 "Risks to validate early"). The outcome is `docs/MEASUREMENTS.md` and a clear go / no-go recorded in `docs/DECISIONS.md`.

## Read first

- `EDITOR_SPEC.md` §2 (platform constraints, WebKitGTK risk and escape hatch), §13 (targets table), §13.1 "Measurement", §13.6 (logs), §16 risks

## Scope

- In (Claude Code):
  - `debug.perf` mode (env var or flag for now; becomes a setting in 08): logs startup phases (process start, window created, frontend loaded, editor first paint, preview first paint) and per-update timings (render in Rust, IPC, apply in JS) to a log file in the app data folder (`logs/`, simple rotation is fine; full rotation 5 × 1 MB in 08).
  - Test documents in `bench/docs/`: 2 000-line mixed, 200 000-line / 10 MB, a real README with images.
  - Scripts to measure on macOS: cold start (`pome file.md` → editor first paint, from logs), render latency, memory (sum of the app + WebKit processes, e.g. `ps`/`footprint`), installed size of the release `.app`.
  - Key-to-screen latency: approximate in-app (keydown timestamp → after the next frame is painted, `requestAnimationFrame` twice) and log p50 / p95 over 500 keystrokes; note the method's limits.
  - Write the macOS results in `docs/MEASUREMENTS.md` against the §13 table (target / measured / ok?).
  - Write `docs/LINUX_VM.md`: a step-by-step for the owner to set up an Ubuntu 24.04 ARM VM in UTM, install the Tauri Linux deps (WebKitGTK 4.1), build and run pome, and a check list (below).
- In (owner, in the VM; results pasted back into `docs/MEASUREMENTS.md`):
  - WebKitGTK version (needs ≥ 2.40).
  - Typing feel in the 2 000-line doc, scrolling the preview, IME (e.g. an input method for Japanese or dead keys / compose), MathML test (`<math>` sample), `:has()` support, CSS Custom Highlight API present or not.
  - **Timings in a VM are indicative only**: real Linux / Windows numbers come in step 26.
- Out: any optimisation work, except fixing an obvious blunder found while measuring.

## Acceptance criteria

- [ ] `docs/MEASUREMENTS.md` has every §13 row for macOS, with method and date.
- [ ] VM functional check done (or explicitly skipped by the owner, recorded).
- [ ] Decision written in `docs/DECISIONS.md`: go / go with conditions / rework, with what to watch.

## Go / no-go guide

- macOS key-to-screen p95 ≤ 16 ms and render + apply ≤ 50 ms on 2 000 lines → go.
- Over target → profile now (typical causes: render on the main thread, full `innerHTML` too heavy → pull step 09 forward, large IPC strings), don't continue on a slow base.
- WebKitGTK clearly unusable in the VM (not just slow) → record the Chromium-runtime escape hatch (§2) as planned work for Phase 6; continue on macOS.

## Finish

- Commit: `step 05: measurements`.
