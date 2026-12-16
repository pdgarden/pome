//! The workspace index (spec §3): every non-ignored file under the root as a
//! relative path, plus, for the markdown-only folder rule (§3.3), how many
//! markdown files each folder holds somewhere below it.

use super::filter::{is_markdown, walk_builder};
use super::paths::to_rel;
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, PoisonError, RwLock, RwLockReadGuard, RwLockWriteGuard};

/// Files indexed at most (§3.2).
pub const MAX_FILES: usize = 200_000;
/// Paths added per write lock while walking.
const BATCH: usize = 2_000;

pub type SharedIndex = Arc<RwLock<Index>>;

pub fn read(index: &SharedIndex) -> RwLockReadGuard<'_, Index> {
    index.read().unwrap_or_else(PoisonError::into_inner)
}

pub fn write(index: &SharedIndex) -> RwLockWriteGuard<'_, Index> {
    index.write().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Debug, Clone)]
pub struct IndexedFile {
    pub path: String,
    pub is_markdown: bool,
}

#[derive(Debug, Default)]
pub struct Index {
    files: Vec<IndexedFile>,
    pos: HashMap<String, usize>,
    /// Folder → markdown files below it (only folders with at least one).
    md_dirs: HashMap<String, u32>,
    md_count: usize,
    pub truncated: bool,
    pub indexing: bool,
}

/// The ancestor folders of a relative path: `a/b/c.md` → `a`, `a/b`.
fn ancestors(path: &str) -> impl Iterator<Item = &str> {
    path.match_indices('/').map(move |(i, _)| &path[..i])
}

impl Index {
    pub fn files(&self) -> &[IndexedFile] {
        &self.files
    }

    pub fn len(&self) -> usize {
        self.files.len()
    }

    pub fn is_empty(&self) -> bool {
        self.files.is_empty()
    }

    pub fn markdown_count(&self) -> usize {
        self.md_count
    }

    pub fn contains(&self, path: &str) -> bool {
        self.pos.contains_key(path)
    }

    /// §3.3: the root, or a folder with a markdown file somewhere below it.
    pub fn has_markdown_below(&self, dir: &str) -> bool {
        dir.is_empty() || self.md_dirs.contains_key(dir)
    }

    /// Markdown files somewhere below `dir` (the root: all of them).
    pub fn markdown_below(&self, dir: &str) -> u32 {
        if dir.is_empty() {
            self.md_count as u32
        } else {
            self.md_dirs.get(dir).copied().unwrap_or(0)
        }
    }

    /// Adds a file; `false` if it was already there or the cap is reached
    /// (which marks the index truncated).
    pub fn add_file(&mut self, path: String) -> bool {
        if self.pos.contains_key(&path) {
            return false;
        }
        if self.files.len() >= MAX_FILES {
            self.truncated = true;
            return false;
        }
        let md = is_markdown(&path);
        if md {
            self.md_count += 1;
            for a in ancestors(&path) {
                *self.md_dirs.entry(a.to_owned()).or_default() += 1;
            }
        }
        self.pos.insert(path.clone(), self.files.len());
        self.files.push(IndexedFile {
            path,
            is_markdown: md,
        });
        true
    }

    /// Removes one file; `false` if it wasn't indexed.
    pub fn remove_file(&mut self, path: &str) -> bool {
        let Some(i) = self.pos.remove(path) else {
            return false;
        };
        let f = self.files.swap_remove(i);
        if let Some(moved) = self.files.get(i) {
            self.pos.insert(moved.path.clone(), i);
        }
        if f.is_markdown {
            self.md_count -= 1;
            for a in ancestors(&f.path) {
                if let Some(c) = self.md_dirs.get_mut(a) {
                    *c -= 1;
                    if *c == 0 {
                        self.md_dirs.remove(a);
                    }
                }
            }
        }
        true
    }

    /// Removes a file, or a folder and every file below it; the count removed.
    pub fn remove_path(&mut self, path: &str) -> usize {
        if self.remove_file(path) {
            return 1;
        }
        let prefix = format!("{path}/");
        let doomed: Vec<String> = self
            .files
            .iter()
            .filter(|f| f.path.starts_with(&prefix))
            .map(|f| f.path.clone())
            .collect();
        for p in &doomed {
            self.remove_file(p);
        }
        doomed.len()
    }

    pub fn clear(&mut self) {
        *self = Index {
            indexing: self.indexing,
            ..Index::default()
        };
    }
}

/// Walks `dir` (under `root`): every visible file's root-relative path, in
/// batches to `out`, which returns `false` to stop.
pub fn walk(root: &Path, dir: &Path, mut out: impl FnMut(Vec<String>) -> bool) {
    let mut batch = Vec::with_capacity(BATCH);
    for entry in walk_builder(dir).build() {
        // Unreadable folders: skipped.
        let Ok(entry) = entry else { continue };
        if !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        let Some(rel) = to_rel(root, entry.path()) else {
            continue;
        };
        batch.push(rel);
        if batch.len() >= BATCH && !out(std::mem::take(&mut batch)) {
            return;
        }
    }
    if !batch.is_empty() {
        out(batch);
    }
}

