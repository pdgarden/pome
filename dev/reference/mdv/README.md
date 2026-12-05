# mdv — preview reference

`mdv` is the markdown viewer pome's preview is ported from (`dev/spec/EDITOR_SPEC.md` §7): `mdv.js`, `mdv.css`, `header.html`, `github-markdown.css` and its `RENDERING_SPEC.md`.
It is the behavior reference for the port: **don't edit these files**. Ported code lives in `app/preview/`. Nothing here is bundled into the app.

`RENDERING_SPEC.md` here is mdv's original. pome's copy (`dev/spec/RENDERING_SPEC.md`) wins (it already differs in §20: the preview is an `iframe`).

`github-markdown.css` comes from [github-markdown-css](https://github.com/sindresorhus/github-markdown-css) by Sindre Sorhus, MIT.
