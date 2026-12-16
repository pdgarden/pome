//! Keeps the index current (spec §3.4): a recursive `notify` watcher on the
//! root, events debounced (~200 ms), then each changed path re-checked
//! against the ignore rules before touching the index.

use super::filter::{is_hidden, walk_builder};
use super::index::{SharedIndex, build, walk, write};
use super::paths::to_rel;
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

pub const DEBOUNCE: Duration = Duration::from_millis(200);
/// A burst never waits longer than this before being applied.
const MAX_WAIT: Duration = Duration::from_millis(1000);
/// More changed paths than this in one burst: rebuild instead.
const MAX_INCREMENTAL: usize = 2_000;

/// A file that changes what is visible: only `.ignore` (`.gitignore` is not
/// honoured, §3.2).
fn is_ignore_file(rel: &str) -> bool {
    super::paths::name_of(rel) == ".ignore"
}

/// A repository's `.git/index` (what git tracks changed): the repository's
/// root-relative path.
fn git_index_repo(rel: &str) -> Option<&str> {
    let git = rel.strip_suffix("/index").or((rel == "index").then_some(""))?;
    let repo = git.strip_suffix(".git")?;
    match repo {
        "" => Some(""),
        r => r.strip_suffix('/'),
    }
}

/// An event path worth looking at: under the root, not inside a hidden or
/// skipped folder (so `node_modules` builds don't flood), an ignore file, or
/// a repository's `.git/index`.
pub fn relevant(root: &Path, path: &Path) -> bool {
    let Some(rel) = to_rel(root, path) else {
        return false;
    };
    if let Some(repo) = git_index_repo(&rel) {
        return repo.is_empty() || !is_hidden(root, repo);
    }
    if is_ignore_file(&rel) {
        return !is_hidden(root, super::paths::parent_of(&rel));
    }
    !is_hidden(root, &rel)
}

#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    Unchanged,
    Changed,
    Rebuild,
}

/// The visible names of folders, read once per burst.
struct Lister<'a> {
    root: &'a Path,
    names: HashMap<PathBuf, HashSet<OsString>>,
}

impl Lister<'_> {
    /// `p` (and every folder above it) passes the ignore rules.
    fn visible(&mut self, p: &Path) -> bool {
        if p == self.root {
            return true;
        }
        let (Some(parent), Some(name)) = (p.parent(), p.file_name()) else {
            return false;
        };
        if !p.starts_with(self.root) || !self.visible(parent) {
            return false;
        }
        self.names
            .entry(parent.to_path_buf())
            .or_insert_with(|| {
                let mut b = walk_builder(parent);
                b.max_depth(Some(1));
                b.build()
                    .flatten()
                    .filter(|e| e.depth() == 1 && !e.path_is_symlink())
                    .map(|e| e.file_name().to_owned())
                    .collect()
            })
            .contains(name)
    }
}

/// Applies a burst of changed paths to the index.
pub fn apply(root: &Path, index: &SharedIndex, paths: &HashSet<PathBuf>) -> Outcome {
    if paths.len() > MAX_INCREMENTAL {
        return Outcome::Rebuild;
    }
    let mut lister = Lister {
        root,
        names: HashMap::new(),
    };
    let mut changed = false;
    for p in paths {
        let Some(rel) = to_rel(root, p) else { continue };
        if rel.is_empty() || is_ignore_file(&rel) {
            return Outcome::Rebuild;
        }
        if let Some(repo) = git_index_repo(&rel) {
            // Rebuild only if the tracked dot folders changed (§3.2).
            if super::tracked::refresh(&root.join(repo)) {
                return Outcome::Rebuild;
            }
            continue;
        }
        if is_hidden(root, &rel) {
            continue;
        }
        match fs::symlink_metadata(p) {
            Err(_) => changed |= write(index).remove_path(&rel) > 0,
            Ok(m) if m.is_dir() => {
                if lister.visible(p) {
                    // A new or moved-in folder: everything below it.
                    let mut found = Vec::new();
                    walk(root, p, |b| {
                        found.extend(b);
                        true
                    });
                    let mut i = write(index);
                    for f in found {
                        changed |= i.add_file(f);
                    }
                } else {
                    changed |= write(index).remove_path(&rel) > 0;
                }
            }
            Ok(m) if m.is_file() => {
                if lister.visible(p) {
                    changed |= write(index).add_file(rel);
                } else {
                    changed |= write(index).remove_file(&rel);
                }
            }
            Ok(_) => {}
        }
    }
    if changed {
        Outcome::Changed
    } else {
        Outcome::Unchanged
    }
}

