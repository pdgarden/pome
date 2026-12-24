//! Windows (EDITOR_SPEC §3, §4.1): every window of the process, its root
//! folder and the focus order, which documents it shows, the rules choosing
//! the window a file opens in, and new windows' geometry (remembered, then
//! cascaded so a new window never sits exactly over another).

use crate::state::Geometry;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

/// One window.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WindowInfo {
    pub label: String,
    /// Root folder (§4.1): the finder, untitled documents' images, relative paths.
    pub root: PathBuf,
}

/// One item of the window bar (§4.1, §10), in opening order.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct BarItem {
    pub label: String,
    /// Absolute; `""` = none.
    pub root: String,
    /// The window's title (tooltip).
    pub title: String,
    /// Its active tab's file (the label of a window without a root); `None` = untitled.
    pub file: Option<String>,
}

/// What a window shows (set by `set_document_state`).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct Shown {
    title: String,
    file: Option<String>,
}

#[derive(Default)]
struct Inner {
    /// Most recently focused first.
    windows: Vec<WindowInfo>,
    /// Labels in opening order (window bar, `window.next`).
    opened: Vec<String>,
    shown: HashMap<String, Shown>,
    next: u64,
    /// Document id → window label.
    docs: HashMap<String, String>,
    /// Root of the window closed last (keep running: the next new window's).
    last_root: Option<PathBuf>,
}

/// The process's windows (Tauri-managed state).
#[derive(Default)]
pub struct Windows(Mutex<Inner>);

impl Windows {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// A label for a new window: `w-1`, `w-2`…
    pub fn next_label(&self) -> String {
        let mut i = self.lock();
        i.next += 1;
        format!("w-{}", i.next)
    }

    /// A new window: it is created focused, so it goes first.
    pub fn add(&self, label: &str, root: PathBuf) {
        let mut i = self.lock();
        i.windows.retain(|w| w.label != label);
        i.opened.retain(|l| l != label);
        i.opened.push(label.to_owned());
        i.windows.insert(
            0,
            WindowInfo {
                label: label.to_owned(),
                root,
            },
        );
    }

    pub fn focused(&self, label: &str) {
        let mut i = self.lock();
        if let Some(at) = i.windows.iter().position(|w| w.label == label) {
            let w = i.windows.remove(at);
            i.windows.insert(0, w);
        }
    }

    /// The window is gone: returns the ids of the documents it held.
    pub fn remove(&self, label: &str) -> Vec<String> {
        let mut i = self.lock();
        if let Some(w) = i.windows.iter().find(|w| w.label == label) {
            i.last_root = Some(w.root.clone());
        }
        i.windows.retain(|w| w.label != label);
        i.opened.retain(|l| l != label);
        i.shown.remove(label);
        let ids: Vec<String> = i
            .docs
            .iter()
            .filter(|(_, l)| *l == label)
            .map(|(id, _)| id.clone())
            .collect();
        for id in &ids {
            i.docs.remove(id);
        }
        ids
    }

    /// Windows, most recently focused first.
    pub fn order(&self) -> Vec<WindowInfo> {
        self.lock().windows.clone()
    }

    /// The window bar's items, in opening order.
    pub fn bar(&self) -> Vec<BarItem> {
        let i = self.lock();
        i.opened
            .iter()
            .filter_map(|l| {
                let w = i.windows.iter().find(|w| &w.label == l)?;
                let shown = i.shown.get(l).cloned().unwrap_or_default();
                Some(BarItem {
                    label: l.clone(),
                    root: w.root.to_string_lossy().into_owned(),
                    title: shown.title,
                    file: shown.file,
                })
            })
            .collect()
    }

    /// Moves window `label` to index `to` of the bar (a drag, §10), `to`
    /// counted without it: whether the order changed.
    pub fn move_in_bar(&self, label: &str, to: usize) -> bool {
        let mut i = self.lock();
        let Some(at) = i.opened.iter().position(|l| l == label) else {
            return false;
        };
        let l = i.opened.remove(at);
        let to = to.min(i.opened.len());
        i.opened.insert(to, l);
        at != to
    }

    /// Window `label` shows `title` / `file`: whether that changed its bar item.
    pub fn set_shown(&self, label: &str, title: &str, file: Option<&str>) -> bool {
        let new = Shown {
            title: title.to_owned(),
            file: file.filter(|f| !f.is_empty()).map(str::to_owned),
        };
        let mut i = self.lock();
        if i.shown.get(label) == Some(&new) {
            return false;
        }
        i.shown.insert(label.to_owned(), new);
        true
    }

