//! App state (EDITOR_SPEC §11): not user-edited, `<app data>/state.json`.
//! Window geometry, layout (split ratio…), recent files (30) and, per file,
//! an LRU of 500 entries (view, selections, scroll, folds, preview scroll)
//! whose content belongs to the frontend (`file-state.ts`), and per root
//! folder the tabs its window had when it closed (`pome dir/`, §3).
//!
//! A write re-reads the file and applies only what this process changed
//! since its last write (merge on write). With single instance (step 23) one
//! process owns the file, but a dev build or a second instance name
//! (`POME_INSTANCE`) may share it: kept, it costs nothing.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

pub const FILE_NAME: &str = "state.json";
pub const MAX_FILES: usize = 500;
pub const MAX_RECENT: usize = 30;
/// Palette commands used most recently (EDITOR_SPEC §10).
pub const MAX_RECENT_COMMANDS: usize = 20;
/// Recently closed tabs (EDITOR_SPEC §11), for open recent (step 24).
pub const MAX_CLOSED_TABS: usize = 20;
/// Search history shared by the editor and preview finds (EDITOR_SPEC §5.5).
pub const MAX_FIND_HISTORY: usize = 50;
/// Root folders whose last tabs are remembered (EDITOR_SPEC §3, §11).
pub const MAX_FOLDERS: usize = 50;
/// Past finder queries per root, and roots that have some (FINDER_SPEC §9.2).
pub const MAX_FINDER_QUERIES: usize = 200;
pub const MAX_FINDER_ROOTS: usize = 50;
/// Writes are grouped: window moves and scrolls come in bursts.
const WRITE_DELAY: Duration = Duration::from_millis(500);

/// Window position and size in logical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Geometry {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FileEntry {
    pub path: String,
    pub state: Value,
}

/// The file tabs a window rooted at `root` had when it closed (§3).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FolderTabs {
    pub root: String,
    /// Paths, in tab order.
    pub tabs: Vec<String>,
    /// The active tab's path, if it was one of `tabs`.
    #[serde(default)]
    pub active: Option<String>,
}

/// What was typed in the finder to open files under `root`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FinderQueries {
    pub root: String,
    /// Most recent first (file names: never logged).
    pub queries: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct State {
    pub window: Option<Geometry>,
    /// The last used window was maximized (§4.1): new windows open maximized.
    pub window_maximized: bool,
    /// Split ratio, orientation, sides (`layout.ts`), frontend-owned.
    pub layout: Option<Value>,
    /// Most recent first.
    pub recent: Vec<String>,
    /// Most recently used first.
    pub files: Vec<FileEntry>,
    /// Command ids run from the palette, most recent first (never arguments).
    pub recent_commands: Vec<String>,
    /// Find queries, most recent first (document content: never logged).
    pub find_history: Vec<String>,
    /// UI zoom factor (§13.5), app-wide.
    pub zoom: Option<f64>,
    /// Paths of recently closed tabs, most recent first.
    pub closed_tabs: Vec<String>,
    /// Last tabs per root folder, most recently closed first.
    pub folders: Vec<FolderTabs>,
    /// Past finder queries, the root used last first.
    pub finder_queries: Vec<FinderQueries>,
}

/// Moves `item` to the front of `list`, removing an equal one, keeping `max`.
fn push_front<T>(list: &mut Vec<T>, item: T, max: usize, same: impl Fn(&T, &T) -> bool) {
    list.retain(|x| !same(x, &item));
    list.insert(0, item);
    list.truncate(max);
}

impl State {
    pub fn parse(bytes: &[u8]) -> Result<Self, String> {
        serde_json::from_slice(bytes).map_err(|e| e.to_string())
    }

    pub fn file(&self, path: &str) -> Option<&Value> {
        self.files.iter().find(|f| f.path == path).map(|f| &f.state)
    }

    /// Records a file's state as the most recently used (LRU of 500).
    pub fn touch_file(&mut self, path: &str, state: Value) {
        let entry = FileEntry {
            path: path.to_owned(),
            state,
        };
        push_front(&mut self.files, entry, MAX_FILES, |a, b| a.path == b.path);
    }