/// (Re)builds the index of `root`, filling it batch by batch so searches see
/// what is indexed so far (§3.4). Returns (files, truncated).
pub fn build(root: &Path, index: &SharedIndex) -> (usize, bool) {
    {
        let mut i = write(index);
        i.indexing = true;
        i.clear();
    }
    walk(root, root, |batch| {
        let mut i = write(index);
        for p in batch {
            i.add_file(p);
        }
        !i.truncated
    });
    let mut i = write(index);
    i.indexing = false;
    (i.len(), i.truncated)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::finder::testutil::touch;
    use crate::finder::tracked::testutil::git_track;
    use std::fs;

    fn sorted(index: &SharedIndex) -> Vec<String> {
        let mut v: Vec<String> = read(index).files().iter().map(|f| f.path.clone()).collect();
        v.sort();
        v
    }

    #[test]
    fn skips_hidden_ignored_and_generated_but_not_gitignored() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        for f in [
            "README.md",
            "notes/projects/tauri-editor.md",
            "notes/img.png",
            "images/a.png",
            ".git/HEAD",
            ".hidden/x.md",
            ".venv/lib/README.md",
            "build/out.md",
            "node_modules/pkg/README.md",
            "pkg/__pycache__/x.txt",
            "target/doc/y.md",
            "sub/gen.md",
            "sub/kept.md",
            "tmp/plan.md",
            "drafts/x.md",
        ] {
            touch(&r, f);
        }
        // `.gitignore` is not honoured, `.ignore` is (§3.2).
        fs::write(r.join(".gitignore"), "tmp/\n").unwrap();
        fs::write(r.join("sub/.gitignore"), "gen.md\n").unwrap();
        fs::write(r.join(".ignore"), "drafts/\n").unwrap();
        let index = SharedIndex::default();
        let (n, truncated) = build(&r, &index);
        assert_eq!((n, truncated), (7, false));
        assert_eq!(
            sorted(&index),
            [
                "README.md",
                "images/a.png",
                "notes/img.png",
                "notes/projects/tauri-editor.md",
                "sub/gen.md",
                "sub/kept.md",
                "tmp/plan.md"
            ]
        );
        let i = read(&index);
        assert!(!i.indexing);
        assert_eq!(i.markdown_count(), 5);
        assert!(i.has_markdown_below(""));
        assert!(i.has_markdown_below("notes"));
        assert!(i.has_markdown_below("notes/projects"));
        assert!(i.has_markdown_below("sub"));
        assert!(!i.has_markdown_below("images"));
        assert!(i.has_markdown_below("tmp"));
        assert!(!i.has_markdown_below("build"));
        assert!(!i.has_markdown_below("drafts"));
    }

    #[test]
    fn indexes_git_tracked_dot_folders() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        for f in [
            "README.md",
            ".github/workflows/ci.md",
            ".github/untracked.md",
            ".claude/agents/a.md",
            ".venv/lib/README.md",
            ".notes.md",
        ] {
            touch(&r, f);
        }
        git_track(&r, &["README.md", ".github/workflows", ".claude", ".notes.md"]);
        let index = SharedIndex::default();
        build(&r, &index);
        assert_eq!(
            sorted(&index),
            [
                ".claude/agents/a.md",
                ".github/untracked.md",
                ".github/workflows/ci.md",
                "README.md"
            ]
        );
    }

    #[test]
    fn incremental_updates_keep_md_dirs() {
        let mut i = Index::default();
        assert!(i.add_file("a/b/x.md".into()));
        assert!(!i.add_file("a/b/x.md".into()));
        assert!(i.add_file("a/y.md".into()));
        assert!(i.add_file("c/z.png".into()));
        assert!(i.has_markdown_below("a/b"));
        assert!(!i.has_markdown_below("c"));
        assert!(i.remove_file("a/b/x.md"));
        assert!(!i.has_markdown_below("a/b"));
        assert!(i.has_markdown_below("a"));
        assert!(i.contains("c/z.png"), "position map fixed after swap_remove");
        assert_eq!(i.remove_path("a"), 1);
        assert!(!i.has_markdown_below("a"));
        assert_eq!(i.len(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_are_not_followed() {
        let outside = tempfile::tempdir().unwrap();
        touch(outside.path(), "secret.md");
        let d = tempfile::tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        touch(&r, "a.md");
        std::os::unix::fs::symlink(outside.path(), r.join("out")).unwrap();
        std::os::unix::fs::symlink(r.join("a.md"), r.join("alias.md")).unwrap();
        let index = SharedIndex::default();
        build(&r, &index);
        assert_eq!(sorted(&index), ["a.md"]);
    }
}
