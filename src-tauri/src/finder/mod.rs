//! The finder's backend (FINDER_SPEC): for each root, an index kept current
//! by a watcher, and the queries the popup runs. `registry` shares them
//! between windows, `commands` is what the frontend calls.

pub mod commands;
mod create;
mod external;
pub mod filter;
pub mod ignore_suggest;
mod index;
mod list;
mod paths;
mod preview;
pub mod registry;
mod search;
mod tracked;
mod watch;

#[cfg(test)]
mod bench;

use crate::{logs, windows};
use create::Plan;
use filter::{Filter, Rules};
use index::Index;
use list::{Folder, sort_and_filter};
use paths::{as_on_disk, name_of, normalize, parent_of, split_query, to_abs, to_rel};
use preview::Preview;
use search::{Query, Scratch, Span};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, RwLock, RwLockReadGuard, RwLockWriteGuard};
use watch::Msg;

/// Fuzzy results at most (§4.2).
const SEARCH_LIMIT: usize = 50;
/// Recent files at most (§4.3).
const RECENT_LIMIT: usize = 20;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

fn read<T>(l: &RwLock<T>) -> RwLockReadGuard<'_, T> {
    l.read().unwrap_or_else(PoisonError::into_inner)
}

fn write<T>(l: &RwLock<T>) -> RwLockWriteGuard<'_, T> {
    l.write().unwrap_or_else(PoisonError::into_inner)
}

/// A row of a list.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// Relative to the root, `/`-separated.
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    /// Opens in pome (§2); other files go to the default app.
    pub text: bool,
    /// Folders: listed files below; `None` when not known.
    pub count: Option<u32>,
    /// Reached only because its path was typed (§4.1).
    pub hidden: bool,
    /// Open in a tab of the window (§4.4).
    pub open: bool,
    /// What the query matched: in `path` (Fuzzy) or in `name` (Path).
    pub spans: Vec<Span>,
}

impl Entry {
    fn file(path: String, rules: &Rules) -> Self {
        let name = name_of(&path).to_owned();
        Entry {
            text: rules.is_text(&name),
            name,
            path,
            is_dir: false,
            count: None,
            hidden: false,
            open: false,
            spans: Vec::new(),
        }
    }
}

/// Everything the popup shows for one query.
#[derive(Debug, Serialize)]
#[serde(
    tag = "mode",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Rows {
    Recent {
        entries: Vec<Entry>,
    },
    Fuzzy {
        entries: Vec<Entry>,
    },
    Path {
        /// The folder, normalized; `None` when the query leaves the root.
        dir: Option<String>,
        filter: String,
        /// The folder above; `None` at the root.
        parent: Option<String>,
        parent_entries: Vec<Entry>,
        entries: Vec<Entry>,
        /// Why there is nothing to show: no such folder, permission denied…
        message: Option<String>,
    },
}

#[derive(Debug, Serialize)]
pub struct Reply {
    #[serde(flatten)]
    pub rows: Rows,
    /// What the query would create (§6), when it names nothing that exists.
    pub create: Option<Plan>,
    pub status: Status,
}

/// The footer's numbers (§11).
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub indexing: bool,
    /// Not indexed until a Fuzzy search (§5.1): the numbers mean nothing.
    pub waiting: bool,
    /// Files of listed types.
    pub listed: usize,
    pub files: usize,
    pub truncated: bool,
}

/// A file or folder of the root, for the popup to go to (§4.4).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    /// Relative to the root.
    pub dir: String,
    /// The file to select in it, relative too; `None`: none, or it is gone.
    pub file: Option<String>,
    /// The folder's list shows the file; else its whole path has to be typed.
    pub listed: bool,
}

/// `path` with the links above it resolved, its own name kept.
fn real_folder(path: &Path) -> Option<PathBuf> {
    Some(path.parent()?.canonicalize().ok()?.join(path.file_name()?))
}

/// The root for a file, or a folder, outside the window's (§4.4): its git
/// repository, unless that is the home folder or above it; else its folder.
pub fn root_around(file: Option<&Path>, dir: &Path) -> Result<PathBuf, String> {
    let folder = file.and_then(Path::parent).unwrap_or(dir);
    let folder = folder
        .canonicalize()
        .map_err(|_| format!("No folder {}", folder.display()))?;
    let repo = windows::root_for(&folder.join("file"), |d| {
        windows::git_marker(d) && !windows::holds_home(d)
    });
    Ok(repo)
}

/// What the queries and the index thread of a root share.
pub struct Shared {
    /// Canonical, as the watcher's paths are.
    root: PathBuf,
    index: RwLock<Index>,
    filter: RwLock<Arc<Filter>>,
    /// Bumped with the rules: a build under the old ones gives up.
    generation: AtomicU64,
    stop: AtomicBool,
    /// Changed paths sent to the thread and not read yet; too many were.
    queued: AtomicUsize,
    overflow: AtomicBool,
}