    pub fn folder(&self, root: &str) -> Option<&FolderTabs> {
        self.folders.iter().find(|f| f.root == root)
    }

    pub fn set_folder(&mut self, f: FolderTabs) {
        push_front(&mut self.folders, f, MAX_FOLDERS, |a, b| a.root == b.root);
    }

    pub fn add_recent(&mut self, path: &str) {
        push_front(&mut self.recent, path.to_owned(), MAX_RECENT, |a, b| a == b);
    }

    pub fn add_closed_tab(&mut self, path: &str) {
        push_front(
            &mut self.closed_tabs,
            path.to_owned(),
            MAX_CLOSED_TABS,
            |a, b| a == b,
        );
    }

    pub fn add_recent_command(&mut self, id: &str) {
        push_front(
            &mut self.recent_commands,
            id.to_owned(),
            MAX_RECENT_COMMANDS,
            |a, b| a == b,
        );
    }

    pub fn add_finder_query(&mut self, root: &str, query: &str) {
        let at = self.finder_queries.iter().position(|f| f.root == root);
        let mut queries = at.map_or_else(Vec::new, |i| self.finder_queries.remove(i).queries);
        push_front(
            &mut queries,
            query.to_owned(),
            MAX_FINDER_QUERIES,
            |a, b| a == b,
        );
        let root = root.to_owned();
        self.finder_queries
            .insert(0, FinderQueries { root, queries });
        self.finder_queries.truncate(MAX_FINDER_ROOTS);
    }

    /// "Clear Recently Opened" (§4.2).
    fn clear_recent(&mut self) {
        self.recent.clear();
        self.folders.clear();
        self.finder_queries.clear();
    }

    pub fn add_find_query(&mut self, query: &str) {
        if query.is_empty() {
            return;
        }
        push_front(
            &mut self.find_history,
            query.to_owned(),
            MAX_FIND_HISTORY,
            |a, b| a == b,
        );
    }
}

/// What this process changed since its last write, in order.
#[derive(Debug, Clone, Default)]
struct Changes {
    window: Option<Geometry>,
    window_maximized: Option<bool>,
    layout: Option<Value>,
    zoom: Option<f64>,
    /// "Clear Recently Opened": the lists on disk are emptied before `recent`,
    /// `folders` and `finder_queries`.
    clear_recent: bool,
    recent: Vec<String>,
    files: Vec<(String, Value)>,
    recent_commands: Vec<String>,
    find_history: Vec<String>,
    closed_tabs: Vec<String>,
    folders: Vec<FolderTabs>,
    /// (root, query)
    finder_queries: Vec<(String, String)>,
}

impl Changes {
    fn is_empty(&self) -> bool {
        self.window.is_none()
            && self.window_maximized.is_none()
            && self.layout.is_none()
            && self.zoom.is_none()
            && !self.clear_recent
            && self.recent.is_empty()
            && self.files.is_empty()
            && self.recent_commands.is_empty()
            && self.find_history.is_empty()
            && self.closed_tabs.is_empty()
            && self.folders.is_empty()
            && self.finder_queries.is_empty()
    }

    fn apply(self, state: &mut State) {
        if let Some(w) = self.window {
            state.window = Some(w);
        }
        if let Some(m) = self.window_maximized {
            state.window_maximized = m;
        }
        if let Some(l) = self.layout {
            state.layout = Some(l);
        }
        if let Some(z) = self.zoom {
            state.zoom = Some(z);
        }
        if self.clear_recent {
            state.clear_recent();
        }
        for p in self.recent {
            state.add_recent(&p);
        }
        for (p, s) in self.files {
            state.touch_file(&p, s);
        }
        for c in self.recent_commands {
            state.add_recent_command(&c);
        }
        for q in self.find_history {
            state.add_find_query(&q);
        }
        for p in self.closed_tabs {
            state.add_closed_tab(&p);
        }
        for f in self.folders {
            state.set_folder(f);
        }
        for (root, q) in self.finder_queries {
            state.add_finder_query(&root, &q);
        }
    }
}

