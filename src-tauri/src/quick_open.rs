//! Quick Open's file list (EDITOR_SPEC §4.3, §13.1): the markdown files under
//! a window's root, walked on a thread with the `ignore` crate (`.gitignore`,
//! `.ignore`, global excludes; hidden folders and `node_modules` skipped;
//! symlink loops reported by the walker and skipped), capped at
//! [`MAX_FILES`], streamed to the window in batches over a Tauri channel.
//!
//! The list is **cached per root** (one walk serves every window on that
//! root) and kept fresh by a recursive watcher on the root, created on the
//! first Quick Open there and dropped with the last window using the root. A
//! change marks the list stale: it is walked again on the next Quick Open, or
//! at once (debounced) while one is open, which then gets the new list.
//! Filtering happens in the frontend: a new query never restarts a walk.

use crate::logs;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};
use tauri::ipc::Channel;

/// Files listed at most (§4.3).
pub const MAX_FILES: usize = 50_000;
/// Markdown extensions (§4.2 open dialog, minus `.txt`: decision 24).
pub const EXTENSIONS: &[&str] = &["md", "markdown", "mdown", "mkd"];
/// Paths per channel message.
const BATCH: usize = 500;
/// The first batch goes out early, so the list shows quickly.
const FIRST_BATCH: usize = 100;
/// Watcher bursts (a checkout, a build) end within this delay.
const DEBOUNCE: Duration = Duration::from_millis(300);

/// A message of the stream (`quick-open.ts`).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(serde::Deserialize))]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Msg {
    /// Drop what was received: a new walk of the root follows.
    Reset,
    /// Paths relative to the root, `/`-separated.
    Files { files: Vec<String> },
    /// The walk is over; `truncated` = stopped at [`MAX_FILES`].
    Done { truncated: bool, count: usize },
}

/// A markdown file by its extension (case-insensitive).
pub fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| EXTENSIONS.iter().any(|x| x.eq_ignore_ascii_case(e)))
}

/// A folder name the walk never enters (hidden folders are skipped by the
/// walker itself).
fn skipped_dir(name: &str) -> bool {
    name == "node_modules"
}

/// Walks `root`: every markdown file's path relative to it, in batches to
/// `out` (which returns `false` to stop), until [`MAX_FILES`] or `cancel`.
/// Returns (count, truncated).
pub fn walk(
    root: &Path,
    cap: usize,
    cancel: &AtomicBool,
    mut out: impl FnMut(Vec<String>) -> bool,
) -> (usize, bool) {
    let walker = ignore::WalkBuilder::new(root)
        .hidden(true)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .ignore(true)
        // `.gitignore` also outside a git repository (a plain folder).
        .require_git(false)
        .parents(true)
        .follow_links(true)
        .sort_by_file_name(|a, b| a.cmp(b))
        .filter_entry(|e| {
            !(e.file_type().is_some_and(|t| t.is_dir())
                && e.file_name().to_str().is_some_and(skipped_dir))
        })
        .build();
    let mut batch = Vec::new();
    let mut count = 0;
    let mut first = true;
    for entry in walker {
        if cancel.load(Ordering::Relaxed) {
            return (count, false);
        }
        // Symlink loops, unreadable folders: skipped.
        let Ok(entry) = entry else { continue };
        if !entry.file_type().is_some_and(|t| t.is_file()) || !is_markdown(entry.path()) {
            continue;
        }
        let Some(rel) = relative(root, entry.path()) else {
            continue;
        };
        if count == cap {
            if !batch.is_empty() {
                out(batch);
            }
            return (count, true);
        }
        count += 1;
        batch.push(rel);
        if batch.len() >= if first { FIRST_BATCH } else { BATCH } {
            first = false;
            if !out(std::mem::take(&mut batch)) {
                return (count, false);
            }
        }
    }
    if !batch.is_empty() {
        out(batch);
    }
    (count, false)
}