impl Shared {
    fn new(root: PathBuf, rules: Rules) -> Self {
        Shared {
            root,
            index: RwLock::new(Index::started()),
            filter: RwLock::new(Arc::new(Filter::new(rules))),
            generation: AtomicU64::new(0),
            stop: AtomicBool::new(false),
            queued: AtomicUsize::new(0),
            overflow: AtomicBool::new(false),
        }
    }

    fn filter(&self) -> Arc<Filter> {
        read(&self.filter).clone()
    }

    fn stopped(&self) -> bool {
        self.stop.load(Ordering::Relaxed)
    }

    fn status(&self) -> Status {
        let i = read(&self.index);
        Status {
            indexing: i.indexing,
            waiting: i.waiting,
            listed: i.listed(),
            files: i.len(),
            truncated: i.truncated(),
        }
    }
}

/// The finder of one root.
pub struct Finder {
    shared: Arc<Shared>,
    tx: Sender<Msg>,
    /// Matchers are large: kept between queries.
    pool: Mutex<Vec<Scratch>>,
}

impl Finder {
    /// Starts the index and the watcher of `root` (canonical) on a thread;
    /// `notify` runs there after each change. `wait`: only once a Fuzzy
    /// search needs them.
    pub fn start(
        root: PathBuf,
        rules: Rules,
        wait: bool,
        notify: impl Fn() + Send + 'static,
    ) -> Self {
        let shared = Shared::new(root, rules);
        if wait {
            *write(&shared.index) = Index::waiting();
        }
        let shared = Arc::new(shared);
        let (tx, rx) = mpsc::channel();
        let (s, t) = (shared.clone(), tx.clone());
        let spawned = std::thread::Builder::new()
            .name("pome-finder".into())
            .spawn(move || watch::run(&s, t, &rx, &notify));
        if let Err(e) = spawned {
            logs::warn(&format!("finder: can't start the index: {e}"));
        }
        Finder {
            shared,
            tx,
            pool: Mutex::default(),
        }
    }

    /// New settings: the index starts over. Lists follow them at once.
    pub fn set_rules(&self, rules: &Rules) {
        {
            let mut filter = write(&self.shared.filter);
            if filter.rules == *rules {
                return;
            }
            let mut index = write(&self.shared.index);
            *filter = Arc::new(Filter::new(rules.clone()));
            *index = if index.waiting {
                Index::waiting()
            } else {
                Index::started()
            };
            self.shared.generation.fetch_add(1, Ordering::AcqRel);
        }
        let _ = self.tx.send(Msg::Rules);
    }

    pub fn status(&self) -> Status {
        self.shared.status()
    }

    /// Starts an index that waited for its first Fuzzy search.
    fn need_index(&self) {
        if !read(&self.shared.index).waiting {
            return;
        }
        let mut index = write(&self.shared.index);
        if index.waiting {
            *index = Index::started();
            let _ = self.tx.send(Msg::Start);
        }
    }

    /// The rows for `query` (without its line suffix). `everywhere`: searched
    /// in the paths of all files, else browsed (§4). `all`: every type of file. `recent`: the app's recent files, absolute, the last one first;
    /// `current`: the window's active file, absolute.
    pub fn query(
        &self,
        query: &str,
        everywhere: bool,
        all: bool,
        recent: &[String],
        current: Option<&str>,
    ) -> Reply {
        let filter = self.shared.filter();
        if filter.rules.tracked_dot_folders {
            let repos = filter.tracked.changed_unwatched(&self.shared.root);
            if !repos.is_empty() {
                let _ = self.tx.send(Msg::Repos(repos));
            }
        }
        let create = create::offer(&self.shared.root, &filter.rules, query);
        let rows = if !everywhere {
            self.path(&filter, query, all)
        } else if query.is_empty() {
            self.recent(&filter.rules, recent, current)
        } else {
            self.need_index();
            self.fuzzy(&filter, query, all, recent)
        };
        Reply {
            rows,
            create,
            status: self.status(),
        }
    }

    /// Tags the files open in the window (`open`: its tabs, absolute). Compared
    /// resolved: the root is canonical, a tab keeps the path it was opened with.
    pub fn tag_open(&self, rows: &mut Rows, open: &[String]) {
        let open: HashSet<PathBuf> = open
            .iter()
            .filter_map(|p| Path::new(p).canonicalize().ok())
            .collect();
        if open.is_empty() {
            return;
        }
        let (Rows::Recent { entries } | Rows::Fuzzy { entries } | Rows::Path { entries, .. }) =
            rows;
        let mut folders: HashMap<String, Option<PathBuf>> = HashMap::new();
        for e in entries.iter_mut().filter(|e| !e.is_dir) {
            let abs = to_abs(&self.shared.root, &e.path);
            let real = if abs.is_symlink() {
                abs.canonicalize().ok()
            } else {
                folders
                    .entry(parent_of(&e.path).to_owned())
                    .or_insert_with(|| abs.parent()?.canonicalize().ok())
                    .as_ref()
                    .map(|d| d.join(&e.name))
            };
            e.open = real.is_some_and(|r| open.contains(&r));
        }
    }

