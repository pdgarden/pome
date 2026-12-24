//! The finder's commands (FINDER_SPEC §12), off the main thread. The root is
//! always the calling window's, never an argument.

use super::create::Plan;
use super::filter::Rules;
use super::preview::Preview;
use super::registry::Registry;
use super::{Finder, Place, Reply, Status, external, paths, root_around};
use crate::app_commands::SettingsService;
use crate::logs;
use crate::state::StateStore;
use crate::windows::Windows;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{Emitter, Manager, State, WebviewWindow};

/// Sent to a window when its root's files or index changed: its finder runs
/// its query again and drops its previews. Listen to it on the window
/// (`getCurrentWebviewWindow().listen`): a global listener hears the events
/// of every window.
const CHANGED: &str = "finder-changed";

/// The finder of the window's root, started if needed.
fn finder(window: &WebviewWindow) -> Result<Arc<Finder>, String> {
    let label = window.label();
    let windows = window.state::<Windows>();
    let root = windows.root(label).ok_or("no root for this window")?;
    let rules = Rules::from_settings(&window.state::<SettingsService>().current());
    let registry = window.state::<Registry>();
    let app = window.app_handle().clone();
    let finder = registry.finder(label, &root, &rules, move |label| {
        let _ = app.emit_to(label, CHANGED, ());
    });
    // Closed meanwhile: `window_destroyed` released it before we registered.
    if windows.root(label).is_none() {
        registry.release(label);
    }
    Ok(finder)
}

/// The rows for `query`, without its `:line` suffix; not called for headings
/// (`@`). `search`: everywhere, else browsed. `current`: the active tab's file, `open`: every tab's (absolute).
#[tauri::command(async)]
pub fn finder_query(
    window: WebviewWindow,
    store: State<'_, StateStore>,
    query: String,
    search: bool,
    show_all: bool,
    current: Option<String>,
    open: Vec<String>,
) -> Result<Reply, String> {
    let recent = store.snapshot().recent;
    let finder = finder(&window)?;
    let mut reply = finder.query(&query, search, show_all, &recent, current.as_deref());
    finder.tag_open(&mut reply.rows, &open);
    Ok(reply)
}

/// The preview of a row; an error is the message to show in its place.
#[tauri::command(async)]
pub fn finder_preview(
    window: WebviewWindow,
    path: String,
    show_all: bool,
) -> Result<Preview, String> {
    finder(&window)?.preview(&path, show_all)
}

/// Starts nothing: all zeros before the first query on this root.
#[tauri::command(async)]
pub fn finder_status(window: WebviewWindow, registry: State<'_, Registry>) -> Status {
    registry
        .existing(window.label())
        .map_or_else(Status::default, |f| f.status())
}

/// A row's path under the window's root as it was given (not canonical: tabs,
/// recent files and titles keep one spelling), if it is still there.
fn row_path(window: &WebviewWindow, path: &str) -> Result<PathBuf, String> {
    let root = window
        .state::<Windows>()
        .root(window.label())
        .ok_or("no root for this window")?;
    let rel = paths::normalize(path)?;
    let abs = paths::to_abs(&root, &rel);
    if abs.is_file() {
        Ok(abs)
    } else {
        Err(format!("{rel} no longer exists"))
    }
}

/// The absolute path to open a row with: the one of the tab already showing
/// that file (`open`: the window's tabs), if any.
#[tauri::command(async)]
pub fn finder_path(
    window: WebviewWindow,
    path: String,
    open: Vec<String>,
) -> Result<String, String> {
    let abs = row_path(&window, &path)?;
    let real = abs.canonicalize().ok();
    let tab = open
        .into_iter()
        .find(|p| real.is_some() && PathBuf::from(p).canonicalize().ok() == real);
    Ok(tab.unwrap_or_else(|| abs.to_string_lossy().into_owned()))
}

/// `Enter` on a file pome doesn't edit (§7): `true` = opened in its default
/// app, `false` = one the OS would run, shown in the file manager instead.
#[tauri::command(async)]
pub fn finder_open_external(window: WebviewWindow, path: String) -> Result<bool, String> {
    external::open(&row_path(&window, &path)?)
}

/// Creates what `query` (without its `:line` suffix) names (§6); an error is
/// the reason to show. The query is never logged.
#[tauri::command(async)]
pub fn finder_create(window: WebviewWindow, query: String) -> Result<Plan, String> {
    finder(&window)?.create(&query)
}

/// A [`Place`], and the window's root when it had to change.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Moved {
    #[serde(flatten)]
    place: Place,
    root: Option<String>,
}

/// Where the finder shows the active tab's `file`, or the folder `dir` of an
/// untitled one (§4.4). Outside the root: the root changes with `change_root`,
/// else `None`.
#[tauri::command(async)]
pub fn finder_place(
    window: WebviewWindow,
    file: Option<String>,
    dir: String,
    show_all: bool,
    change_root: bool,
) -> Result<Option<Moved>, String> {
    let place = |f: &Finder| f.place(file.as_deref(), &dir, show_all);
    if let Some(place) = place(&*finder(&window)?) {
        return Ok(Some(Moved { place, root: None }));
    }
    if !change_root {
        return Ok(None);
    }
    let root = root_around(file.as_deref().map(Path::new), Path::new(&dir))?;
    let root = change_window_root(&window, root);
    let place = place(&*finder(&window)?).ok_or("Couldn’t find the current file’s folder")?;
    Ok(Some(Moved {
        place,
        root: Some(root),
    }))
}

/// The past queries on this root, the last one first (§9.2).
#[tauri::command(async)]
pub fn finder_history(
    window: WebviewWindow,
    store: State<'_, StateStore>,
) -> Result<Vec<String>, String> {
    Ok(store.finder_queries(&finder(&window)?.root().to_string_lossy()))
}

/// A file was opened or created with `query`.
#[tauri::command(async)]
pub fn finder_record(
    window: WebviewWindow,
    store: State<'_, StateStore>,
    query: String,
) -> Result<(), String> {
    store.add_finder_query(&finder(&window)?.root().to_string_lossy(), &query);
    Ok(())
}

/// The window's root becomes `root` (canonical): its finder, every window's
/// bar.
fn change_window_root(window: &WebviewWindow, root: PathBuf) -> String {
    let shown = root.to_string_lossy().into_owned();
    window.state::<Windows>().set_root(window.label(), root);
    window.state::<Registry>().release(window.label());
    crate::window::emit_windows(window.app_handle());
    crate::menu::refresh_recent(window.app_handle());
    logs::info(&format!("window root changed ({})", window.label()));
    shown
}

/// "Open Other Folder…" (§4.4): the window's root becomes `root`.
#[tauri::command]
pub fn set_window_root(window: WebviewWindow, root: String) -> Result<String, String> {
    let path = PathBuf::from(&root);
    if !path.is_dir() {
        return Err(format!("{root} isn't a folder"));
    }
    let path = path.canonicalize().unwrap_or(path);
    Ok(change_window_root(&window, path))
}