/// `path` relative to `root`, `/`-separated.
fn relative(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let parts: Vec<&str> = rel
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => s.to_str(),
            _ => None,
        })
        .collect();
    (!parts.is_empty()).then(|| parts.join("/"))
}

/// A watcher event that can change the list: a markdown file, or something
/// that may be a folder (no extension), created, removed or renamed; never
/// inside a hidden folder or `node_modules`.
pub fn relevant(root: &Path, path: &Path, structural: bool) -> bool {
    let Ok(rel) = path.strip_prefix(root) else {
        return false;
    };
    let hidden = rel.components().any(|c| match c {
        Component::Normal(s) => s
            .to_str()
            .is_some_and(|s| s.starts_with('.') || skipped_dir(s)),
        _ => false,
    });
    if hidden {
        return false;
    }
    is_markdown(path) || (structural && (path.extension().is_none() || path.is_dir()))
}

/// The walk of one root.
#[derive(Default)]
struct Listing {
    files: Vec<String>,
    done: bool,
    truncated: bool,
    /// Changed on disk since the walk: walk again before serving.
    stale: bool,
    /// Bumped by each walk; a walk's batches only land in its own generation.
    generation: u64,
    cancel: Arc<AtomicBool>,
}

struct RootEntry {
    listing: Mutex<Listing>,
    /// Windows whose Quick Open is showing: they get the batches.
    open: Mutex<HashMap<String, Channel<Msg>>>,
    watcher: Mutex<Option<RecommendedWatcher>>,
}

impl RootEntry {
    fn listing(&self) -> MutexGuard<'_, Listing> {
        self.listing.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn open(&self) -> MutexGuard<'_, HashMap<String, Channel<Msg>>> {
        self.open.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn broadcast(&self, msg: &Msg) {
        self.open().retain(|_, ch| ch.send(msg.clone()).is_ok());
    }
}

#[derive(Default)]
struct Inner {
    roots: HashMap<PathBuf, Arc<RootEntry>>,
    /// Window label → its root (the root's entry lives while one uses it).
    users: HashMap<String, PathBuf>,
}

/// The cached lists, by root (Tauri-managed state).
#[derive(Default, Clone)]
pub struct FileIndex(Arc<Mutex<Inner>>);

impl FileIndex {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Quick Open shown in window `label` on `root`: what is known goes to
    /// `channel` now, the rest as it is walked (until `stop`).
    pub fn show(&self, label: &str, root: &Path, channel: Channel<Msg>) {
        let entry = self.entry_for(label, root);
        let mut l = entry.listing();
        if l.generation == 0 || l.stale {
            self.start_walk(root, &entry, &mut l);
            let _ = channel.send(Msg::Reset);
        } else {
            let _ = channel.send(Msg::Reset);
            for chunk in l.files.chunks(BATCH * 4) {
                let _ = channel.send(Msg::Files {
                    files: chunk.to_vec(),
                });
            }
            if l.done {
                let _ = channel.send(Msg::Done {
                    truncated: l.truncated,
                    count: l.files.len(),
                });
            }
        }
        // Registered under the listing lock: no batch is lost or sent twice.
        entry.open().insert(label.to_owned(), channel);
        drop(l);
        self.ensure_watcher(root, &entry);
    }

    /// Quick Open closed in window `label`.
    pub fn stop(&self, label: &str) {
        let root = self.lock().users.get(label).cloned();
        if let Some(e) = root.and_then(|r| self.lock().roots.get(&r).cloned()) {
            e.open().remove(label);
        }
    }

    /// Window `label` is gone, or uses another root now: an entry no window
    /// uses any more is dropped (walk cancelled, watcher stopped).
    pub fn release(&self, label: &str) {
        let mut i = self.lock();
        let Some(root) = i.users.remove(label) else {
            return;
        };
        if let Some(e) = i.roots.get(&root) {
            e.open().remove(label);
        }
        if !i.users.values().any(|r| *r == root)
            && let Some(e) = i.roots.remove(&root)
        {
            e.listing().cancel.store(true, Ordering::Relaxed);
            logs::info(&format!(
                "quick open: root released ({} left)",
                i.roots.len()
            ));
        }
    }

