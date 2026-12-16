//! The file finder's backend (FILE_FINDER_SPEC.md): one workspace root, its
//! index, recent files and watcher, and the queries the popup runs.

pub mod commands;
pub mod create;
pub mod filter;
pub mod index;
pub mod list;
pub mod paths;
pub mod preview;
pub mod recent;
pub mod search;
pub mod tracked;
pub mod watch;

use create::{CreatePlan, Created, plan_create};
use filter::{is_hidden, is_markdown};
use index::{SharedIndex, read, write};
use nucleo_matcher::Matcher;
use paths::{name_of, normalize_rel, parent_of, resolve_inside, split_path_query};
use preview::Preview;
use recent::Recent;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

/// Fuzzy results returned at most (§5.2).
pub const SEARCH_LIMIT: usize = 50;
/// Recent files listed at most (§5.1).
pub const RECENT_SHOWN: usize = 20;
/// Emitted after the index changed (§3.4).
pub const INDEX_CHANGED: &str = "finder://index-changed";

pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// A row of a list (§13).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// Relative path, `/`-separated.
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub is_markdown: bool,
    /// Char indices into `path` (fuzzy) or `name` (folder listings).
    pub match_indices: Vec<u32>,
    /// Folders: markdown files somewhere below it (`None`: a file, or the
    /// index is still being built).
    pub md_count: Option<u32>,
}

impl Entry {
    fn file(path: String) -> Self {
        Entry {
            name: name_of(&path).to_owned(),
            is_markdown: is_markdown(&path),
            path,
            is_dir: false,
            match_indices: Vec::new(),
            md_count: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Recent,
    Fuzzy,
    Path,
}

/// §5: the mode depends only on the query.
pub fn mode_of(query: &str) -> Mode {
    if query.is_empty() {
        Mode::Recent
    } else if query.contains('/') || query == "." || query == ".." {
        Mode::Path
    } else {
        Mode::Fuzzy
    }
}

/// Everything the popup shows for one query, in one round trip.
#[derive(Debug, Serialize)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub enum QueryResult {
    #[serde(rename_all = "camelCase")]
    Recent { entries: Vec<Entry> },
    #[serde(rename_all = "camelCase")]
    Fuzzy {
        entries: Vec<Entry>,
        create: Option<CreatePlan>,
    },
    #[serde(rename_all = "camelCase")]
    Path {
        /// The normalized directory; `None` when the query leaves the root.
        dir: Option<String>,
        filter: String,
        /// The directory's parent; `None` at the root.
        parent: Option<String>,
        parent_entries: Vec<Entry>,
        entries: Vec<Entry>,
        /// Missing folder, permission denied…
        message: Option<String>,
        create: Option<CreatePlan>,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexStatus {
    pub indexing: bool,
    pub file_count: usize,
    pub markdown_count: usize,
    pub truncated: bool,
}

pub struct Finder {
    /// Canonical.
    pub root: PathBuf,
    pub index: SharedIndex,
    matcher: Mutex<Matcher>,
    recent: Mutex<Recent>,
    pub watcher: Mutex<Option<notify::RecommendedWatcher>>,
}

impl Finder {
    /// `root` must be canonical. Recent files persist under `data_dir`.
    pub fn new(root: PathBuf, data_dir: Option<&Path>) -> Self {
        let file = data_dir.map(|d| Recent::storage_path(d, &root));
        let recent = Recent::load(file, &root);
        let index = SharedIndex::default();
        write(&index).indexing = true;
        Finder {
            root,
            index,
            matcher: Mutex::new(search::path_matcher()),
            recent: Mutex::new(recent),
            watcher: Mutex::new(None),
        }
    }

    pub fn query(&self, query: &str, show_all: bool, current: Option<&str>) -> QueryResult {
        match mode_of(query) {
            Mode::Recent => {
                let paths = lock(&self.recent).list(&self.root, current, show_all, RECENT_SHOWN);
                QueryResult::Recent {
                    entries: paths.into_iter().map(Entry::file).collect(),
                }
            }
            Mode::Fuzzy => {
                let ranks = lock(&self.recent).ranks();
                let entries = search::search(
                    &read(&self.index),
                    &mut lock(&self.matcher),
                    query,
                    show_all,
                    SEARCH_LIMIT,
                    &ranks,
                );
                QueryResult::Fuzzy {
                    entries,
                    create: plan_create(&self.root, query),
                }
            }
            Mode::Path => self.path_query(query, show_all),
        }
    }

    fn path_query(&self, query: &str, show_all: bool) -> QueryResult {
        let create = plan_create(&self.root, query);
        let (raw_dir, filter) = split_path_query(query);
        let dir = match normalize_rel(&raw_dir) {
            Ok(d) => d,
            Err(e) => {
                return QueryResult::Path {
                    dir: None,
                    filter,
                    parent: None,
                    parent_entries: Vec::new(),
                    entries: Vec::new(),
                    message: Some(e),
                    create,
                };
            }
        };
        let index = read(&self.index);
        let mut matcher = lock(&self.matcher);
        let (entries, message) =
            match list::list_dir(&self.root, &index, &mut matcher, &dir, &filter, show_all) {
                Ok(v) => (v, None),
                Err(e) => (Vec::new(), Some(e)),
            };
        let parent = (!dir.is_empty()).then(|| parent_of(&dir).to_owned());
        let parent_entries = parent
            .as_deref()
            .and_then(|p| list::list_dir(&self.root, &index, &mut matcher, p, "", show_all).ok())
            .unwrap_or_default();
        QueryResult::Path {
            dir: Some(dir),
            filter,
            parent,
            parent_entries,
            entries,
            message,
            create,
        }
    }

    pub fn preview(&self, path: &str) -> Result<Preview, String> {
        let abs = resolve_inside(&self.root, path)?;
        if abs.is_dir() {
            let index = read(&self.index);
            let dir = normalize_rel(path)?;
            let entries =
                list::list_dir(&self.root, &index, &mut lock(&self.matcher), &dir, "", true)?;
            let md_count = (!index.indexing).then(|| index.markdown_below(&dir));
            return Ok(Preview::Dir { entries, md_count });
        }
        preview::file_preview(&abs, path)
    }

    pub fn create(&self, query: &str) -> Result<Created, String> {
        let created = create::create(&self.root, query)?;
        if let Created::File { path } = &created {
            // Don't wait for the watcher (§6.4).
            if !is_hidden(&self.root, path) {
                write(&self.index).add_file(path.clone());
            }
            self.record_open(path);
        }
        Ok(created)
    }

    pub fn record_open(&self, path: &str) {
        if let Ok(norm) = normalize_rel(path) {
            lock(&self.recent).record(&norm, recent::now_secs());
        }
    }

    pub fn status(&self) -> IndexStatus {
        let i = read(&self.index);
        IndexStatus {
            indexing: i.indexing,
            file_count: i.len(),
            markdown_count: i.markdown_count(),
            truncated: i.truncated,
        }
    }

    /// The whole file, for the stand-in editor. A file deleted since it was
    /// listed is dropped from the index (§10).
    pub fn read_file(&self, path: &str) -> Result<String, String> {
        let abs = resolve_inside(&self.root, path)?;
        std::fs::read_to_string(&abs).map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                write(&self.index).remove_path(path);
                format!("{path} no longer exists")
            } else {
                format!("Couldn't read {path}: {e}")
            }
        })
    }
}

