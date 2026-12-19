//! The finder's commands (FINDER_SPEC §12), off the main thread. The root is
//! always the calling window's, never an argument.

use super::filter::Rules;
use super::preview::Preview;
use super::registry::Registry;
use super::{Finder, Reply, Status};
use crate::app_commands::SettingsService;
use crate::state::StateStore;
use crate::windows::Windows;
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
/// (`@`). `current`: the active tab's file (absolute).
#[tauri::command(async)]
pub fn finder_query(
    window: WebviewWindow,
    store: State<'_, StateStore>,
    query: String,
    show_all: bool,
    current: Option<String>,
) -> Result<Reply, String> {
    let recent = store.snapshot().recent;
    Ok(finder(&window)?.query(&query, show_all, &recent, current.as_deref()))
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
