//! Tauri commands (spec §13). Every command that touches the file system
//! runs off the main thread (`async`).

use super::create::Created;
use super::preview::Preview;
use super::{Finder, IndexStatus, QueryResult};
use serde::Serialize;
use std::io::Write;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

/// How the app was launched from the terminal.
pub struct Launch {
    /// The file given on the command line (relative to the root).
    pub initial_file: Option<String>,
    /// `--pick`: print the chosen file's path and exit.
    pub pick: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Init {
    root: String,
    root_name: String,
    initial_file: Option<String>,
    pick: bool,
}

#[tauri::command]
pub fn finder_init(finder: State<'_, Finder>, launch: State<'_, Launch>) -> Init {
    Init {
        root: finder.root.to_string_lossy().into_owned(),
        root_name: finder
            .root
            .file_name()
            .map_or_else(|| "/".to_owned(), |n| n.to_string_lossy().into_owned()),
        initial_file: launch.initial_file.clone(),
        pick: launch.pick,
    }
}

#[tauri::command(async)]
pub fn finder_query(
    finder: State<'_, Finder>,
    query: String,
    show_all: bool,
    current: Option<String>,
) -> QueryResult {
    finder.query(&query, show_all, current.as_deref())
}

#[tauri::command(async)]
pub fn finder_preview(finder: State<'_, Finder>, path: String) -> Result<Preview, String> {
    finder.preview(&path)
}

#[tauri::command(async)]
pub fn finder_create(finder: State<'_, Finder>, query: String) -> Result<Created, String> {
    finder.create(&query)
}

#[tauri::command(async)]
pub fn finder_record_open(finder: State<'_, Finder>, path: String) {
    finder.record_open(&path);
}

#[tauri::command]
pub fn finder_status(finder: State<'_, Finder>) -> IndexStatus {
    finder.status()
}

/// The stand-in editor's "open file".
#[tauri::command(async)]
pub fn finder_read_file(finder: State<'_, Finder>, path: String) -> Result<String, String> {
    finder.read_file(&path)
}

/// A non-markdown file: the OS default application (§7).
#[tauri::command(async)]
pub fn finder_open_external(
    app: AppHandle,
    finder: State<'_, Finder>,
    path: String,
) -> Result<(), String> {
    let abs = super::paths::resolve_inside(&finder.root, &path)?;
    if !abs.exists() {
        return Err(format!("{path} no longer exists"));
    }
    app.opener()
        .open_path(abs.to_string_lossy(), None::<&str>)
        .map_err(|e| format!("Couldn't open {path}: {e}"))
}

/// `--pick`: prints the absolute path of `path` and exits 0, or exits 1
/// without a path (cancelled).
#[tauri::command]
pub fn finder_pick(app: AppHandle, finder: State<'_, Finder>, path: Option<String>) {
    match path.and_then(|p| super::paths::resolve_inside(&finder.root, &p).ok()) {
        Some(abs) => {
            let mut out = std::io::stdout();
            let _ = writeln!(out, "{}", abs.display());
            let _ = out.flush();
            app.exit(0);
        }
        None => app.exit(1),
    }
}