    pub fn root(&self, label: &str) -> Option<PathBuf> {
        self.lock()
            .windows
            .iter()
            .find(|w| w.label == label)
            .map(|w| w.root.clone())
    }

    /// "Open Other Folder…" (§4.3).
    pub fn set_root(&self, label: &str, root: PathBuf) {
        if let Some(w) = self.lock().windows.iter_mut().find(|w| w.label == label) {
            w.root = root;
        }
    }

    pub fn last_focused(&self) -> Option<String> {
        self.lock().windows.first().map(|w| w.label.clone())
    }

    /// Root of the last closed window (§13.1 keep running).
    pub fn last_root(&self) -> Option<PathBuf> {
        self.lock().last_root.clone()
    }

    pub fn is_empty(&self) -> bool {
        self.lock().windows.is_empty()
    }

    /// Document `id` is shown by window `label` (opened, or moved there).
    pub fn doc_in(&self, id: &str, label: &str) {
        self.lock().docs.insert(id.to_owned(), label.to_owned());
    }

    pub fn doc_closed(&self, id: &str) {
        self.lock().docs.remove(id);
    }
}

/// Where a request's documents go.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Choice {
    Window(String),
    New,
}

/// What a request asks for, for `choose`.
#[derive(Debug, Clone, Copy, Default)]
pub struct Ask<'a> {
    /// The first file of the request (several files go to one window).
    pub path: Option<&'a Path>,
    /// The window already showing that file, if any.
    pub open_in: Option<&'a str>,
    /// Stdin only (no file): an untitled tab.
    pub untitled: bool,
    pub new_window: bool,
    pub reuse_window: bool,
}

/// The window rules of §3, on the windows in focus order: `-n` → new; a file
/// already open → its window; `-r` → last focused; else the last focused
/// window whose root contains the file; an untitled tab (stdin) → the last
/// focused window; else (or nothing matches) a new one.
pub fn choose(order: &[WindowInfo], ask: Ask<'_>) -> Choice {
    if ask.new_window {
        return Choice::New;
    }
    if let Some(l) = ask.open_in {
        return Choice::Window(l.to_owned());
    }
    let last = || order.first().map(|w| Choice::Window(w.label.clone()));
    if ask.reuse_window || (ask.untitled && ask.path.is_none()) {
        return last().unwrap_or(Choice::New);
    }
    ask.path
        .and_then(|p| order.iter().find(|w| p.starts_with(&w.root)))
        .map_or(Choice::New, |w| Choice::Window(w.label.clone()))
}

/// Root folder of a window first opened on `file` (§4.1): the git repository
/// containing it (a `.git` folder, or file for worktrees), else its folder.
pub fn root_for(file: &Path, has_git: impl Fn(&Path) -> bool) -> PathBuf {
    let folder = file.parent().unwrap_or(file);
    folder
        .ancestors()
        .find(|d| has_git(d))
        .unwrap_or(folder)
        .to_path_buf()
}

/// `.git` exists in `dir`.
pub fn git_marker(dir: &Path) -> bool {
    dir.join(".git").exists()
}

/// The user's home folder.
pub fn home() -> PathBuf {
    std::env::var_os("HOME").map_or_else(|| PathBuf::from("/"), PathBuf::from)
}

/// `dir` is the home folder, or one above it: too big a root to take, or to
/// index, unless asked for.
pub fn holds_home(dir: &Path) -> bool {
    let home = home();
    home.starts_with(dir) || home.canonicalize().is_ok_and(|h| h.starts_with(dir))
}

/// Root of a window without a file: the command's folder; `last()`, else the
/// home folder, for an app launched from the Finder / Dock (cwd `/`).
pub fn root_for_folder(cwd: &Path, last: impl FnOnce() -> Option<PathBuf>) -> PathBuf {
    if cwd == Path::new("/") || cwd.as_os_str().is_empty() {
        return last().unwrap_or_else(home);
    }
    cwd.to_path_buf()
}

/// A folder to open again without being asked for by name: still there, and
/// not the home folder (a launch that fell back to it would make it stick).
pub fn reopenable(dir: &Path) -> bool {
    !holds_home(dir) && dir.is_dir()
}