    /// Canonical: windows reaching the same folder through links share it.
    pub fn root(&self) -> &Path {
        &self.shared.root
    }

    /// Creates what `query` (without its line suffix) names (§6). The index
    /// has the file at once, the watcher's thread hears of it later.
    pub fn create(&self, query: &str) -> Result<Plan, String> {
        let generation = self.shared.generation.load(Ordering::Acquire);
        let filter = self.shared.filter();
        let plan = create::create(&self.shared.root, &filter.rules, query)?;
        if !plan.is_dir && watch::visible(&filter, &self.shared.root, &plan.path) {
            let mut index = write(&self.shared.index);
            // Other rules since, or nothing indexed: not ours to add.
            if !index.waiting && self.shared.generation.load(Ordering::Acquire) == generation {
                index.add(&plan.path, filter.rules.is_listed(name_of(&plan.path)));
            }
        }
        Ok(plan)
    }

    /// Where the finder shows `file`, or the folder `dir` (absolute), §4.4;
    /// `None` outside the root. `all`: every type of file is listed.
    pub fn place(&self, file: Option<&str>, dir: &str, all: bool) -> Option<Place> {
        let root = &self.shared.root;
        let Some(file) = file else {
            let dir = Path::new(dir);
            let rel = to_rel(root, dir).or_else(|| to_rel(root, &dir.canonicalize().ok()?))?;
            return Some(Place {
                dir: as_on_disk(root, &rel),
                file: None,
                listed: false,
            });
        };
        let path = as_on_disk(root, &self.rel(file)?);
        let dir = parent_of(&path).to_owned();
        let filter = self.shared.filter();
        let listed = Folder::read(&filter, root, &dir).is_ok_and(|f| {
            let rows = f.rows(&filter.rules, &read(&self.shared.index), &dir, all);
            rows.iter().any(|e| e.path == path)
        });
        Some(Place {
            dir,
            file: to_abs(root, &path).is_file().then_some(path),
            listed,
        })
    }

    /// `path` relative to the root, if it is below it.
    fn rel(&self, path: &str) -> Option<String> {
        let root = &self.shared.root;
        let path = Path::new(path);
        to_rel(root, path)
            // Opened through a link above the root; the file may be one itself.
            .or_else(|| to_rel(root, &real_folder(path)?))
            .or_else(|| to_rel(root, &path.canonicalize().ok()?))
            .filter(|r| !r.is_empty())
    }

    fn recent(&self, rules: &Rules, recent: &[String], current: Option<&str>) -> Rows {
        let current = current.and_then(|c| self.rel(c));
        let entries = recent
            .iter()
            .filter_map(|p| self.rel(p))
            .filter(|rel| Some(rel) != current.as_ref())
            .filter(|rel| to_abs(&self.shared.root, rel).is_file())
            .take(RECENT_LIMIT)
            .map(|rel| Entry::file(rel, rules))
            .collect();
        Rows::Recent { entries }
    }

    /// The file `query` names in full, from the root, if the rules hide it
    /// or its type isn't listed (§4.2).
    fn hidden_file(&self, filter: &Filter, query: &str) -> Option<Entry> {
        let root = &self.shared.root;
        let (dir, name) = split_query(query.trim());
        let dir = normalize(dir).ok()?;
        // Most queries name no file: only then is the folder read.
        if name.is_empty() || !to_abs(root, &dir).join(name).is_file() {
            return None;
        }
        let dir = as_on_disk(root, &dir);
        let folder = Folder::read(filter, root, &dir).ok()?;
        folder
            .exact(&filter.rules, root, &dir, name)
            .filter(|e| e.hidden)
    }

    fn fuzzy(&self, filter: &Filter, text: &str, all: bool, recent: &[String]) -> Rows {
        let rules = &filter.rules;
        let hidden = self.hidden_file(filter, text);
        let ranks: HashMap<String, usize> = recent
            .iter()
            .enumerate()
            .filter_map(|(n, p)| Some((self.rel(p)?, n)))
            .collect();
        let query = Query::new(text);
        let mut pool = lock(&self.pool);
        let index = read(&self.shared.index);
        let found = search::search(&index, &mut pool, &query, all, SEARCH_LIMIT, &ranks);
        let mut entries: Vec<Entry> = found
            .into_iter()
            .map(|(f, spans)| Entry {
                spans,
                ..Entry::file(f.path.to_string(), rules)
            })
            .collect();
        if let Some(e) = hidden
            && !entries.iter().any(|f| f.path == e.path)
        {
            entries.insert(0, e);
            entries.truncate(SEARCH_LIMIT);
        }
        Rows::Fuzzy { entries }
    }