struct Inner {
    /// As read at startup, plus this process's changes.
    state: State,
    changes: Changes,
}

/// The state file, read once at startup, written in the background.
pub struct StateStore {
    path: PathBuf,
    inner: Arc<Mutex<Inner>>,
    tx: Mutex<Option<Sender<()>>>,
    /// Read / write failures, reported once (toast + log) by the app.
    on_error: Arc<dyn Fn(String) + Send + Sync>,
}

impl StateStore {
    /// Reads `path` (missing = empty state; unreadable = empty state +
    /// `on_error`) and starts the writer thread.
    pub fn open(path: PathBuf, on_error: impl Fn(String) + Send + Sync + 'static) -> Self {
        let on_error: Arc<dyn Fn(String) + Send + Sync> = Arc::new(on_error);
        let state = match read(&path) {
            Ok(s) => s,
            Err(e) => {
                on_error(format!(
                    "Couldn't read the app state ({e}); starting fresh."
                ));
                State::default()
            }
        };
        let inner = Arc::new(Mutex::new(Inner {
            state,
            changes: Changes::default(),
        }));
        let (tx, rx) = mpsc::channel();
        let store = Self {
            path,
            inner,
            tx: Mutex::new(Some(tx)),
            on_error,
        };
        store.spawn_writer(rx);
        store
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn snapshot(&self) -> State {
        self.lock().state.clone()
    }

    pub fn file(&self, path: &str) -> Option<Value> {
        self.lock().state.file(path).cloned()
    }

    fn change(&self, f: impl FnOnce(&mut Inner)) {
        f(&mut self.lock());
        if let Some(tx) = &*self.tx.lock().unwrap_or_else(PoisonError::into_inner) {
            let _ = tx.send(());
        }
    }

    pub fn set_window(&self, g: Geometry) {
        self.change(|i| {
            i.state.window = Some(g);
            i.changes.window = Some(g);
        });
    }

    pub fn set_window_maximized(&self, maximized: bool) {
        if self.lock().state.window_maximized == maximized {
            return;
        }
        self.change(|i| {
            i.state.window_maximized = maximized;
            i.changes.window_maximized = Some(maximized);
        });
    }

    pub fn set_layout(&self, layout: Value) {
        self.change(|i| {
            i.state.layout = Some(layout.clone());
            i.changes.layout = Some(layout);
        });
    }

    pub fn set_zoom(&self, zoom: f64) {
        self.change(|i| {
            i.state.zoom = Some(zoom);
            i.changes.zoom = Some(zoom);
        });
    }

    /// `true` when the list changed (the path wasn't already first).
    pub fn add_recent(&self, path: &str) -> bool {
        if self.lock().state.recent.first().is_some_and(|p| p == path) {
            return false;
        }
        self.change(|i| {
            i.state.add_recent(path);
            i.changes.recent.retain(|p| p != path);
            i.changes.recent.push(path.to_owned());
        });
        true
    }

    /// The past finder queries on `root`, most recent first.
    pub fn finder_queries(&self, root: &str) -> Vec<String> {
        self.lock()
            .state
            .finder_queries
            .iter()
            .find(|f| f.root == root)
            .map_or_else(Vec::new, |f| f.queries.clone())
    }

    pub fn add_finder_query(&self, root: &str, query: &str) {
        self.change(|i| {
            i.state.add_finder_query(root, query);
            let new = (root.to_owned(), query.to_owned());
            i.changes.finder_queries.retain(|q| *q != new);
            i.changes.finder_queries.push(new);
        });
    }

    /// "Clear Recently Opened" (§4.2): the recent files, the folders with their
    /// tabs, and the finder's past queries, which name files too.
    pub fn clear_recent(&self) {
        self.change(|i| {
            i.state.clear_recent();
            i.changes.recent.clear();
            i.changes.folders.clear();
            i.changes.finder_queries.clear();
            i.changes.clear_recent = true;
        });
    }

    /// There is something for `clear_recent` to forget.
    pub fn has_recent(&self) -> bool {
        let s = &self.lock().state;
        !(s.recent.is_empty() && s.folders.is_empty() && s.finder_queries.is_empty())
    }

    pub fn add_closed_tab(&self, path: &str) {
        self.change(|i| {
            i.state.add_closed_tab(path);
            i.changes.closed_tabs.retain(|p| p != path);
            i.changes.closed_tabs.push(path.to_owned());
        });
    }

    /// The tabs of a window rooted at `f.root`, as it closes (§3).
    pub fn set_folder(&self, f: FolderTabs) {
        self.change(|i| {
            i.state.set_folder(f.clone());
            i.changes.folders.retain(|x| x.root != f.root);
            i.changes.folders.push(f);
        });
    }

    /// `root` becomes the last folder used, its tabs unchanged.
    pub fn raise_folder(&self, root: &str) {
        let saved = self.lock().state.folder(root).cloned();
        if let Some(f) = saved {
            self.set_folder(f);
        }
    }

    pub fn add_recent_command(&self, id: &str) {
        self.change(|i| {
            i.state.add_recent_command(id);
            i.changes.recent_commands.retain(|c| c != id);
            i.changes.recent_commands.push(id.to_owned());
        });
    }

    pub fn add_find_query(&self, query: &str) {
        self.change(|i| {
            i.state.add_find_query(query);
            i.changes.find_history.retain(|q| q != query);
            i.changes.find_history.push(query.to_owned());
        });
    }

    pub fn touch_file(&self, path: &str, state: Value) {
        self.change(|i| {
            i.state.touch_file(path, state.clone());
            i.changes.files.retain(|(p, _)| p != path);
            i.changes.files.push((path.to_owned(), state));
        });
    }

    fn spawn_writer(&self, rx: Receiver<()>) {
        let path = self.path.clone();
        let inner = self.inner.clone();
        let on_error = self.on_error.clone();
        let spawned = std::thread::Builder::new()
            .name("pome-state".into())
            .spawn(move || {
                let mut reported = false;
                while rx.recv().is_ok() {
                    std::thread::sleep(WRITE_DELAY);
                    while rx.try_recv().is_ok() {}
                    if let Err(e) = flush(&path, &inner)
                        && !reported
                    {
                        reported = true;
                        on_error(format!("Couldn't save the app state: {e}"));
                    }
                }
            });
        if let Err(e) = spawned {
            (self.on_error)(format!("state writer: {e}"));
        }
    }

    /// Writes pending changes now (app exit).
    pub fn flush(&self) {
        if let Err(e) = flush(&self.path, &self.inner) {
            (self.on_error)(format!("Couldn't save the app state: {e}"));
        }
    }
}

fn read(path: &Path) -> Result<State, String> {
    match std::fs::read(path) {
        Ok(bytes) => State::parse(&bytes),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(State::default()),
        Err(e) => Err(e.to_string()),
    }
}

/// Re-reads the file, applies this process's changes, writes it atomically.
fn flush(path: &Path, inner: &Mutex<Inner>) -> Result<(), String> {
    let changes = {
        let mut i = inner.lock().unwrap_or_else(PoisonError::into_inner);
        std::mem::take(&mut i.changes)
    };
    if changes.is_empty() {
        return Ok(());
    }
    // A broken file is replaced (nothing in it the user would miss).
    let mut state = read(path).unwrap_or_default();
    changes.apply(&mut state);
    let json = serde_json::to_vec(&state).map_err(|e| e.to_string())?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    crate::files::save::write_file(path, &json)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn file_lru_keeps_500_most_recent() {
        let mut s = State::default();
        for i in 0..=MAX_FILES {
            s.touch_file(&format!("/f{i}"), json!(i));
        }
        assert_eq!(s.files.len(), MAX_FILES);
        assert!(s.file("/f0").is_none(), "oldest evicted");
        assert_eq!(s.file("/f1"), Some(&json!(1)));
        s.touch_file("/f1", json!("again"));
        assert_eq!(s.files[0].path, "/f1");
        assert_eq!(s.files.len(), MAX_FILES);
        s.touch_file("/new", json!(0));
        assert!(
            s.file("/f2").is_none(),
            "f1 was used again: f2 is now the oldest"
        );
        assert!(s.file("/f1").is_some());
    }

    #[test]
    fn recent_keeps_30_without_duplicates() {
        let mut s = State::default();
        for i in 0..40 {
            s.add_recent(&format!("/r{}", i % 35));
        }
        assert_eq!(s.recent.len(), MAX_RECENT);
        assert_eq!(s.recent[0], "/r4");
        assert_eq!(s.recent.iter().filter(|p| *p == "/r4").count(), 1);
    }

    #[test]
    fn clear_recent_merges_then_new_ones_kept() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        let a = StateStore::open(path.clone(), |e| panic!("{e}"));
        a.add_recent("/a.md");
        a.add_recent("/b.md");
        a.flush();
        let b = StateStore::open(path.clone(), |e| panic!("{e}"));
        b.clear_recent();
        b.add_recent("/c.md");
        b.flush();
        assert_eq!(read(&path).unwrap().recent, ["/c.md"]);
        assert_eq!(b.snapshot().recent, ["/c.md"]);
    }