/// Starts watching `root`; `on_change` runs after each update of the index.
pub fn start(
    root: PathBuf,
    index: SharedIndex,
    on_change: impl Fn() + Send + 'static,
) -> notify::Result<RecommendedWatcher> {
    let (tx, rx) = mpsc::channel::<Vec<PathBuf>>();
    let filter_root = root.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(ev) = res else { return };
        if ev.need_rescan() {
            let _ = tx.send(vec![filter_root.clone()]);
            return;
        }
        if matches!(ev.kind, EventKind::Access(_)) {
            return;
        }
        let paths: Vec<PathBuf> = ev
            .paths
            .into_iter()
            .filter(|p| relevant(&filter_root, p))
            .collect();
        if !paths.is_empty() {
            let _ = tx.send(paths);
        }
    })?;
    watcher.watch(&root, RecursiveMode::Recursive)?;
    std::thread::Builder::new()
        .name("finder-watch".into())
        .spawn(move || {
            while let Ok(first) = rx.recv() {
                let mut burst: HashSet<PathBuf> = first.into_iter().collect();
                let deadline = Instant::now() + MAX_WAIT;
                loop {
                    let wait = DEBOUNCE.min(deadline.saturating_duration_since(Instant::now()));
                    match rx.recv_timeout(wait) {
                        Ok(more) => burst.extend(more),
                        Err(RecvTimeoutError::Timeout) => break,
                        Err(RecvTimeoutError::Disconnected) => return,
                    }
                }
                match apply(&root, &index, &burst) {
                    Outcome::Unchanged => {}
                    Outcome::Changed => on_change(),
                    Outcome::Rebuild => {
                        build(&root, &index);
                        on_change();
                    }
                }
            }
        })
        .map_err(|e| notify::Error::generic(&e.to_string()))?;
    Ok(watcher)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::finder::index::read;
    use crate::finder::testutil::touch;
    use crate::finder::tracked::testutil::git_track;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn apply_respects_ignore_rules() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        fs::write(r.join(".ignore"), "out/\n").unwrap();
        fs::write(r.join(".gitignore"), "tmp/\n").unwrap();
        touch(&r, "a.md");
        let index = SharedIndex::default();
        build(&r, &index);
        touch(&r, "new/deep/x.md");
        touch(&r, "out/sub/y.md");
        touch(&r, "build/z.md");
        touch(&r, "tmp/notes.md");
        touch(&r, "b.md");
        let set: HashSet<PathBuf> = [
            r.join("new"),
            r.join("out/sub/y.md"),
            r.join("build/z.md"),
            r.join("tmp/notes.md"),
            r.join("b.md"),
        ]
        .into();
        assert_eq!(apply(&r, &index, &set), Outcome::Changed);
        {
            let i = read(&index);
            assert!(i.contains("new/deep/x.md"));
            assert!(i.contains("b.md"));
            assert!(i.contains("tmp/notes.md")); // gitignored, still visible
            assert!(!i.contains("out/sub/y.md"));
            assert!(!i.contains("build/z.md"));
        }
        fs::remove_dir_all(r.join("new")).unwrap();
        let set: HashSet<PathBuf> = [r.join("new")].into();
        assert_eq!(apply(&r, &index, &set), Outcome::Changed);
        assert!(!read(&index).contains("new/deep/x.md"));
        // A content change of a known file changes nothing.
        let set: HashSet<PathBuf> = [r.join("a.md")].into();
        assert_eq!(apply(&r, &index, &set), Outcome::Unchanged);
        let set: HashSet<PathBuf> = [r.join(".ignore")].into();
        assert_eq!(apply(&r, &index, &set), Outcome::Rebuild);
        let set: HashSet<PathBuf> = [r.join(".gitignore")].into();
        assert_eq!(apply(&r, &index, &set), Outcome::Unchanged);
    }

    #[test]
    fn git_index_paths() {
        assert_eq!(git_index_repo(".git/index"), Some(""));
        assert_eq!(git_index_repo("a/b/.git/index"), Some("a/b"));
        assert_eq!(git_index_repo("a/x.git/index"), None);
        assert_eq!(git_index_repo(".git/HEAD"), None);
        assert_eq!(git_index_repo("index"), None);
    }

    #[test]
    fn tracking_a_dot_folder_rebuilds() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        touch(&r, "a.md");
        touch(&r, ".claude/notes.md");
        git_track(&r, &["a.md"]);
        let index = SharedIndex::default();
        build(&r, &index);
        assert!(!read(&index).contains(".claude/notes.md"));
        let set: HashSet<PathBuf> = [r.join(".git/index")].into();
        assert_eq!(apply(&r, &index, &set), Outcome::Unchanged);
        git_track(&r, &[".claude"]);
        assert_eq!(apply(&r, &index, &set), Outcome::Rebuild);
        build(&r, &index);
        assert!(read(&index).contains(".claude/notes.md"));
        // A new untracked file in the tracked folder appears too.
        touch(&r, ".claude/later.md");
        let set: HashSet<PathBuf> = [r.join(".claude/later.md")].into();
        assert_eq!(apply(&r, &index, &set), Outcome::Changed);
        assert!(read(&index).contains(".claude/later.md"));
    }

    #[test]
    fn relevant_paths() {
        let r = Path::new("/r");
        assert!(relevant(r, Path::new("/r/a.md")));
        assert!(relevant(r, Path::new("/r/.ignore")));
        assert!(relevant(r, Path::new("/r/sub/.ignore")));
        assert!(!relevant(r, Path::new("/r/.gitignore")));
        assert!(!relevant(r, Path::new("/r/.venv/lib/x.md")));
        assert!(!relevant(r, Path::new("/r/pkg/__pycache__/x.txt")));
        assert!(!relevant(r, Path::new("/r/.git/HEAD")));
        assert!(relevant(r, Path::new("/r/.git/index")));
        assert!(relevant(r, Path::new("/r/sub/repo/.git/index")));
        assert!(!relevant(r, Path::new("/r/node_modules/p/.git/index")));
        assert!(!relevant(r, Path::new("/r/web/node_modules/x/a.md")));
        assert!(!relevant(r, Path::new("/elsewhere/a.md")));
    }

    #[test]
    fn a_new_file_appears_within_a_second_or_so() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        touch(&r, "a.md");
        let index = SharedIndex::default();
        build(&r, &index);
        let calls = Arc::new(AtomicUsize::new(0));
        let c = calls.clone();
        let _w = start(r.clone(), index.clone(), move || {
            c.fetch_add(1, Ordering::SeqCst);
        })
        .unwrap();
        // FSEvents may deliver the watch's own start late: settle first.
        std::thread::sleep(Duration::from_millis(300));
        let t0 = Instant::now();
        touch(&r, "later/new.md");
        while !read(&index).contains("later/new.md") {
            assert!(t0.elapsed() < Duration::from_secs(5), "not indexed");
            std::thread::sleep(Duration::from_millis(20));
        }
        println!("indexed after {:?}", t0.elapsed());
        assert!(calls.load(Ordering::SeqCst) >= 1);
    }
}