    fn entry_for(&self, label: &str, root: &Path) -> Arc<RootEntry> {
        let previous = self.lock().users.get(label).cloned();
        if previous.as_deref().is_some_and(|p| p != root) {
            self.release(label);
        }
        let mut i = self.lock();
        i.users.insert(label.to_owned(), root.to_path_buf());
        i.roots
            .entry(root.to_path_buf())
            .or_insert_with(|| {
                Arc::new(RootEntry {
                    listing: Mutex::new(Listing::default()),
                    open: Mutex::new(HashMap::new()),
                    watcher: Mutex::new(None),
                })
            })
            .clone()
    }

    /// Starts a walk (cancelling the previous one), with `l` locked.
    fn start_walk(&self, root: &Path, entry: &Arc<RootEntry>, l: &mut Listing) {
        l.cancel.store(true, Ordering::Relaxed);
        l.cancel = Arc::new(AtomicBool::new(false));
        l.generation += 1;
        l.files.clear();
        l.done = false;
        l.truncated = false;
        l.stale = false;
        let generation = l.generation;
        let cancel = l.cancel.clone();
        let entry = entry.clone();
        let root = root.to_path_buf();
        let spawned = std::thread::Builder::new()
            .name("pome-walk".into())
            .spawn(move || {
                let t0 = Instant::now();
                let mut first_ms = None;
                let (count, truncated) = walk(&root, MAX_FILES, &cancel, |batch| {
                    let mut l = entry.listing();
                    if l.generation != generation {
                        return false;
                    }
                    first_ms.get_or_insert_with(|| t0.elapsed().as_secs_f64() * 1000.0);
                    l.files.extend(batch.iter().cloned());
                    entry.broadcast(&Msg::Files { files: batch });
                    true
                });
                let mut l = entry.listing();
                if l.generation != generation || cancel.load(Ordering::Relaxed) {
                    return;
                }
                l.done = true;
                l.truncated = truncated;
                entry.broadcast(&Msg::Done { truncated, count });
                drop(l);
                crate::perf::log(&format!(
                    "quick open walk · {count} files{} · first batch {:.1} ms · done {:.1} ms",
                    if truncated { " (capped)" } else { "" },
                    first_ms.unwrap_or(0.0),
                    t0.elapsed().as_secs_f64() * 1000.0
                ));
            });
        if let Err(e) = spawned {
            logs::warn(&format!("quick open: can't start the walk: {e}"));
        }
    }

    /// The root's recursive watcher (FSEvents on macOS: one per root).
    fn ensure_watcher(&self, root: &Path, entry: &Arc<RootEntry>) {
        let mut w = entry.watcher.lock().unwrap_or_else(PoisonError::into_inner);
        if w.is_some() {
            return;
        }
        let (tx, rx) = mpsc::channel::<()>();
        let watch_root = root.to_path_buf();
        let watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
            let Ok(ev) = res else { return };
            use notify::EventKind;
            let structural = matches!(
                ev.kind,
                EventKind::Create(_)
                    | EventKind::Remove(_)
                    | EventKind::Modify(notify::event::ModifyKind::Name(_))
                    | EventKind::Any
                    | EventKind::Other
            );
            // A content change of a known file doesn't change the list.
            if !structural {
                return;
            }
            if ev.paths.iter().any(|p| relevant(&watch_root, p, true)) {
                let _ = tx.send(());
            }
        });
        let mut watcher = match watcher {
            Ok(x) => x,
            Err(e) => {
                logs::warn(&format!("quick open: no watcher: {e}"));
                return;
            }
        };
        if let Err(e) = watcher.watch(root, RecursiveMode::Recursive) {
            logs::warn(&format!("quick open: can't watch the root: {e}"));
            return;
        }
        *w = Some(watcher);
        let index = self.clone();
        let root = root.to_path_buf();
        let weak = Arc::downgrade(entry);
        let _ = std::thread::Builder::new()
            .name("pome-root-watch".into())
            .spawn(move || {
                while rx.recv().is_ok() {
                    loop {
                        match rx.recv_timeout(DEBOUNCE) {
                            Ok(()) => continue,
                            Err(RecvTimeoutError::Timeout) => break,
                            Err(RecvTimeoutError::Disconnected) => return,
                        }
                    }
                    let Some(entry) = weak.upgrade() else { return };
                    index.changed(&root, &entry);
                }
            });
    }

    /// Something changed under the root: walk again now if a Quick Open is
    /// showing (it gets the new list), else on the next one.
    fn changed(&self, root: &Path, entry: &Arc<RootEntry>) {
        let mut l = entry.listing();
        if entry.open().is_empty() {
            l.stale = true;
            return;
        }
        self.start_walk(root, entry, &mut l);
        entry.broadcast(&Msg::Reset);
    }

    #[cfg(test)]
    fn roots(&self) -> usize {
        self.lock().roots.len()
    }
}

