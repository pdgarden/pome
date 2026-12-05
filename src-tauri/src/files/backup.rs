//! Crash backups (EDITOR_SPEC §4.2): the text of a dirty buffer, written
//! ≤ 2 s after the last change to `<app data>/backups/<key>.json`, removed on
//! save or clean close. A backup still there at launch means pome didn't
//! close cleanly: its text is restored as a dirty buffer.

use super::save::write_file;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Backup {
    pub key: String,
    /// The document's file; `None` for an untitled buffer.
    pub path: Option<String>,
    /// Editor text (`\n` line endings).
    pub text: String,
    pub encoding: String,
    pub bom: bool,
    pub eol: String,
    /// Epoch ms.
    #[serde(default)]
    pub saved_at: u64,
}

/// The backups folder. Keys come from [`key_for_path`] / [`new_untitled_key`]
/// and are checked, so the frontend can't name a file elsewhere.
#[derive(Debug, Clone)]
pub struct Backups {
    dir: PathBuf,
}

/// `f-<hash of the path>`: one backup per file.
pub fn key_for_path(path: &str) -> String {
    format!("f-{:016x}", super::content_hash(path.as_bytes()))
}

/// `u-<time><random>` for an untitled buffer.
pub fn new_untitled_key() -> String {
    use std::hash::{BuildHasher, RandomState};
    let random = RandomState::new().hash_one(now_ms()) as u32;
    format!("u-{:x}{random:08x}", now_ms())
}

fn valid_key(key: &str) -> bool {
    (key.starts_with("f-") || key.starts_with("u-"))
        && (3..=40).contains(&key.len())
        && key[2..].bytes().all(|b| b.is_ascii_hexdigit())
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

fn bad_key(key: &str) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidInput,
        format!("bad backup key {key:?}"),
    )
}

impl Backups {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    fn file(&self, key: &str) -> io::Result<PathBuf> {
        if !valid_key(key) {
            return Err(bad_key(key));
        }
        Ok(self.dir.join(format!("{key}.json")))
    }

    /// Writes atomically; the folder is created on first use.
    pub fn write(&self, backup: &Backup) -> io::Result<()> {
        let file = self.file(&backup.key)?;
        fs::create_dir_all(&self.dir)?;
        let mut backup = backup.clone();
        backup.saved_at = now_ms();
        let json = serde_json::to_vec(&backup).map_err(io::Error::other)?;
        write_file(&file, &json).map(|_| ())
    }

    pub fn read(&self, key: &str) -> Option<Backup> {
        let bytes = fs::read(self.file(key).ok()?).ok()?;
        serde_json::from_slice(&bytes).ok()
    }

    /// Missing is fine.
    pub fn remove(&self, key: &str) -> io::Result<()> {
        match fs::remove_file(self.file(key)?) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }

    /// Backups of untitled buffers, oldest first (one tab each at launch).
    pub fn untitled(&self) -> Vec<Backup> {
        let Ok(dir) = fs::read_dir(&self.dir) else {
            return Vec::new();
        };
        let mut all: Vec<Backup> = dir
            .filter_map(Result::ok)
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                let key = name.strip_suffix(".json")?;
                key.starts_with("u-").then(|| self.read(key)).flatten()
            })
            .collect();
        all.sort_by_key(|b| b.saved_at);
        all
    }
}

/// Same text for the purpose of a restore: line endings ignored (the editor
/// normalizes them, §4.2).
pub fn same_text(a: &str, b: &str) -> bool {
    fn norm(s: &str) -> String {
        s.replace("\r\n", "\n").replace('\r', "\n")
    }
    if a == b {
        return true;
    }
    norm(a) == norm(b)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn backup(key: &str, text: &str) -> Backup {
        Backup {
            key: key.into(),
            path: None,
            text: text.into(),
            encoding: "UTF-8".into(),
            bom: false,
            eol: "\n".into(),
            saved_at: 0,
        }
    }

    #[test]
    fn write_read_remove() {
        let dir = tempfile::tempdir().unwrap();
        let b = Backups::new(dir.path().join("backups"));
        let key = key_for_path("/a/b.md");
        b.write(&backup(&key, "dirty")).unwrap();
        let read = b.read(&key).unwrap();
        assert_eq!(read.text, "dirty");
        assert!(read.saved_at > 0);
        b.remove(&key).unwrap();
        assert!(b.read(&key).is_none());
        b.remove(&key).unwrap();
    }

    #[test]
    fn keys_cannot_escape_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        let b = Backups::new(dir.path().to_path_buf());
        for key in ["../x", "f-../../etc", "x-00", "f-", "u-zz"] {
            assert!(b.write(&backup(key, "x")).is_err(), "{key}");
        }
        assert!(valid_key(&new_untitled_key()));
        assert!(valid_key(&key_for_path("/x")));
    }

    #[test]
    fn untitled_oldest_first() {
        let dir = tempfile::tempdir().unwrap();
        let b = Backups::new(dir.path().to_path_buf());
        b.write(&backup("u-01", "old")).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        b.write(&backup("u-02", "new")).unwrap();
        b.write(&backup(&key_for_path("/f.md"), "file")).unwrap();
        let texts: Vec<_> = b.untitled().into_iter().map(|b| b.text).collect();
        assert_eq!(texts, ["old", "new"]);
    }

    #[test]
    fn same_text_ignores_line_endings() {
        assert!(same_text("a\r\nb\r", "a\nb\n"));
        assert!(!same_text("a\nb", "a\nc"));
    }
}
