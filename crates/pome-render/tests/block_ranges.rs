//! Top-level block line ranges of the render (step 32, Rich §14), written to
//! `tests/blocks/ranges.json` for the frontend test comparing them with the
//! editor's Lezer tree (`app/src/rich/block-ranges.test.ts`). The file must be
//! current: regenerate with `UPDATE_BLOCK_RANGES=1 cargo test -p pome-render
//! --test block_ranges` and review the diff.

use pome_render::{RenderOptions, render};
use std::fs;
use std::path::{Path, PathBuf};

/// Documents compared: the render corpus, the edge cases, the 2 000-line bench docs.
fn documents(root: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for dir in [
        "crates/pome-render/tests/corpus",
        "crates/pome-render/tests/blocks",
    ] {
        for e in fs::read_dir(root.join(dir)).unwrap() {
            let p = e.unwrap().path();
            if p.extension().is_some_and(|x| x == "md") {
                files.push(p);
            }
        }
    }
    files.push(root.join("bench/docs/mixed-2000.md"));
    files.push(root.join("bench/docs/rich-2000.md"));
    files.sort();
    files
}

/// `tag` or `tag.class` of a block's outer element.
fn name(html: &str) -> String {
    let tag: String = html[1..]
        .chars()
        .take_while(char::is_ascii_alphanumeric)
        .collect();
    let start = html.split('>').next().unwrap_or("");
    match start
        .split("class=\"")
        .nth(1)
        .and_then(|s| s.split('"').next())
    {
        Some(class) if !class.is_empty() => format!("{tag}.{}", class.split(' ').next().unwrap()),
        _ => tag,
    }
}

#[test]
fn block_ranges_file_is_current() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let mut out = serde_json::Map::new();
    for path in documents(&root) {
        let text = fs::read_to_string(&path).unwrap();
        let blocks: Vec<_> = render(&text, &RenderOptions::default())
            .blocks
            .iter()
            .map(|b| serde_json::json!([b.line, b.end, name(&b.html)]))
            .collect();
        let rel = path
            .strip_prefix(&root)
            .unwrap()
            .to_str()
            .unwrap()
            .to_owned();
        out.insert(rel, serde_json::Value::Array(blocks));
    }
    // One document per line: small diffs when a range changes.
    let mut json = String::from("{\n");
    let n = out.len();
    for (i, (k, v)) in out.iter().enumerate() {
        json.push_str(&format!(
            "  {}: {}{}\n",
            serde_json::json!(k),
            v,
            if i + 1 < n { "," } else { "" }
        ));
    }
    json.push_str("}\n");
    let file = root.join("crates/pome-render/tests/blocks/ranges.json");
    if std::env::var_os("UPDATE_BLOCK_RANGES").is_some() {
        fs::write(&file, &json).unwrap();
    } else {
        let current = fs::read_to_string(&file).unwrap_or_default();
        assert!(
            current == json,
            "tests/blocks/ranges.json is stale: UPDATE_BLOCK_RANGES=1 cargo test -p pome-render --test block_ranges"
        );
    }
}

/// The blocks the Rich view replaces with widgets (step 34, RICH_SPEC §5) are
/// top-level blocks with the source range of their construct, and no block
/// carries a script or an event handler (Rich inserts only these).
#[test]
fn rich_widget_blocks_have_their_source_ranges() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let corpus = root.join("crates/pome-render/tests/corpus");
    let ranges = |file: &str, tag: &str| -> Vec<(u32, u32)> {
        let text = fs::read_to_string(corpus.join(file)).unwrap();
        render(&text, &RenderOptions::default())
            .blocks
            .iter()
            .filter(|b| name(&b.html) == tag)
            .map(|b| (b.line, b.end))
            .collect()
    };
    // `$$` blocks and ```` ```math ```` fences: the fence lines included.
    assert_eq!(
        ranges("05-math.md", "div.math"),
        [(7, 9), (13, 15), (21, 25)]
    );
    assert_eq!(
        ranges("07-mermaid-code.md", "div.mermaid"),
        [(20, 23), (53, 55)]
    );
    assert_eq!(ranges("02-tables.md", "div.table").first(), Some(&(3, 6)));
    assert_eq!(
        ranges("10-front-matter-yaml.md", "details.front-matter"),
        [(1, 8)]
    );
    // An HTML block wrapping markdown: one element over the whole group.
    assert_eq!(ranges("13-details-html.md", "details"), [(3, 11)]);

    for e in fs::read_dir(&corpus).unwrap() {
        let p = e.unwrap().path();
        if p.extension().is_none_or(|x| x != "md") {
            continue;
        }
        for b in render(&fs::read_to_string(&p).unwrap(), &RenderOptions::default()).blocks {
            let html = b.html.to_ascii_lowercase();
            for bad in ["<script", "onerror", "onclick", "javascript:"] {
                assert!(!html.contains(bad), "{}: {bad} in {}", p.display(), b.html);
            }
        }
    }
}
