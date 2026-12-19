//! Dot folders tracked by git (FINDER_SPEC §5, `finder.showTrackedDotFolders`):
//! a dot folder is listed when git tracks a file somewhere below it
//! (`.github/`, `.claude/`). Asked of `git ls-files` once per repository; read
//! again when its `.git/index` changes. Used only with the setting on.
//!
//! One cache per root, not per process: each root must see the change itself
//! to know its index is out of date.

use super::lock;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::SystemTime;

struct Repo {
    /// Absolute paths of the dot folders with a tracked file below.
    dot_dirs: HashSet<PathBuf>,
    /// Modification time of the git index when read.
    read_at: Option<SystemTime>,
}

#[derive(Default)]
struct Cache {
    /// Folder → the repository containing it (`None`: not in one).
    repo_of: HashMap<PathBuf, Option<PathBuf>>,
    repos: HashMap<PathBuf, Repo>,
}

#[derive(Default)]
pub struct Tracked(Mutex<Cache>);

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

/// The git index of `repo`; a worktree's `.git` is a file naming its folder.
fn index_file(repo: &Path) -> PathBuf {
    let git = repo.join(".git");
    match std::fs::read_to_string(&git) {
        Ok(s) if s.starts_with("gitdir:") => repo.join(s["gitdir:".len()..].trim()).join("index"),
        _ => git.join("index"),
    }
}

fn index_time(repo: &Path) -> Option<SystemTime> {
    std::fs::metadata(index_file(repo)).ok()?.modified().ok()
}

/// No git, or an error: no dot folder.
fn read_repo(repo: &Path) -> Repo {
    let read_at = index_time(repo);
    let mut dot_dirs = HashSet::new();
    let out = Command::new("git")
        // The repository's own configuration must not run anything.
        .args(["-c", "core.fsmonitor=false", "-C"])
        .arg(repo)
        .args(["ls-files", "-z"])
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .stdin(std::process::Stdio::null())
        .output();
    let stdout = match out {
        Ok(o) if o.status.success() => o.stdout,
        _ => Vec::new(),
    };
    for file in stdout.split(|&b| b == 0) {
        let Ok(file) = std::str::from_utf8(file) else {
            continue;
        };
        // Folders only: the last segment is the file itself.
        let Some((folders, _)) = file.rsplit_once('/') else {
            continue;
        };
        if !folders.starts_with('.') && !folders.contains("/.") {
            continue;
        }
        let mut dir = repo.to_path_buf();
        for seg in folders.split('/') {
            dir.push(seg);
            if seg.starts_with('.') {
                dot_dirs.insert(dir.clone());
            }
        }
    }
    Repo { dot_dirs, read_at }
}

impl Tracked {
    /// `abs`, a dot folder, has a tracked file below it. `.git` never does.
    pub fn is_tracked_dot_dir(&self, abs: &Path) -> bool {
        if abs.file_name().is_some_and(|n| n == ".git") {
            return false;
        }
        let Some(parent) = abs.parent() else {
            return false;
        };
        let mut c = lock(&self.0);
        let Some(repo) = repo_of(&mut c, parent) else {
            return false;
        };
        c.repos
            .entry(repo)
            .or_insert_with_key(|r| read_repo(r))
            .dot_dirs
            .contains(abs)
    }

    /// Reads `repo` again; `true` if its dot folders changed.
    pub fn refresh(&self, repo: &Path) -> bool {
        let fresh = read_repo(repo);
        let mut c = lock(&self.0);
        // A new repository may have appeared.
        c.repo_of.clear();
        let changed = c.repos.get(repo).map_or(!fresh.dot_dirs.is_empty(), |old| {
            old.dot_dirs != fresh.dot_dirs
        });
        c.repos.insert(repo.to_path_buf(), fresh);
        changed
    }

    /// Repositories whose git index changed and that the watcher on `root`
    /// can't see: one around the root, or a worktree.
    pub fn changed_unwatched(&self, root: &Path) -> Vec<PathBuf> {
        lock(&self.0)
            .repos
            .iter()
            .filter(|(repo, _)| !repo.starts_with(root) || repo.join(".git").is_file())
            .filter(|(repo, r)| index_time(repo) != r.read_at)
            .map(|(repo, _)| repo.clone())
            .collect()
    }
}

#[cfg(test)]
pub mod testutil {
    use std::path::Path;
    use std::process::Command;

    /// `git init` (once) and `git add` of `files` (relative) in `root`.
    pub fn git_track(root: &Path, files: &[&str]) {
        let git = |args: &[&str]| {
            let s = Command::new("git")
                .arg("-C")
                .arg(root)
                .args(args)
                .output()
                .unwrap();
            assert!(
                s.status.success(),
                "git {args:?}: {}",
                String::from_utf8_lossy(&s.stderr)
            );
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
    use crate::finder::testutil::{root, touch};

    #[test]
    fn tracked_dot_folders_only() {
        let (_d, r) = root(&[
            ".github/workflows/ci.md",
            ".github/.inner/x.md",
            "sub/.deep/x.md",
            ".venv/x.md",
            ".env",
        ]);
        git_track(&r, &[".github", ".env", "sub"]);
        let t = Tracked::default();
        assert!(t.is_tracked_dot_dir(&r.join(".github")));
        assert!(t.is_tracked_dot_dir(&r.join(".github/.inner")));
        assert!(t.is_tracked_dot_dir(&r.join("sub/.deep")));
        assert!(!t.is_tracked_dot_dir(&r.join(".venv")));
        assert!(!t.is_tracked_dot_dir(&r.join(".env")), "a file");
        assert!(!t.is_tracked_dot_dir(&r.join(".git")));
        // Tracking a new dot folder is seen after a refresh, by each root.
        let other = Tracked::default();
        assert!(other.is_tracked_dot_dir(&r.join(".github")));
        touch(&r, ".claude/notes.md");
        assert!(!t.is_tracked_dot_dir(&r.join(".claude")));
        assert!(!t.refresh(&r));
        git_track(&r, &[".claude"]);
        assert!(t.refresh(&r));
        assert!(t.is_tracked_dot_dir(&r.join(".claude")));
        assert!(other.refresh(&r));
    }

    #[test]
    fn outside_a_repository_nothing_is_tracked() {
        let (_d, r) = root(&[".notes/a.md"]);
        assert!(!Tracked::default().is_tracked_dot_dir(&r.join(".notes")));
    }

    #[test]
    fn a_repository_around_the_root_is_checked_by_time() {
        let (_d, r) = root(&["sub/.github/a.md", "sub/.claude/b.md"]);
        git_track(&r, &["sub/.github"]);
        let sub = r.join("sub");
        let t = Tracked::default();
        assert!(t.is_tracked_dot_dir(&sub.join(".github")));
        assert!(t.changed_unwatched(&sub).is_empty());
        std::thread::sleep(std::time::Duration::from_millis(20));
        git_track(&r, &["sub/.claude"]);
        assert_eq!(t.changed_unwatched(&sub), std::slice::from_ref(&r));
        assert!(t.changed_unwatched(&r).is_empty(), "the watcher sees it");
        assert!(t.refresh(&r));
        assert!(t.changed_unwatched(&sub).is_empty());
    }
}
