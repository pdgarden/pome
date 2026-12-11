//! `cargo run -p pome-render --example visual_corpus -- out.json` writes the
//! render of every corpus document (`tests/corpus/*.md`) as one JSON object,
//! `{ "01-gfm-basics": { "text": "…", "blocks": […], "headings": […] }, … }`:
//! what the app sends the preview (and its text, for Rich), for the visual
//! baselines (`e2e/visual/`, steps 30, 36).
use std::collections::BTreeMap;
use std::path::Path;

fn main() {
    let out = std::env::args()
        .nth(1)
        .expect("usage: visual_corpus <out.json>");
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/corpus");
    let mut renders = BTreeMap::new();
    for entry in std::fs::read_dir(&dir).expect("read corpus") {
        let path = entry.expect("corpus entry").path();
        if path.extension().is_none_or(|e| e != "md") {
            continue;
        }
        let name = path
            .file_stem()
            .expect("name")
            .to_string_lossy()
            .into_owned();
        let text = std::fs::read_to_string(&path).expect("read document");
        let render = pome_render::render(&text, &pome_render::RenderOptions::default());
        renders.insert(
            name,
            serde_json::json!({ "text": text, "blocks": render.blocks, "headings": render.headings }),
        );
    }
    let json = serde_json::to_string(&renders).expect("json");
    std::fs::write(out, json).expect("write output");
}