/// The last folder used (`folders`: most recent first) that is `reopenable`.
pub fn last_folder<'a>(folders: impl IntoIterator<Item = &'a str>) -> Option<PathBuf> {
    folders
        .into_iter()
        .map(PathBuf::from)
        .find(|f| reopenable(f))
}

/// Cascade step (logical px): a new window at the same place as another moves
/// down-right by this much.
pub const CASCADE: f64 = 22.0;

/// `g` moved down-right until no window in `taken` (top-left corners) is at
/// the same place (within 2 px).
pub fn cascade(g: Geometry, taken: &[(f64, f64)]) -> Geometry {
    let mut out = g;
    for _ in 0..50 {
        let clash = taken
            .iter()
            .any(|(x, y)| (x - out.x).abs() < 2.0 && (y - out.y).abs() < 2.0);
        if !clash {
            break;
        }
        out.x += CASCADE;
        out.y += CASCADE;
    }
    out
}

/// A monitor's work area in logical px: x, y, width, height.
pub type Screen = (f64, f64, f64, f64);

/// The left part of the title bar of `g` is on one of the screens (a window
/// remembered on a monitor that's gone is not moved there, decision 08).
pub fn title_bar_on_screen(g: &Geometry, screens: &[Screen]) -> bool {
    let (x, y) = (g.x + 40.0, g.y + 10.0);
    screens
        .iter()
        .any(|(sx, sy, w, h)| x >= *sx && x < sx + w && y >= *sy && y < sy + h)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn w(label: &str, root: &str) -> WindowInfo {
        WindowInfo {
            label: label.into(),
            root: root.into(),
        }
    }

    fn ask(path: &str) -> Ask<'_> {
        Ask {
            path: Some(Path::new(path)),
            ..Ask::default()
        }
    }

    #[test]
    fn last_focused_window_whose_root_contains_the_file() {
        // Nested roots: the most recently focused one wins.
        let order = [w("w-2", "/r/sub"), w("w-1", "/r"), w("w-3", "/other")];
        assert_eq!(
            choose(&order, ask("/r/sub/a.md")),
            Choice::Window("w-2".into())
        );
        assert_eq!(choose(&order, ask("/r/b.md")), Choice::Window("w-1".into()));
        let order = [w("w-1", "/r"), w("w-2", "/r/sub")];
        assert_eq!(
            choose(&order, ask("/r/sub/a.md")),
            Choice::Window("w-1".into())
        );
        // `/r` doesn't contain `/rx/…` (components, not string prefix).
        assert_eq!(choose(&order, ask("/rx/a.md")), Choice::New);
        assert_eq!(choose(&[], ask("/r/a.md")), Choice::New);
    }

    #[test]
    fn flags_and_open_files() {
        let order = [w("w-1", "/r"), w("w-2", "/x")];
        let n = Ask {
            new_window: true,
            open_in: Some("w-2"),
            ..ask("/r/a.md")
        };
        assert_eq!(choose(&order, n), Choice::New);
        let r = Ask {
            reuse_window: true,
            ..ask("/elsewhere/a.md")
        };
        assert_eq!(choose(&order, r), Choice::Window("w-1".into()));
        assert_eq!(choose(&[], r), Choice::New);
        // Already open in a tab: that window, whatever the roots.
        let open = Ask {
            open_in: Some("w-2"),
            ..ask("/r/a.md")
        };
        assert_eq!(choose(&order, open), Choice::Window("w-2".into()));
        // Stdin alone: the last focused window.
        let stdin = Ask {
            untitled: true,
            ..Ask::default()
        };
        assert_eq!(choose(&order, stdin), Choice::Window("w-1".into()));
        assert_eq!(choose(&[], stdin), Choice::New);
    }

    #[test]
    fn roots() {
        let git = |d: &Path| d == Path::new("/repo");
        assert_eq!(
            root_for(Path::new("/repo/docs/a.md"), git),
            PathBuf::from("/repo")
        );
        assert_eq!(
            root_for(Path::new("/repo/a.md"), git),
            PathBuf::from("/repo")
        );
        assert_eq!(
            root_for(Path::new("/plain/x/a.md"), git),
            PathBuf::from("/plain/x")
        );
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("p/.git")).unwrap();
        std::fs::create_dir_all(dir.path().join("p/d")).unwrap();
        assert_eq!(
            root_for(&dir.path().join("p/d/a.md"), git_marker),
            dir.path().join("p")
        );
        let last = || Some(PathBuf::from("/last"));
        assert_eq!(root_for_folder(Path::new("/w"), last), PathBuf::from("/w"));
        assert_eq!(
            root_for_folder(Path::new("/"), last),
            PathBuf::from("/last")
        );
        assert_eq!(root_for_folder(Path::new("/"), || None), home());
    }

    #[test]
    fn last_folder_skips_home_and_missing_ones() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b) = (dir.path().join("a"), dir.path().join("b"));
        std::fs::create_dir_all(&a).unwrap();
        std::fs::create_dir_all(&b).unwrap();
        let home = home();
        let gone = dir.path().join("gone");
        let all = [&home, &gone, &b, &a].map(|p| p.to_str().unwrap());
        assert_eq!(last_folder(all), Some(b.clone()));
        assert_eq!(last_folder(all[..2].iter().copied()), None);
        assert!(holds_home(&home) && holds_home(Path::new("/")));
        assert!(!holds_home(&home.join("notes")) && !holds_home(&a));
    }

    #[test]
    fn registry_focus_order_and_documents() {
        let ws = Windows::default();
        let a = ws.next_label();
        let b = ws.next_label();
        assert_eq!((a.as_str(), b.as_str()), ("w-1", "w-2"));
        ws.add(&a, "/a".into());
        ws.add(&b, "/b".into());
        assert_eq!(ws.last_focused().as_deref(), Some("w-2"));
        ws.focused(&a);
        assert_eq!(ws.last_focused().as_deref(), Some("w-1"));
        ws.doc_in("d1", &a);
        ws.doc_in("d2", &b);
        ws.doc_in("d3", &a);
        ws.doc_closed("d3");
        assert_eq!(ws.remove(&a), vec!["d1".to_owned()]);
        assert_eq!(ws.order(), vec![w("w-2", "/b")]);
        assert_eq!(ws.root("w-2"), Some(PathBuf::from("/b")));
    }

    #[test]
    fn bar_in_opening_order_across_focus_changes() {
        let ws = Windows::default();
        for (l, r) in [("w-1", "/a"), ("w-2", "/b"), ("w-3", "/c")] {
            ws.add(l, r.into());
        }
        ws.focused("w-1");
        ws.focused("w-2");
        let labels = |ws: &Windows| ws.bar().into_iter().map(|b| b.label).collect::<Vec<_>>();
        assert_eq!(labels(&ws), ["w-1", "w-2", "w-3"]);
        assert!(ws.set_shown("w-3", "a.md — c", Some("/c/a.md")));
        assert!(!ws.set_shown("w-3", "a.md — c", Some("/c/a.md")));
        assert!(ws.set_shown("w-3", "● a.md — c", Some("/c/a.md")));
        ws.set_root("w-2", "/z".into());
        ws.remove("w-2");
        let bar = ws.bar();
        assert_eq!(labels(&ws), ["w-1", "w-3"]);
        assert_eq!(bar[1].root, "/c");
        assert_eq!(bar[1].file.as_deref(), Some("/c/a.md"));
        assert_eq!(bar[0].file, None);
        ws.add("w-4", "/d".into());
        assert_eq!(labels(&ws), ["w-1", "w-3", "w-4"]);
        assert!(ws.move_in_bar("w-4", 0));
        assert_eq!(labels(&ws), ["w-4", "w-1", "w-3"]);
        assert!(!ws.move_in_bar("w-4", 0));
        assert!(ws.move_in_bar("w-4", 9));
        assert_eq!(labels(&ws), ["w-1", "w-3", "w-4"]);
        assert!(!ws.move_in_bar("w-9", 0));
    }

    #[test]
    fn cascade_and_screens() {
        let g = Geometry {
            x: 100.0,
            y: 50.0,
            width: 800.0,
            height: 600.0,
        };
        assert_eq!(cascade(g, &[]), g);
        let c = cascade(g, &[(100.0, 50.0), (122.0, 72.0), (400.0, 400.0)]);
        assert_eq!((c.x, c.y), (144.0, 94.0));
        let screens = [(0.0, 0.0, 1440.0, 900.0)];
        assert!(title_bar_on_screen(&g, &screens));
        let gone = Geometry { x: 2000.0, ..g };
        assert!(!title_bar_on_screen(&gone, &screens));
    }
}
