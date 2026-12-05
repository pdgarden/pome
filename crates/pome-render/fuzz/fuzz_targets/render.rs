//! `cargo +nightly fuzz run render` (from `crates/pome-render`): `render()`
//! must never panic, whatever the input.
#![no_main]

use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    if let Ok(text) = std::str::from_utf8(data) {
        let _ = pome_render::render(text, &pome_render::RenderOptions::default());
    }
});
