# 04 — Preview iframe + live render

> Brief for one Claude Code session (may need two). Run with: *"Implement `plan/04-preview-live.md`"*.

## Goal

The editor and a live preview side by side: typing updates the preview within ~150 ms, rendered by `pome-render` on a Rust thread, shown in a same-origin iframe with the GitHub / mdv styles. This is the core of the risk spike measured in step 05.

## Read first

- `EDITOR_SPEC.md` §7 (iframe bullet and its consequences, relative resources, raw HTML / CSP), §8 (live update: debounce, supersede, last good render), §8.1 (pipeline steps 1, 6, 7), §13.1 "IPC and Rust side"
- `dev/reference/mdv/header.html`, `dev/reference/mdv/mdv.css`, `dev/reference/mdv/github-markdown.css` (styles to load)

## Scope

- In:
  - Layout: fixed 50/50 split (editor left, preview right). Views and divider are step 06.
  - Preview page: `preview.html` entry served from the **app's own origin** (not `srcdoc`), loaded in an `<iframe>`; it loads `github-markdown.css` + `mdv.css` (bundled locally) and has an `<article class="markdown-body">` container.
  - Render path: frontend debounces (`150 ms` after last change, at most every `500 ms` while typing continuously), sends the full text to a Tauri command; Rust renders on a **dedicated thread** (not the main thread), newer requests supersede older ones (generation counter; only the latest result is applied). Response as **raw bytes** (`tauri::ipc::Response` / ArrayBuffer), decoded once in JS.
  - Apply: replace the article's `innerHTML` (the keyed diff is step 09). Keep scroll at the same pixel offset for now.
  - Render failure (panic caught with `catch_unwind`, or error) → keep the last good HTML, show a small error badge.
  - `pome-file://` custom protocol (§7): resolves relative image / media paths against the document's folder (window root comes later), only image / media MIME types, only files under that folder after canonicalizing (`..`, symlinks); everything else 403. SVG served as image. The formatter (or a JS pass) rewrites relative `src` to this scheme.
  - Strict CSP on the window and the iframe: `script-src` limited to the app's own bundles; images from `self`, `pome-file:`, and `https:` (remote images allowed by default, §7).
  - Key forwarding: the iframe catches `keydown` and forwards to the app (same-origin call into `window.parent`), so `Mod+S` works with the preview focused. The full dispatcher comes in 06; here a minimal hook is enough.
- Out: views / divider / focus (06), diff and scroll anchoring (09), mdv.js behavior (11+), highlight / math / mermaid (12–13), sync (16).

## Acceptance criteria

- [ ] Typing in a 2 000-line doc never stutters; the preview updates after the debounce and during long bursts at least every 500 ms.
- [ ] An old slow render never overwrites a newer one (test with an artificial delay).
- [ ] A relative image next to the file shows; `../../etc/passwd`-style paths and non-media files are refused (Rust unit tests on the path check).
- [ ] Raw `<script>` in the doc doesn't run (sanitizer + CSP).
- [ ] `Mod+S` works with focus in the preview.
- [ ] Rough timings logged to the console (render ms in Rust, apply ms in JS) for step 05.

## Notes and pitfalls

- Custom protocols differ per platform in Tauri 2 (`pome-file://localhost/…` on macOS / Linux vs `http://pome-file.localhost/…` on Windows): use Tauri's helper to build URLs, never hard-code.
- Same-origin: in dev the app is on the Vite server and in prod on Tauri's scheme; serving `preview.html` from the same place as `index.html` keeps it same-origin in both. Verify `iframe.contentDocument` is reachable in both dev and a release build.
- Use `register_asynchronous_uri_scheme_protocol` so file reads don't block.

## Finish

- Manual check list: live typing, image, raw HTML, a broken document, preview focus + `Mod+S`.
- Commit: `step 04: live preview`.
