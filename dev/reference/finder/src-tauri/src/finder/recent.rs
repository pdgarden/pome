//! Recently opened files of the workspace (spec §11):
//! `<app data>/recent/<sha256(root) first 16 hex>.json`.

use super::filter::is_markdown;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

/// Entries kept at most.
pub const MAX_ENTRIES: usize = 50;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RecentEntry {
    pub path: String,
    pub opened_at: i64,
}

#[derive(Serialize, Deserialize)]
struct Stored {
    root: String,
    entries: Vec<RecentEntry>,
}

#[derive(Debug, Default)]
pub struct Recent {
    /// `None`: not persisted (no app data folder).
    file: Option<PathBuf>,
    root: String,
    entries: Vec<RecentEntry>,
}

pub fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64)
}

impl Recent {
    pub fn storage_path(data_dir: &Path, root: &Path) -> PathBuf {
        let hash = Sha256::digest(root.to_string_lossy().as_bytes());
        let hex: String = hash.iter().take(8).map(|b| format!("{b:02x}")).collect();
        data_dir.join("recent").join(format!("{hex}.json"))
    }

    /// Loads the list of `root` from `file` (empty when missing or unreadable).
    pub fn load(file: Option<PathBuf>, root: &Path) -> Self {
        let root = root.to_string_lossy().into_owned();
        let entries = file
            .as_deref()
            .and_then(|f| fs::read(f).ok())
            .and_then(|b| serde_json::from_slice::<Stored>(&b).ok())
            .filter(|s| s.root == root)
            .map(|s| s.entries)
            .unwrap_or_default();
        Recent { file, root, entries }
    }

    /// `path` opened now: moved (or added) to the top.
    pub fn record(&mut self, path: &str, now: i64) {
        self.entries.retain(|e| e.path != path);
        self.entries.insert(
            0,
            RecentEntry {
                path: path.to_owned(),
                opened_at: now,
            },
        );
        self.entries.truncate(MAX_ENTRIES);
        self.save();
    }

    /// Recent mode (§5.1): files that still exist (the others are dropped
    /// from storage), markdown only unless `show_all`, without `exclude`.
    pub fn list(&mut self, root: &Path, exclude: Option<&str>, show_all: bool, limit: usize) -> Vec<String> {
        let before = self.entries.len();
        self.entries.retain(|e| root.join(&e.path).is_file());
        if self.entries.len() != before {
            self.save();
        }
        self.entries
            .iter()
            .filter(|e| Some(e.path.as_str()) != exclude && (show_all || is_markdown(&e.path)))
            .take(limit)
            .map(|e| e.path.clone())
            .collect()
    }

    /// Path → rank (0 = most recent), the search tie-breaker.
    pub fn ranks(&self) -> HashMap<String, usize> {
        self.entries
            .iter()
            .enumerate()
            .map(|(i, e)| (e.path.clone(), i))
            .collect()
    }

    /// Writes the list (temp file + rename); a failure is only logged.
    fn save(&self) {
        let Some(file) = &self.file else { return };
        let stored = Stored {
            root: self.root.clone(),
            entries: self.entries.clone(),
        };
        let res = (|| -> std::io::Result<()> {
            if let Some(dir) = file.parent() {
                fs::create_dir_all(dir)?;
            }
            let tmp = file.with_extension("json.tmp");
            fs::write(&tmp, serde_json::to_vec_pretty(&stored)?)?;
            fs::rename(&tmp, file)
        })();
        if let Err(e) = res {
            eprintln!("[finder] couldn't save the recent files: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::finder::testutil::touch;

    #[test]
    fn order_dedup_cap_and_round_trip() {
        let data = tempfile::tempdir().unwrap();
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        let file = Recent::storage_path(data.path(), &root);
        assert_eq!(file.file_name().unwrap().len(), 16 + ".json".len());
        let mut r = Recent::load(Some(file.clone()), &root);
        for i in 0..60 {
            let p = format!("n{i}.md");
            touch(&root, &p);
            r.record(&p, i);
        }
        touch(&root, "img.png");
        r.record("n5.md", 100);
        r.record("img.png", 101);
        let reloaded = Recent::load(Some(file.clone()), &root);
        assert_eq!(reloaded.entries.len(), MAX_ENTRIES);
        assert_eq!(reloaded.entries[0].path, "img.png");
        assert_eq!(reloaded.entries[1].path, "n5.md");
        assert_eq!(reloaded.entries.iter().filter(|e| e.path == "n5.md").count(), 1);
        // Markdown only, current file excluded, limit; missing files dropped.
        let mut r = reloaded;
        assert_eq!(r.list(&root, Some("n59.md"), false, 3), ["n5.md", "n58.md", "n57.md"]);
        assert_eq!(r.list(&root, None, true, 1), ["img.png"]);
        fs::remove_file(root.join("n5.md")).unwrap();
        r.list(&root, None, false, 20);
        let again = Recent::load(Some(file), &root);
        assert!(again.entries.iter().all(|e| e.path != "n5.md"));
        // Another root doesn't read this list.
        let other = Recent::load(Some(Recent::storage_path(data.path(), d.path().parent().unwrap())), &root);
        assert!(other.entries.is_empty());
    }
}
