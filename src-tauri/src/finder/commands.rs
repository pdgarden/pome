//! The finder's commands (FINDER_SPEC §12), off the main thread. The root is
//! always the calling window's, never an argument.

use super::filter::Rules;
use super::preview::Preview;
use super::registry::Registry;
use super::{Finder, Reply, Status, external, paths};
use crate::app_commands::SettingsService;
use crate::logs;
use crate::state::StateStore;
use crate::windows::Windows;
use std::path::PathBuf;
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
/// (`@`). `current`: the active tab's file, `open`: every tab's (absolute).
#[tauri::command(async)]
pub fn finder_query(
    window: WebviewWindow,
    store: State<'_, StateStore>,
    query: String,
    show_all: bool,
    current: Option<String>,
    open: Vec<String>,
) -> Result<Reply, String> {
    let recent = store.snapshot().recent;
    let finder = finder(&window)?;
    let mut reply = finder.query(&query, show_all, &recent, current.as_deref());
    finder.tag_open(&mut reply.rows, &open);
    Ok(reply)
}

/// The preview of a row; an error is the message to show in its place.
#[tauri::command(async)]
pub fn finder_preview(window: WebviewWindow, path: String) -> Result<Preview, String> {
    finder(&window)?.preview(&path)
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

/// "Open Other Folder…" (§4.4): the window's root becomes `root`.
#[tauri::command]
pub fn set_window_root(
    window: WebviewWindow,
    registry: State<'_, Registry>,
    windows: State<'_, Windows>,
    root: String,
) -> Result<String, String> {
    let path = PathBuf::from(&root);
    if !path.is_dir() {
        return Err(format!("{root} isn't a folder"));
    }
    let path = path.canonicalize().unwrap_or(path);
    windows.set_root(window.label(), path.clone());
    registry.release(window.label());
    crate::window::emit_windows(window.app_handle());
    logs::info(&format!("window root changed ({})", window.label()));
    Ok(path.to_string_lossy().into_owned())
}