    /// Sorted rows of a folder already read. Not under the index lock.
    fn rows(&self, rules: &Rules, folder: &Folder, dir: &str, name: &str, all: bool) -> Vec<Entry> {
        let rows = folder.rows(rules, &read(&self.shared.index), dir, all);
        let mut pool = lock(&self.pool);
        if pool.is_empty() {
            pool.push(Scratch::default());
        }
        sort_and_filter(rows, name, &mut pool[0])
    }

    fn path(&self, filter: &Filter, query: &str, all: bool) -> Rows {
        let (root, rules) = (&self.shared.root, &filter.rules);
        let (dir, name) = split_query(query);
        let dir = match normalize(dir) {
            // The index and the lists know the disk's spelling only.
            Ok(d) if read(&self.shared.index).has_dir(&d) => d,
            Ok(d) => as_on_disk(root, &d),
            Err(e) => {
                return Rows::Path {
                    dir: None,
                    filter: name.to_owned(),
                    parent: None,
                    parent_entries: Vec::new(),
                    entries: Vec::new(),
                    message: Some(e),
                };
            }
        };
        let folder = Folder::read(filter, root, &dir);
        let (entries, message) = match &folder {
            Ok(f) => {
                let mut rows = self.rows(rules, f, &dir, name, all);
                if !rows.iter().any(|e| e.name == name)
                    && let Some(e) = f.exact(rules, root, &dir, name)
                    && !rows.iter().any(|r| r.path == e.path)
                {
                    rows.insert(0, e);
                }
                (rows, None)
            }
            Err(e) => (Vec::new(), Some(e.clone())),
        };
        let parent = (!dir.is_empty()).then(|| parent_of(&dir).to_owned());
        let parent_entries = parent.as_deref().map_or_else(Vec::new, |p| {
            let Ok(above) = Folder::read(filter, root, p) else {
                return Vec::new();
            };
            let mut rows = self.rows(rules, &above, p, "", all);
            // The folder browsed is always there to be highlighted.
            if let Ok(f) = &folder
                && !rows.iter().any(|e| e.path == dir)
            {
                let at = rows.partition_point(|e| {
                    e.is_dir && e.name.to_lowercase() < name_of(&dir).to_lowercase()
                });
                let entry = Entry {
                    is_dir: true,
                    text: false,
                    hidden: f.hidden,
                    ..Entry::file(dir.clone(), rules)
                };
                rows.insert(at, entry);
            }
            rows
        });
        Rows::Path {
            dir: Some(dir),
            filter: name.to_owned(),
            parent,
            parent_entries,
            entries,
            message,
        }
    }

    /// The preview column for `path` (relative); a folder lists what its
    /// column would (`all`: All files is on).
    pub fn preview(&self, path: &str, all: bool) -> Result<Preview, String> {
        let filter = self.shared.filter();
        let rel = normalize(path)?;
        let abs = to_abs(&self.shared.root, &rel);
        if !abs.is_dir() {
            return preview::file(&abs, filter.rules.is_text(name_of(&rel)));
        }
        let folder = Folder::read(&filter, &self.shared.root, &rel)?;
        let mut entries = self.rows(&filter.rules, &folder, &rel, "", all);
        let total = entries.len();
        entries.truncate(preview::MAX_ENTRIES);
        let count = if folder.hidden {
            None
        } else {
            read(&self.shared.index).listed_below(&rel)
        };
        Ok(Preview::Folder {
            entries,
            total,
            count,
        })
    }
}

impl Drop for Finder {
    fn drop(&mut self) {
        self.shared.stop.store(true, Ordering::Relaxed);
        let _ = self.tx.send(Msg::Stop);
    }
}

#[cfg(test)]
mod testutil {
    use std::path::{Path, PathBuf};

