//! Open Recent (EDITOR_SPEC §4.2): the folders whose windows were closed, for
//! `Mod+R` and, with the recent files, File → Open Recent; "Reopen Closed
//! Window" (§4.1). A folder opens as `pome dir/` does (`requests.rs`).
//!
//! The disk is read here (folders and files still there): never on the main
//! thread, one of them may be on a slow network volume.

use crate::app_commands::SettingsService;
use crate::state::{FolderTabs, StateStore};
use crate::windows::{self, Windows};
use crate::{cli, menu, requests};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use tauri::{AppHandle, Manager};

/// Folders listed, of the 50 remembered.
pub const MAX_CLOSED_FOLDERS: usize = 10;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ClosedFolder {
    pub path: String,
    /// Tabs it would open with (files still there); 0 with
    /// `app.restoreFolderTabs` off.
    pub tabs: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Recent {
    /// Closed last first.
    pub folders: Vec<ClosedFolder>,
    /// Most recent first.
    pub files: Vec<String>,
}

/// The folders of `saved` (closed last first) to offer: no window is rooted
/// there (`open`), still on the disk, not the home folder or one above it.
fn closed_folders<'a>(
    saved: &'a [FolderTabs],
    open: &'a [PathBuf],
) -> impl Iterator<Item = &'a FolderTabs> {
    saved
        .iter()
        .filter(|f| !open.iter().any(|o| o == Path::new(&f.root)))
        .filter(|f| windows::reopenable(Path::new(&f.root)))
}

fn open_roots(app: &AppHandle) -> Vec<PathBuf> {
    let order = app.state::<Windows>().order();
    order.into_iter().map(|w| w.root).collect()
}

/// The folders to offer. Reads the disk: not on the main thread.
fn folders(app: &AppHandle) -> Vec<ClosedFolder> {
    let state = app.state::<StateStore>().snapshot();
    let restore = app
        .state::<SettingsService>()
        .current()
        .bool("app.restoreFolderTabs");
    let is_file = |p: &str| cli::kind_on_disk(Path::new(p)) == cli::Kind::File;
    closed_folders(&state.folders, &open_roots(app))
        .take(MAX_CLOSED_FOLDERS)
        .map(|f| ClosedFolder {
            path: f.root.clone(),
            tabs: if restore {
                requests::folder_tabs(f, is_file).0.len()
            } else {
                0
            },
        })
        .collect()
}

/// What File → Open Recent lists. Reads the disk: not on the main thread.
pub fn list(app: &AppHandle) -> Recent {
    let state = app.state::<StateStore>().snapshot();
    Recent {
        folders: folders(app),
        files: state
            .recent
            .into_iter()
            .filter(|p| Path::new(p).is_file())
            .collect(),
    }
}

/// One folder at a time: a command repeated quickly must see the window the
/// first one opened. Never taken on the main thread (opening waits for it).
static OPENING: Mutex<()> = Mutex::new(());

/// Opens a listed folder, or focuses its window if it got one meanwhile;
/// `false` if it is gone. Not on the main thread.
pub fn open_folder(app: &AppHandle, folder: &Path) -> bool {
    let _one = OPENING.lock().unwrap_or_else(PoisonError::into_inner);
    if !folder.is_dir() {
        menu::refresh_recent(app);
        return false;
    }
    requests::open_folder(app, folder);
    true
}

/// "Reopen Closed Window": the first folder of the list; `false` with none.
/// Not on the main thread.
pub fn reopen_closed(app: &AppHandle) -> bool {
    let _one = OPENING.lock().unwrap_or_else(PoisonError::into_inner);
    let state = app.state::<StateStore>().snapshot();
    let open = open_roots(app);
    let Some(f) = closed_folders(&state.folders, &open).next() else {
        return false;
    };
    requests::open_folder(app, Path::new(&f.root));
    true
}

/// "Clear Recently Opened" (palette and menu).
pub fn clear(app: &AppHandle) {
    app.state::<StateStore>().clear_recent();
    menu::refresh_recent(app);
}

#[tauri::command(async)]
pub fn recent_folders(app: AppHandle) -> Vec<ClosedFolder> {
    folders(&app)
}

#[tauri::command(async)]
pub fn open_recent_folder(app: AppHandle, path: String) -> bool {
    open_folder(&app, Path::new(&path))
}

#[tauri::command(async)]
pub fn reopen_closed_window(app: AppHandle) -> bool {
    reopen_closed(&app)
}

#[tauri::command]
pub fn clear_recent(app: AppHandle) {
    clear(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn saved(root: &Path) -> FolderTabs {
        FolderTabs {
            root: root.to_string_lossy().into_owned(),
            tabs: Vec::new(),
            active: None,
        }
    }

    #[test]
    fn closed_folders_without_open_missing_or_home_ones() {
        let dir = tempfile::tempdir().unwrap();
        let sub = |n: &str| {
            let d = dir.path().join(n);
            std::fs::create_dir_all(&d).unwrap();
            d
        };
        let (a, b, open) = (sub("a"), sub("été: b"), sub("open"));
        let gone = dir.path().join("gone");
        let all = [&open, &b, &windows::home(), Path::new("/"), &gone, &a].map(saved);
        let roots = [open.clone()];
        let got: Vec<&str> = closed_folders(&all, &roots)
            .map(|f| f.root.as_str())
            .collect();
        assert_eq!(got, [b.to_str().unwrap(), a.to_str().unwrap()]);
        // Its window closed: back in the list, first.
        assert_eq!(
            closed_folders(&all, &[]).next().map(|f| f.root.as_str()),
            open.to_str()
        );
        assert!(closed_folders(&[], &[]).next().is_none());
    }
}
