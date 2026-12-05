//! File layer (EDITOR_SPEC §4.2, §4.4): encodings, safe save, watching,
//! crash backups. Plain Rust, no Tauri: the commands in `file_commands.rs`
//! are thin wrappers, so all of this is unit-tested on temp folders.

pub mod backup;
pub mod editorconfig;
pub mod encoding;
pub mod save;
pub mod watch;

use std::hash::{BuildHasher, BuildHasherDefault, DefaultHasher};

/// Identity of a file's content (own-save detection, backup keys). SipHash
/// with fixed keys: stable within and across runs.
pub fn content_hash(bytes: &[u8]) -> u64 {
    BuildHasherDefault::<DefaultHasher>::default().hash_one(bytes)
}