    pub fn touch(root: &Path, rel: &str) {
        let p = root.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, "# x\n").unwrap();
    }

    /// A temporary folder (removed when dropped), and its canonical path.
    pub fn root(files: &[&str]) -> (tempfile::TempDir, PathBuf) {
        let d = tempfile::tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        for f in files {
            touch(&r, f);
        }
        (d, r)
    }

    /// Waits for `ok`, a few seconds at most.
    pub fn wait(what: &str, ok: impl Fn() -> bool) {
        let t0 = std::time::Instant::now();
        while !ok() {
            assert!(t0.elapsed().as_secs() < 10, "{what}: timed out");
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::testutil::{root, touch, wait};
    use super::*;
    use std::time::{Duration, Instant};

    fn ready(r: &Path, rules: Rules) -> Finder {
        let f = Finder::start(r.to_path_buf(), rules, false, || {});
        wait("index", || !f.status().indexing);
        f
    }

    fn paths(entries: &[Entry]) -> Vec<&str> {
        entries.iter().map(|e| e.path.as_str()).collect()
    }

    /// The entries of a query, browsed.
    fn entries(f: &Finder, q: &str) -> Vec<Entry> {
        rows_of(f, q, false)
    }

    /// The entries of a query, searched everywhere.
    fn found(f: &Finder, q: &str) -> Vec<Entry> {
        rows_of(f, q, true)
    }

    fn rows_of(f: &Finder, q: &str, everywhere: bool) -> Vec<Entry> {
        match f.query(q, everywhere, false, &[], None).rows {
            Rows::Recent { entries } | Rows::Fuzzy { entries } | Rows::Path { entries, .. } => {
                entries
            }
        }
    }

    #[test]
    fn modes() {
        let (_d, r) = root(&["a.md"]);
        let f = ready(&r, Rules::default());
        let mode = |q: &str, everywhere: bool| {
            let v = serde_json::to_value(f.query(q, everywhere, false, &[], None)).unwrap();
            assert_eq!(v["status"]["listed"], 1);
            v["mode"].as_str().unwrap().to_owned()
        };
        assert_eq!(mode("", true), "recent");
        // The text never changes the mode.
        for q in ["/", "notes/", ".", "..", "./x", "tau ed", ".md", "a"] {
            assert_eq!(mode(q, false), "path", "{q}");
            assert_eq!(mode(q, true), "fuzzy", "{q}");
        }
        assert_eq!(mode("", false), "path");
    }

    #[test]
    fn part_of_a_path_is_searched_everywhere() {
        let (_d, r) = root(&["notes/projects/tauri-editor.md", "proj/other.md"]);
        let f = ready(&r, Rules::default());
        let tauri = "notes/projects/tauri-editor.md";
        assert_eq!(paths(&found(&f, "proj/tauri")), [tauri]);
        assert_eq!(paths(&entries(&f, "proj/tauri")), Vec::<&str>::new());
        // Browsing, nothing typed is the root.
        assert_eq!(paths(&entries(&f, "")), ["notes", "proj"]);
        assert_eq!(paths(&entries(&f, "no")), ["notes"]);
    }

    #[test]
    fn a_hidden_file_named_in_full_is_found() {
        let (_d, r) = root(&[
            "a.md",
            "ideas.txt",
            "tmp/plan.md",
            "docs/tmp-plan.md",
            ".x.md",
        ]);
        std::fs::write(r.join(".gitignore"), "/tmp/\n").unwrap();
        let f = ready(&r, Rules::default());
        for q in [
            "ideas.txt",
            "tmp/plan.md",
            ".x.md",
            "/ideas.txt",
            " ideas.txt ",
        ] {
            let got = found(&f, q);
            let path = q.trim().trim_start_matches('/');
            assert_eq!((got[0].path.as_str(), got[0].hidden), (path, true), "{q}");
            assert!(f.query(q, true, false, &[], None).create.is_none(), "{q}");
        }
        // Part of a name, a folder, outside the root: nothing more than before.
        for q in [
            "ideas",
            "ideas.tx",
            "plan.md",
            "tmp/",
            "tmp",
            "../ideas.txt",
        ] {
            assert!(found(&f, q).iter().all(|e| !e.hidden), "{q}");
        }
        // A listed file is an ordinary result.
        assert_eq!(
            found(&f, "a.md")
                .iter()
                .filter(|e| e.path == "a.md")
                .count(),
            1
        );
        assert!(!found(&f, "a.md")[0].hidden);
        // All files lists it already: one row.
        let Rows::Fuzzy { entries } = f.query("ideas.txt", true, true, &[], None).rows else {
            panic!()
        };
        assert_eq!(paths(&entries), ["ideas.txt"]);
        let new = f.query("tmp/new.md", true, false, &[], None);
        assert_eq!(new.create.map(|p| p.path).as_deref(), Some("tmp/new.md"));
    }

    #[test]
    fn a_waiting_index_starts_with_the_first_search() {
        let (_d, r) = root(&["notes/a.md", "pics/x.png", "top.md"]);
        let f = Finder::start(r.clone(), Rules::default(), true, || {});
        let idle = || f.status().waiting && !f.status().indexing && f.status().files == 0;
        // Browsing and recent files do without: every folder, no counts.
        let rows = entries(&f, "/");
        assert_eq!(paths(&rows), ["notes", "pics", "top.md"]);
        assert!(rows.iter().all(|e| e.count.is_none()));
        assert_eq!(paths(&entries(&f, "notes/")), ["notes/a.md"]);
        found(&f, "");
        // New settings don't start it.
        f.set_rules(&Rules::new(true, false, &[]));
        std::thread::sleep(Duration::from_millis(100));
        assert!(idle());
        found(&f, "a");
        assert!(!f.status().waiting);
        wait("index", || !f.status().indexing);
        assert_eq!(paths(&found(&f, "a.md")), ["notes/a.md"]);
        assert_eq!(paths(&entries(&f, "/")), ["notes", "top.md"]);
        // And it is watched from there.
        touch(&r, "notes/later.md");
        wait("watcher", || f.status().listed == 3);
    }

    #[test]
    fn path_mode() {
        let (_d, r) = root(&[
            "notes/projects/tauri-editor.md",
            "notes/b.md",
            "notes/ideas.txt",
            "tmp/plan.md",
            "images/logo.png",
            "top.md",
        ]);
        std::fs::write(r.join(".gitignore"), "tmp/\n").unwrap();
        let f = ready(&r, Rules::default());
        let go = |q: &str| match f.query(q, false, false, &[], None).rows {
            Rows::Path {
                dir,
                parent,
                parent_entries,
                entries,
                message,
                ..
            } => (dir, parent, parent_entries, entries, message),
            _ => panic!("{q}"),
        };
        let (dir, parent, above, rows, _) = go("/");
        assert_eq!((dir.as_deref(), parent), (Some(""), None));
        assert!(above.is_empty());
        assert_eq!(paths(&rows), ["notes", "top.md"]);
        assert_eq!(rows[0].count, Some(2));
        let (dir, parent, above, rows, _) = go("notes/proj");
        assert_eq!(
            (dir.as_deref(), parent.as_deref()),
            (Some("notes"), Some(""))
        );
        assert_eq!(paths(&above), ["notes", "top.md"]);
        assert_eq!(paths(&rows), ["notes/projects"]);
        assert_eq!(rows[0].spans, [[0, 4]]);
        // Hidden, typed in full: browsed, highlighted above, marked.
        let (_, _, above, rows, message) = go("tmp/");
        assert_eq!(paths(&above), ["notes", "tmp", "top.md"]);
        assert!(above[1].hidden && above[1].is_dir);
        assert_eq!((paths(&rows), message), (vec!["tmp/plan.md"], None));
        let (.., rows, _) = go("tmp/plan.md");
        assert_eq!((paths(&rows), rows[0].hidden), (vec!["tmp/plan.md"], true));
        let (.., rows, _) = go("notes/ideas.txt");
        assert_eq!(paths(&rows), ["notes/ideas.txt"]);
        assert!(rows[0].hidden && rows[0].text);
        assert!(go("notes/ideas.tx").3.is_empty());
        let (.., rows, message) = go("nope/x");
        assert_eq!(
            (rows.len(), message.as_deref()),
            (0, Some("No folder nope/"))
        );
        let (dir, .., message) = go("../x");
        assert_eq!((dir, message.as_deref()), (None, Some(paths::OUTSIDE)));
    }

    /// A disk that ignores case (macOS, Windows) or accent forms (macOS).
    #[test]
    fn folders_typed_another_way() {
        let (_d, r) = root(&["notes/sub/b.md", "re\u{301}unions/a.md", "NFD e\u{301}.md"]);
        let f = ready(&r, Rules::default());
        for (typed, dir, file) in [
            ("Notes/SUB/", "notes/sub", "notes/sub/b.md"),
            ("r\u{e9}unions/", "re\u{301}unions", "re\u{301}unions/a.md"),
        ] {
            if !r.join(typed).exists() {
                continue; // this disk tells them apart
            }
            let Rows::Path {
                dir: got, entries, ..
            } = f.query(typed, false, false, &[], None).rows
            else {
                panic!()
            };
            assert_eq!((got.as_deref(), paths(&entries)), (Some(dir), vec![file]));
        }
        if r.join("NFD \u{e9}.md").exists() {
            for q in ["/NFD \u{e9}.md", "/NFD \u{e9}", "NFD \u{e9}"] {
                assert_eq!(paths(&entries(&f, q)), ["NFD e\u{301}.md"], "{q}");
            }
            assert_eq!(paths(&found(&f, "NFD \u{e9}")), ["NFD e\u{301}.md"]);
        }
    }

    #[cfg(unix)]
    #[test]
    fn open_tabs_are_tagged() {
        use std::os::unix::fs::symlink;
        let (_o, outside) = root(&["ext.md"]);
        let (_d, r) = root(&["a/x.md", "a/y.md", "z.md"]);
        symlink(&outside, r.join("out")).unwrap();
        symlink(r.join("a/x.md"), r.join("alias.md")).unwrap();
        // The root seen through a link, as `/tmp` on macOS.
        let (_l, links) = root(&[]);
        symlink(&r, links.join("root")).unwrap();
        let f = ready(&r, Rules::default());
        let abs = |p: PathBuf| p.to_string_lossy().into_owned();
        let open = [
            abs(links.join("root/a/x.md")),
            abs(outside.join("ext.md")),
            abs(links.join("gone.md")),
        ];
        let tagged = |q: &str, everywhere: bool| {
            let mut rows = f.query(q, everywhere, false, &[], None).rows;
            f.tag_open(&mut rows, &open);
            let (Rows::Recent { entries } | Rows::Fuzzy { entries } | Rows::Path { entries, .. }) =
                rows;
            let mut v: Vec<_> = entries
                .into_iter()
                .filter(|e| e.open)
                .map(|e| e.path)
                .collect();
            v.sort();
            v
        };
        assert_eq!(tagged("md", true), ["a/x.md", "alias.md", "out/ext.md"]);
        assert_eq!(tagged("a/", false), ["a/x.md"]);
        assert_eq!(tagged("/", false), ["alias.md"]);
    }

    #[test]
    fn recent_files() {
        let (_d, r) = root(&["a.md", "b.md", "sub/c.md"]);
        let (_o, other) = root(&["x.md"]);
        let f = ready(&r, Rules::default());
        let abs = |p: &Path| p.to_string_lossy().into_owned();
        let recent = [
            abs(&r.join("b.md")),
            abs(&other.join("x.md")),
            abs(&r.join("gone.md")),
            abs(&r.join("sub/c.md")),
            abs(&r.join("a.md")),
        ];
        let reply = f.query("", true, false, &recent, Some(&recent[0]));
        let Rows::Recent { entries } = reply.rows else {
            panic!()
        };
        assert_eq!(paths(&entries), ["sub/c.md", "a.md"]);
        // They win ties in Fuzzy.
        let reply = f.query("md", true, false, &recent[4..], None);
        let Rows::Fuzzy { entries } = reply.rows else {
            panic!()
        };
        assert_eq!(entries[0].path, "a.md");
    }

    #[test]
    fn previews() {
        let (_d, r) = root(&["notes/a.md", "notes/pic.png", "tmp/x.md"]);
        std::fs::write(r.join(".gitignore"), "tmp/\n").unwrap();
        let f = ready(&r, Rules::default());
        assert!(matches!(
            f.preview("notes/a.md", false),
            Ok(Preview::Text { .. })
        ));
        assert!(matches!(
            f.preview("notes/pic.png", false),
            Ok(Preview::File { size: 4, .. })
        ));
        // A folder lists what its column would: markdown only, unless All files.
        for (all, want) in [
            (false, &["notes/a.md"][..]),
            (true, &["notes/a.md", "notes/pic.png"][..]),
        ] {
            match f.preview("notes", all) {
                Ok(Preview::Folder {
                    entries,
                    total,
                    count,
                }) => {
                    assert_eq!(paths(&entries), want);
                    assert_eq!((total, count), (want.len(), Some(1)));
                }
                other => panic!("{other:?}"),
            }
        }
        assert!(matches!(
            f.preview("tmp", false),
            Ok(Preview::Folder { count: None, .. })
        ));
        assert_eq!(f.preview("../x", false).unwrap_err(), paths::OUTSIDE);
    }

    #[test]
    fn new_rules_are_seen_by_the_next_query() {
        let (_d, r) = root(&["a.md", "ideas.txt", "tmp/plan.md"]);
        std::fs::write(r.join(".gitignore"), "tmp/\n").unwrap();
        let f = ready(&r, Rules::default());
        assert_eq!(paths(&entries(&f, "/")), ["a.md"]);
        assert!(found(&f, "plan").is_empty());
        f.set_rules(&Rules::new(true, false, &["txt".into()]));
        assert_eq!(paths(&entries(&f, "/")), ["tmp", "a.md", "ideas.txt"]);
        wait("index", || !f.status().indexing);
        assert_eq!(paths(&found(&f, "plan")), ["tmp/plan.md"]);
        assert_eq!(paths(&found(&f, "ideas")), ["ideas.txt"]);
        f.set_rules(&Rules::default());
        assert_eq!(paths(&entries(&f, "/")), ["a.md"]);
        assert!(found(&f, "plan").is_empty());
    }

    #[test]
    fn the_watcher_keeps_up() {
        let (_d, r) = root(&["a.md"]);
        let f = ready(&r, Rules::default());
        // FSEvents may deliver the files' creation late: settle first.
        std::thread::sleep(Duration::from_millis(400));
        let count = || f.status().listed;
        let timed = |what: &str, ok: &dyn Fn() -> bool| {
            let t0 = Instant::now();
            wait(what, ok);
            println!("{what}: {:?}", t0.elapsed());
        };
        touch(&r, "later/new.md");
        timed("created", &|| count() == 2);
        assert_eq!(entries(&f, "/")[0].count, Some(1));
        std::fs::rename(r.join("later"), r.join("sooner")).unwrap();
        timed("renamed", &|| paths(&found(&f, "new")) == ["sooner/new.md"]);
        std::fs::remove_dir_all(r.join("sooner")).unwrap();
        timed("deleted", &|| count() == 1);
        std::fs::write(r.join(".gitignore"), "a.md\n").unwrap();
        timed("ignored", &|| count() == 0);
    }

    #[test]
    fn a_created_file_is_found_at_once() {
        let (_d, r) = root(&["notes/a.md", "tmp/x.md"]);
        std::fs::write(r.join(".gitignore"), "tmp/\n").unwrap();
        let f = ready(&r, Rules::default());
        let offered = |q: &str| {
            let browsed = f.query(q, false, false, &[], None).create;
            assert_eq!(browsed, f.query(q, true, false, &[], None).create, "{q}");
            browsed.map(|p| p.path)
        };
        assert_eq!(offered("notes/idea").as_deref(), Some("notes/idea.md"));
        assert_eq!(offered("idea").as_deref(), Some("idea.md"));
        assert_eq!(
            (offered(""), offered("notes/a"), offered("../x")),
            (None, None, None)
        );
        assert_eq!(f.create("notes/idea").unwrap().path, "notes/idea.md");
        assert_eq!(paths(&found(&f, "idea")), ["notes/idea.md"]);
        assert_eq!(offered("notes/idea"), None);
        // One the rules hide stays out.
        f.create("tmp/idea").unwrap();
        assert_eq!(paths(&found(&f, "idea")), ["notes/idea.md"]);
        assert_eq!(f.create("deep/er/").unwrap().path, "deep/er");
        // Later news of them change nothing.
        std::thread::sleep(Duration::from_millis(700));
        assert_eq!(f.status().listed, 2);
    }

    #[test]
    fn places() {
        let (_d, r) = root(&[
            "top.md",
            "notes/a.md",
            "notes/b.txt",
            "tmp/x.md",
            "tmp/y.txt",
        ]);
        std::fs::write(r.join(".gitignore"), "tmp/\n").unwrap();
        let f = ready(&r, Rules::default());
        let at = |p: PathBuf| f.place(Some(p.to_str().unwrap()), "", false);
        let place = |dir: &str, file: Option<&str>, listed| {
            Some(Place {
                dir: dir.into(),
                file: file.map(str::to_owned),
                listed,
            })
        };
        assert_eq!(at(r.join("top.md")), place("", Some("top.md"), true));
        assert_eq!(
            at(r.join("notes/a.md")),
            place("notes", Some("notes/a.md"), true)
        );
        assert_eq!(
            at(r.join("notes/b.txt")),
            place("notes", Some("notes/b.txt"), false)
        );
        assert_eq!(at(r.join("tmp/x.md")), place("tmp", Some("tmp/x.md"), true));
        assert_eq!(
            at(r.join("tmp/y.txt")),
            place("tmp", Some("tmp/y.txt"), false)
        );
        assert_eq!(at(r.join("notes/gone.md")), place("notes", None, false));
        assert_eq!(at(r.parent().unwrap().join("x.md")), None);
        let dir = |p: &Path| f.place(None, p.to_str().unwrap(), false);
        assert_eq!(dir(&r), place("", None, false));
        assert_eq!(dir(&r.join("notes")), place("notes", None, false));
        assert_eq!(dir(r.parent().unwrap()), None);
        let all = f.place(r.join("notes/b.txt").to_str(), "", true);
        assert_eq!(all, place("notes", Some("notes/b.txt"), true));
        if r.join("NOTES").exists() {
            assert_eq!(
                at(r.join("Notes/A.md")),
                place("notes", Some("notes/a.md"), true)
            );
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            let (_o, other) = root(&["ext.md"]);
            symlink(&r, other.join("root")).unwrap();
            symlink(other.join("ext.md"), r.join("notes/link.md")).unwrap();
            // Through a link above the root, and a file that is a link itself.
            assert_eq!(
                at(other.join("root/top.md")),
                place("", Some("top.md"), true)
            );
            let link = at(other.join("root/notes/link.md"));
            assert_eq!(link, place("notes", Some("notes/link.md"), true));
        }
    }

    #[test]
    fn the_root_around_a_file() {
        let (_d, r) = root(&["repo/docs/a.md", "plain/b.md"]);
        std::fs::create_dir(r.join("repo/.git")).unwrap();
        let of = |p: &str| root_around(Some(&r.join(p)), Path::new("")).unwrap();
        assert_eq!(of("repo/docs/a.md"), r.join("repo"));
        assert_eq!(of("plain/b.md"), r.join("plain"));
        assert_eq!(
            root_around(None, &r.join("repo/docs")).unwrap(),
            r.join("repo")
        );
        assert!(root_around(Some(&r.join("gone/x.md")), Path::new("")).is_err());
    }

    #[test]
    fn a_root_that_goes_away() {
        let (d, r) = root(&["a.md"]);
        let f = ready(&r, Rules::default());
        drop(d);
        let Rows::Path { message, .. } = f.query("/", false, false, &[], None).rows else {
            panic!()
        };
        assert_eq!(message.as_deref(), Some("The root folder no longer exists"));
        wait("emptied", || f.status().files == 0);
    }
}
