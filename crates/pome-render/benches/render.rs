//! Whole-pipeline render benchmark (EDITOR_SPEC §13: preview update of a
//! 2 000-line document < 50 ms; the render itself should take a few ms).

use criterion::{Criterion, criterion_group, criterion_main};
use pome_render::{RenderOptions, render};
use std::hint::black_box;

/// A mixed document of exactly `lines` lines: front matter, headings,
/// paragraphs with inline markup, lists, tasks, tables, code, quotes, alerts,
/// math, footnotes and raw HTML.
pub fn mixed_document(lines: usize) -> String {
    let mut out = vec![
        "---".to_owned(),
        "title: Benchmark".to_owned(),
        "tags: [a, b]".to_owned(),
        "---".to_owned(),
    ];
    let mut section = 0;
    while out.len() < lines {
        section += 1;
        let s = section;
        let chunk = format!(
            "## Section {s}

Paragraph {s} with *emphasis*, **strong**, `code`, a [link](https://example.com/{s}),
an autolink https://example.org, math $x_{s}^2$ and a note[^n{s}] :tada:.
Second line of the paragraph with ~~strike~~ and more words to make it longer.

- item one
- item two with `code`
  - nested item
- [ ] task
- [x] done task

| Name | Value | Notes |
|:-----|------:|-------|
| a{s} | {s} | first |
| b{s} | {v} | second |

```rust
fn section_{s}() -> u32 {{
    let x = {s};
    x * 2
}}
```

> [!NOTE]
> An alert in section {s}.

> A plain quote.

<details>
<summary>Details {s}</summary>

Hidden *markdown* content.

</details>

[^n{s}]: Footnote {s}.
",
            v = s * 2
        );
        out.extend(chunk.lines().map(str::to_owned));
    }
    out.truncate(lines);
    out.join("\n") + "\n"
}

fn bench_render(c: &mut Criterion) {
    let text = mixed_document(2000);
    assert_eq!(text.lines().count(), 2000);
    let opts = RenderOptions::default();
    c.bench_function("render_2000_lines", |b| {
        b.iter(|| render(black_box(&text), &opts))
    });
}

criterion_group!(benches, bench_render);
criterion_main!(benches);
