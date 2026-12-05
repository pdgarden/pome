//! `cargo run -p pome-render --example render -- file.md` prints the render as JSON.
fn main() {
    let path = std::env::args().nth(1).expect("usage: render <file.md>");
    let text = std::fs::read_to_string(path).expect("read file");
    let out = pome_render::render(&text, &pome_render::RenderOptions::default());
    println!("{}", serde_json::to_string_pretty(&out).expect("json"));
}