    #[test]
    fn finder_queries_per_root_limits_and_merge() {
        let mut s = State::default();
        for i in 0..210 {
            s.add_finder_query("/r", &format!("q{i}"));
        }
        s.add_finder_query("/r", "q100");
        let q = &s.finder_queries[0].queries;
        assert_eq!((q.len(), q[0].as_str()), (MAX_FINDER_QUERIES, "q100"));
        assert_eq!(q.iter().filter(|x| *x == "q100").count(), 1);
        for i in 0..MAX_FINDER_ROOTS {
            s.add_finder_query(&format!("/d{i}"), "x");
        }
        assert_eq!(s.finder_queries.len(), MAX_FINDER_ROOTS);
        assert!(s.finder_queries.iter().all(|f| f.root != "/r"), "oldest");

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        let a = StateStore::open(path.clone(), |e| panic!("{e}"));
        let b = StateStore::open(path.clone(), |e| panic!("{e}"));
        a.add_finder_query("/r", "/a.md");
        a.flush();
        b.add_finder_query("/r", "/b.md");
        b.add_finder_query("/other", "c");
        b.flush();
        let c = StateStore::open(path.clone(), |e| panic!("{e}"));
        assert_eq!(c.finder_queries("/r"), ["/b.md", "/a.md"]);
        assert_eq!(c.finder_queries("/other"), ["c"]);
        assert!(c.finder_queries("/none").is_empty());
        c.clear_recent();
        c.add_finder_query("/r", "new");
        c.flush();
        assert_eq!(c.finder_queries("/r"), ["new"]);
        assert_eq!(
            read(&path).unwrap().finder_queries,
            c.snapshot().finder_queries
        );
        assert!(c.finder_queries("/other").is_empty());
    }