#[cfg(test)]
pub mod testutil {
    use std::path::Path;

    pub fn touch(root: &Path, rel: &str) {
        let p = root.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, "# x\n").unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use testutil::touch;

    #[test]
    fn modes() {
        assert_eq!(mode_of(""), Mode::Recent);
        assert_eq!(mode_of("tau ed"), Mode::Fuzzy);
        assert_eq!(mode_of("notes/"), Mode::Path);
        assert_eq!(mode_of("."), Mode::Path);
        assert_eq!(mode_of(".."), Mode::Path);
        assert_eq!(mode_of(".md"), Mode::Fuzzy);
    }

    #[test]
    fn queries_end_to_end() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        for f in ["notes/projects/tauri-editor.md", "notes/b.md", "top.md"] {
            touch(&root, f);
        }
        let data = tempfile::tempdir().unwrap();
        let f = Finder::new(root.clone(), Some(data.path()));
        index::build(&root, &f.index);

        let QueryResult::Fuzzy { entries, create } = f.query("tauedit", false, None) else {
            panic!()
        };
        assert_eq!(entries[0].path, "notes/projects/tauri-editor.md");
        assert!(!create.unwrap().exists);

        let QueryResult::Path { dir, parent, parent_entries, entries, .. } =
            f.query("notes/projects/", false, None)
        else {
            panic!()
        };
        assert_eq!((dir.as_deref(), parent.as_deref()), (Some("notes/projects"), Some("notes")));
        assert_eq!(entries[0].name, "tauri-editor.md");
        assert!(parent_entries.iter().any(|e| e.path == "notes/projects"));

        let QueryResult::Path { dir, message, .. } = f.query("../x", false, None) else {
            panic!()
        };
        assert!(dir.is_none() && message.is_some());

        f.record_open("top.md");
        f.record_open("notes/b.md");
        let QueryResult::Recent { entries } = f.query("", false, Some("notes/b.md")) else {
            panic!()
        };
        assert_eq!(entries.iter().map(|e| e.path.as_str()).collect::<Vec<_>>(), ["top.md"]);

        assert!(matches!(f.create("notes/new-idea"), Ok(Created::File { .. })));
        assert!(read(&f.index).contains("notes/new-idea.md"));
        let QueryResult::Recent { entries } = f.query("", false, None) else { panic!() };
        assert_eq!(entries[0].path, "notes/new-idea.md");

        assert!(matches!(f.preview("notes"), Ok(Preview::Dir { .. })));
        assert!(matches!(f.preview("top.md"), Ok(Preview::Markdown { .. })));
        assert!(f.preview("../etc").is_err());
    }
}
