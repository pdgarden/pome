//! Git-tracked dot folders (spec §3.2): a dot-prefixed folder is hidden unless
//! git tracks a file somewhere below it (`.github/`, `.claude/`, …). Asked of
//! `git ls-files` once per repository and cached; the watcher refreshes a
//! repository's entry when its `.git/index` changes.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

#[derive(Default)]
struct Cache {
    /// Folder → the repository containing it (`None`: not in one).
    repo_of: HashMap<PathBuf, Option<PathBuf>>,
    /// Repository → the absolute paths of its tracked dot folders.
    dot_dirs: HashMap<PathBuf, Arc<HashSet<PathBuf>>>,
}

static CACHE: Mutex<Option<Cache>> = Mutex::new(None);

fn with_cache<T>(f: impl FnOnce(&mut Cache) -> T) -> T {
    f(super::lock(&CACHE).get_or_insert_with(Cache::default))
}

/// The repository (folder holding `.git`) containing `dir`, if any.
fn repo_of(cache: &mut Cache, dir: &Path) -> Option<PathBuf> {
    if let Some(r) = cache.repo_of.get(dir) {
        return r.clone();
    }
    let r = if dir.join(".git").exists() {
        Some(dir.to_path_buf())
    } else {
        dir.parent().and_then(|p| repo_of(cache, p))
    };
    cache.repo_of.insert(dir.to_path_buf(), r.clone());
    r
}

/// Every dot-prefixed folder of `repo` with a tracked file below it. Empty if
/// git is missing or fails (dot folders then stay hidden).
fn list_dot_dirs(repo: &Path) -> HashSet<PathBuf> {
    let mut out = HashSet::new();
    let Ok(o) = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["ls-files", "-z"])
        .output()
    else {
        return out;
    };
    if !o.status.success() {
        return out;
    }
    for file in o.stdout.split(|&b| b == 0) {
        let Ok(file) = std::str::from_utf8(file) else { continue };
        let segs: Vec<&str> = file.split('/').collect();
        let mut dir = repo.to_path_buf();
        // Folders only: the last segment is the file itself.
        for seg in segs.iter().take(segs.len().saturating_sub(1)) {
            dir.push(seg);
            if seg.starts_with('.') {
                out.insert(dir.clone());
            }
        }
    }
    out
}

fn dot_dirs(cache: &mut Cache, repo: &Path) -> Arc<HashSet<PathBuf>> {
    cache
        .dot_dirs
        .entry(repo.to_path_buf())
        .or_insert_with(|| Arc::new(list_dot_dirs(repo)))
        .clone()
}

/// `abs`, a dot-prefixed path, is a folder git tracks something below.
/// `.git` itself never is.
pub fn is_tracked_dot_dir(abs: &Path) -> bool {
    if abs.file_name().is_some_and(|n| n == ".git") {
        return false;
    }
    let Some(parent) = abs.parent() else { return false };
    with_cache(|c| {
        let Some(repo) = repo_of(c, parent) else { return false };
        dot_dirs(c, &repo).contains(abs)
    })
}

/// Re-reads `repo`'s tracked files; `true` if its tracked dot folders changed
/// (or it had not been read yet but has some).
pub fn refresh(repo: &Path) -> bool {
    let fresh = list_dot_dirs(repo);
    with_cache(|c| {
        c.repo_of.clear();
        let changed = c.dot_dirs.get(repo).map_or(!fresh.is_empty(), |old| **old != fresh);
        c.dot_dirs.insert(repo.to_path_buf(), Arc::new(fresh));
        changed
    })
}

#[cfg(test)]
pub mod testutil {
    use std::path::Path;
    use std::process::Command;

    /// `git init` + `git add` of `files` (relative) in `root`.
    pub fn git_track(root: &Path, files: &[&str]) {
        let git = |args: &[&str]| {
            let s = Command::new("git").arg("-C").arg(root).args(args).output().unwrap();
            assert!(s.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&s.stderr));
        };
        if !root.join(".git").exists() {
            git(&["init", "-q"]);
        }
        let mut add = vec!["add", "-f", "--"];
        add.extend_from_slice(files);
        git(&add);
    }
}

#[cfg(test)]
mod tests {
    use super::testutil::git_track;
    use super::*;
    use crate::finder::testutil::touch;

    #[test]
    fn tracked_dot_folders_only() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        for f in [".github/workflows/ci.md", ".github/.inner/x.md", ".venv/x.md", ".env"] {
            touch(&r, f);
        }
        git_track(&r, &[".github", ".env"]);
        assert!(is_tracked_dot_dir(&r.join(".github")));
        assert!(is_tracked_dot_dir(&r.join(".github/.inner")));
        assert!(!is_tracked_dot_dir(&r.join(".venv")));
        assert!(!is_tracked_dot_dir(&r.join(".env"))); // a file
        assert!(!is_tracked_dot_dir(&r.join(".git")));
        // Tracking a new dot folder is seen after a refresh.
        touch(&r, ".claude/notes.md");
        assert!(!is_tracked_dot_dir(&r.join(".claude")));
        assert!(!refresh(&r));
        git_track(&r, &[".claude"]);
        assert!(refresh(&r));
        assert!(is_tracked_dot_dir(&r.join(".claude")));
    }

    #[test]
    fn outside_a_repository_nothing_is_tracked() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        touch(&r, ".notes/a.md");
        assert!(!is_tracked_dot_dir(&r.join(".notes")));
    }
}