    #[test]
    fn find_history_keeps_50_most_recent_first_without_empty() {
        let mut s = State::default();
        for i in 0..55 {
            s.add_find_query(&format!("q{}", i % 52));
        }
        s.add_find_query("");
        assert_eq!(s.find_history.len(), MAX_FIND_HISTORY);
        assert_eq!(s.find_history[0], "q2");
        assert_eq!(s.find_history.iter().filter(|q| *q == "q2").count(), 1);
    }

    #[test]
    fn recent_commands_keep_20_most_recent_first() {
        let mut s = State::default();
        for i in 0..25 {
            s.add_recent_command(&format!("c{}", i % 22));
        }
        assert_eq!(s.recent_commands.len(), MAX_RECENT_COMMANDS);
        assert_eq!(s.recent_commands[0], "c2");
        assert_eq!(s.recent_commands.iter().filter(|c| *c == "c2").count(), 1);
    }

    #[test]
    fn unknown_or_missing_fields_are_fine() {
        let s = State::parse(br#"{"recent": ["/a"], "future": 1}"#).unwrap();
        assert_eq!(s.recent, vec!["/a"]);
        assert!(State::parse(b"nope").is_err());
    }

    #[test]
    fn writes_merge_with_other_processes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        let a = StateStore::open(path.clone(), |e| panic!("{e}"));
        let b = StateStore::open(path.clone(), |e| panic!("{e}"));
        a.touch_file("/a.md", json!({"view": "split"}));
        a.flush();
        b.touch_file("/b.md", json!({"view": "editor"}));
        b.set_layout(json!({"ratio": 0.3}));
        b.add_closed_tab("/b.md");
        b.flush();
        let s = read(&path).unwrap();
        assert_eq!(s.files.len(), 2);
        assert_eq!(s.files[0].path, "/b.md");
        assert_eq!(s.file("/a.md"), Some(&json!({"view": "split"})));
        assert_eq!(s.layout, Some(json!({"ratio": 0.3})));
        assert_eq!(s.closed_tabs, vec!["/b.md"]);
    }