/// `file.quickOpen` (§4.3): streams the window's root's markdown files to
/// `channel` (`Msg`), from the cache when it has them.
#[tauri::command]
pub fn quick_open_files(
    window: tauri::WebviewWindow,
    index: tauri::State<'_, FileIndex>,
    windows: tauri::State<'_, crate::windows::Windows>,
    channel: Channel<Msg>,
) -> Result<String, String> {
    let root = windows
        .root(window.label())
        .ok_or_else(|| "no root for this window".to_owned())?;
    index.show(window.label(), &root, channel);
    Ok(root.to_string_lossy().into_owned())
}

/// Quick Open closed: no more batches for this window.
#[tauri::command]
pub fn quick_open_stop(window: tauri::WebviewWindow, index: tauri::State<'_, FileIndex>) {
    index.stop(window.label());
}

/// "Open Other Folder…" (§4.3): the window's root becomes `root`.
#[tauri::command]
pub fn set_window_root(
    window: tauri::WebviewWindow,
    index: tauri::State<'_, FileIndex>,
    finder: tauri::State<'_, crate::finder::registry::Registry>,
    windows: tauri::State<'_, crate::windows::Windows>,
    root: String,
) -> Result<String, String> {
    let path = PathBuf::from(&root);
    if !path.is_dir() {
        return Err(format!("{root} isn't a folder"));
    }
    let path = path.canonicalize().unwrap_or(path);
    index.release(window.label());
    windows.set_root(window.label(), path.clone());
    finder.release(window.label());
    crate::window::emit_windows(tauri::Manager::app_handle(&window));
    logs::info(&format!("window root changed ({})", window.label()));
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn touch(root: &Path, rel: &str) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, "# x\n").unwrap();
    }

    fn list(root: &Path, cap: usize) -> (Vec<String>, bool) {
        let mut all = Vec::new();
        let (count, truncated) = walk(root, cap, &AtomicBool::new(false), |b| {
            all.extend(b);
            true
        });
        assert_eq!(count, all.len());
        all.sort();
        (all, truncated)
    }

    #[test]
    fn markdown_only_gitignore_hidden_node_modules() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        for f in [
            "README.md",
            "docs/a.markdown",
            "docs/B.MD",
            "docs/c.mdown",
            "docs/d.mkd",
            "notes.txt",
            "img.png",
            "build/out.md",
            "node_modules/pkg/README.md",
            ".hidden/x.md",
            "sub/.git/y.md",
            "sub/kept.md",
            "sub/gen.md",
            "local.md",
        ] {
            touch(r, f);
        }
        fs::write(r.join(".gitignore"), "build/\n").unwrap();
        fs::write(r.join("sub/.gitignore"), "gen.md\n").unwrap();
        fs::write(r.join(".ignore"), "local.md\n").unwrap();
        let (files, truncated) = list(r, MAX_FILES);
        assert!(!truncated);
        assert_eq!(
            files,
            [
                "README.md",
                "docs/B.MD",
                "docs/a.markdown",
                "docs/c.mdown",
                "docs/d.mkd",
                "sub/kept.md"
            ]
        );
    }

    #[test]
    fn cap_and_cancel() {
        let d = tempfile::tempdir().unwrap();
        for i in 0..30 {
            touch(d.path(), &format!("f{i:02}.md"));
        }
        let (files, truncated) = list(d.path(), 10);
        assert_eq!(files.len(), 10);
        assert!(truncated);
        let (files, truncated) = list(d.path(), 30);
        assert_eq!((files.len(), truncated), (30, false));
        let cancel = AtomicBool::new(true);
        let (n, _) = walk(d.path(), 100, &cancel, |_| true);
        assert_eq!(n, 0);
    }

    #[cfg(unix)]
    #[test]
    fn symlink_loop_is_safe() {
        let d = tempfile::tempdir().unwrap();
        touch(d.path(), "a/x.md");
        std::os::unix::fs::symlink(d.path(), d.path().join("a/loop")).unwrap();
        std::os::unix::fs::symlink(d.path().join("a"), d.path().join("link")).unwrap();
        let (files, _) = list(d.path(), MAX_FILES);
        // Each real file once per path that doesn't loop.
        assert!(files.contains(&"a/x.md".to_owned()));
        assert!(files.len() <= 3, "{files:?}");
    }

    #[test]
    fn relevant_events() {
        let r = Path::new("/r");
        assert!(relevant(r, Path::new("/r/a.md"), false));
        assert!(relevant(r, Path::new("/r/docs"), true));
        assert!(!relevant(r, Path::new("/r/docs"), false));
        assert!(!relevant(r, Path::new("/r/a.rs"), true));
        assert!(!relevant(r, Path::new("/r/.git/HEAD"), true));
        assert!(!relevant(r, Path::new("/r/node_modules/x/a.md"), true));
        assert!(!relevant(r, Path::new("/other/a.md"), true));
    }

    /// Collects a stream's messages until `Done` (or a timeout).
    fn collect(index: &FileIndex, label: &str, root: &Path) -> Vec<String> {
        let (tx, rx) = mpsc::channel::<Msg>();
        let ch = Channel::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(s) = body {
                let _ = tx.send(serde_json::from_str(&s).unwrap());
            }
            Ok(())
        });
        index.show(label, root, ch);
        let mut files = Vec::new();
        loop {
            match rx.recv_timeout(Duration::from_secs(10)).expect("stream") {
                Msg::Reset => files.clear(),
                Msg::Files { files: f } => files.extend(f),
                Msg::Done { .. } => break,
            }
        }
        index.stop(label);
        files.sort();
        files
    }

    #[test]
    fn cached_per_root_and_refreshed() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        touch(&root, "a.md");
        let index = FileIndex::default();
        assert_eq!(collect(&index, "w-1", &root), ["a.md"]);
        // Served from the cache to another window on the same root.
        assert_eq!(collect(&index, "w-2", &root), ["a.md"]);
        assert_eq!(index.roots(), 1);
        // Created / renamed / deleted: stale, walked again on the next open.
        touch(&root, "b.md");
        fs::rename(root.join("a.md"), root.join("c.md")).unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            let got = collect(&index, "w-1", &root);
            if got == ["b.md", "c.md"] {
                break;
            }
            assert!(Instant::now() < deadline, "not refreshed: {got:?}");
            std::thread::sleep(Duration::from_millis(100));
        }
        fs::remove_file(root.join("b.md")).unwrap();
        loop {
            let got = collect(&index, "w-1", &root);
            if got == ["c.md"] {
                break;
            }
            assert!(Instant::now() < deadline, "not refreshed: {got:?}");
            std::thread::sleep(Duration::from_millis(100));
        }
        index.release("w-1");
        assert_eq!(index.roots(), 1);
        index.release("w-2");
        assert_eq!(index.roots(), 0);
    }
}
