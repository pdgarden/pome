//! Snapshot corpus (EDITOR_SPEC §8.1, §13.4): one snapshot per document of
//! `tests/corpus/`. Review changes with `cargo insta review`.

use pome_render::{RenderOptions, render};
use std::fs;
use std::path::Path;

fn snapshot_text(text: &str) -> String {
    let out = render(text, &RenderOptions::default());
    let mut meta = serde_json::to_value(&out).unwrap();
    meta.as_object_mut().unwrap().remove("html");
    format!(
        "{}\n----- metadata -----\n{}\n",
        out.html.trim(),
        serde_json::to_string_pretty(&meta).unwrap()
    )
}

#[test]
fn corpus_snapshots() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/corpus");
    let mut files: Vec<_> = fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|e| e == "md"))
        .collect();
    files.sort();
    assert!(files.len() >= 15, "corpus has {} documents", files.len());
    for path in files {
        let name = path.file_stem().unwrap().to_str().unwrap().to_owned();
        let text = fs::read_to_string(&path).unwrap();
        insta::with_settings!({ input_file => &path, prepend_module_to_snapshot => false }, {
            insta::assert_snapshot!(name, snapshot_text(&text));
        });
    }
}

/// The preview's block list (step 09) is the same document as `html`: blocks
/// put back with their positions, in order, separated by whitespace only.
#[test]
fn corpus_blocks_are_the_whole_html() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/corpus");
    for entry in fs::read_dir(&dir).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().is_none_or(|e| e != "md") {
            continue;
        }
        let out = render(
            &fs::read_to_string(&path).unwrap(),
            &RenderOptions::default(),
        );
        let mut rest = out.html.as_str();
        for b in &out.blocks {
            let whole = b.html_with_positions();
            rest = rest
                .trim_start()
                .strip_prefix(&whole)
                .unwrap_or_else(|| panic!("{}: block not in order: {whole}", path.display()));
        }
        assert!(
            rest.trim().is_empty(),
            "{}: left over {rest}",
            path.display()
        );
        let lines: Vec<_> = out.blocks.iter().map(|b| b.line).collect();
        assert!(lines.is_sorted(), "{}: {lines:?}", path.display());
    }
}