    #[test]
    fn closed_tabs_most_recent_first_capped() {
        let mut s = State::default();
        for i in 0..25 {
            s.add_closed_tab(&format!("/{i}.md"));
        }
        s.add_closed_tab("/10.md");
        assert_eq!(s.closed_tabs.len(), MAX_CLOSED_TABS);
        assert_eq!(s.closed_tabs[0], "/10.md");
        assert_eq!(s.closed_tabs[1], "/24.md");
    }

    #[test]
    fn folders_keep_50_most_recent_and_merge() {
        let tabs = |root: &str| FolderTabs {
            root: root.into(),
            tabs: vec![format!("{root}/a.md")],
            active: None,
        };
        let mut s = State::default();
        for i in 0..55 {
            s.set_folder(tabs(&format!("/d{i}")));
        }
        s.set_folder(tabs("/d10"));
        assert_eq!(s.folders.len(), MAX_FOLDERS);
        assert_eq!(s.folders[0].root, "/d10");
        assert!(s.folder("/d4").is_none(), "oldest evicted");

        let dir = tempfile::tempdir().unwrap();
        let store = StateStore::open(dir.path().join("raise.json"), |e| panic!("{e}"));
        store.set_folder(tabs("/one"));
        store.set_folder(tabs("/two"));
        store.raise_folder("/one");
        store.raise_folder("/never");
        assert_eq!(store.snapshot().folders, [tabs("/one"), tabs("/two")]);

        let path = dir.path().join(FILE_NAME);
        let a = StateStore::open(path.clone(), |e| panic!("{e}"));
        let b = StateStore::open(path.clone(), |e| panic!("{e}"));
        a.set_folder(tabs("/x"));
        a.flush();
        b.set_folder(tabs("/y"));
        b.flush();
        let s = read(&path).unwrap();
        assert_eq!(s.folders.len(), 2);
        assert_eq!(s.folder("/x"), Some(&tabs("/x")));
    }

    #[test]
    fn clear_recent_forgets_folders_of_every_process() {
        let tabs = |root: &str| FolderTabs {
            root: root.into(),
            tabs: vec![format!("{root}/a.md")],
            active: None,
        };
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        let a = StateStore::open(path.clone(), |e| panic!("{e}"));
        let b = StateStore::open(path.clone(), |e| panic!("{e}"));
        a.set_folder(tabs("/a"));
        a.flush();
        b.set_folder(tabs("/b"));
        b.clear_recent();
        assert!(b.snapshot().folders.is_empty());
        // A quit right after: nothing to raise, so nothing comes back.
        b.raise_folder("/b");
        b.flush();
        assert!(read(&path).unwrap().folders.is_empty());
        // Windows closed since are kept.
        b.clear_recent();
        b.set_folder(tabs("/c"));
        b.flush();
        assert_eq!(read(&path).unwrap().folders, [tabs("/c")]);
    }

    #[test]
    fn broken_state_file_is_reported_and_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        std::fs::write(&path, "{").unwrap();
        let errors = Arc::new(Mutex::new(Vec::new()));
        let e = errors.clone();
        let store = StateStore::open(path.clone(), move |m| e.lock().unwrap().push(m));
        assert_eq!(errors.lock().unwrap().len(), 1);
        store.add_recent("/x.md");
        store.flush();
        assert_eq!(read(&path).unwrap().recent, vec!["/x.md"]);
    }
}
