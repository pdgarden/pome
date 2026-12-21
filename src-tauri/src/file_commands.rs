//! Tauri commands over the file layer (`files/`): save, read (reload,
//! reopen with encoding, disk version), watching per (window, document),
//! crash backups.

use crate::document::Document;
use crate::files::backup::{self, Backup, Backups};
use crate::files::watch::{FileEvent, FileWatcher};
use crate::files::{content_hash, encoding, save};
use crate::perf;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Mutex, PoisonError};
use tauri::{AppHandle, Emitter, EventTarget, Manager};

/// Window label and document id (a tab, step 22).
type DocKey = (String, String);

/// The watchers of the open documents, per (window, document).
pub struct FileState {
    pub backups: Backups,
    watchers: Mutex<HashMap<DocKey, FileWatcher>>,
}

/// `file-changed` event payload (§4.4).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FileChanged {
    /// Document id.
    id: String,
    path: String,
    /// `changed` or `deleted`.
    kind: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    /// The backup key of the document now that it has this path.
    backup_key: String,
    /// It is (now) pome's own `settings.json` / `keybindings.json` (§11).
    config_file: Option<crate::app_commands::ConfigFile>,
}

impl FileState {
    pub fn new(backups: Backups) -> Self {
        Self {
            backups,
            watchers: Mutex::new(HashMap::new()),
        }
    }

    fn watchers(&self) -> std::sync::MutexGuard<'_, HashMap<DocKey, FileWatcher>> {
        self.watchers.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The document was closed.
    pub fn unwatch(&self, label: &str, id: &str) {
        self.watchers().remove(&(label.to_owned(), id.to_owned()));
    }

    /// The window and document showing the file at `path`, if any (§3: a
    /// file already open focuses its tab).
    pub fn window_of(&self, path: &Path) -> Option<(String, String)> {
        self.watchers()
            .iter()
            .find(|(_, w)| w.path() == path)
            .map(|(k, _)| k.clone())
    }

    /// The window is gone: stop watching its documents.
    pub fn unwatch_window(&self, label: &str) {
        self.watchers().retain(|(l, _), _| l != label);
    }

    /// Number of watched documents (tests).
    #[cfg(test)]
    fn watched(&self) -> usize {
        self.watchers().len()
    }

    /// Starts (or replaces) the watcher of document `id` of `label`.
    pub fn watch(&self, app: &AppHandle, label: &str, id: &str, path: &Path, known: Option<u64>) {
        let app = app.clone();
        let target = EventTarget::webview_window(label);
        self.watch_with(label, id, path, known, move |payload| {
            if let Err(e) = app.emit_to(target.clone(), "file-changed", payload) {
                crate::logs::warn(&format!("file-changed event: {e}"));
            }
        });
    }

    fn watch_with(
        &self,
        label: &str,
        id: &str,
        path: &Path,
        known: Option<u64>,
        emit: impl Fn(FileChanged) + Send + 'static,
    ) {
        let shown = path.to_string_lossy().into_owned();
        let doc = id.to_owned();
        let watcher = FileWatcher::new(path, known, move |event| {
            let kind = match event {
                FileEvent::Changed => "changed",
                FileEvent::Deleted => "deleted",
            };
            perf::log(&format!("file {kind} on disk"));
            emit(FileChanged {
                id: doc.clone(),
                path: shown.clone(),
                kind,
            });
        });
        let key = (label.to_owned(), id.to_owned());
        match watcher {
            Ok(w) => {
                self.watchers().insert(key, w);
            }
            Err(e) => {
                // Not fatal: the document just isn't watched.
                crate::logs::warn(&format!("can't watch a file: {e}"));
                self.watchers().remove(&key);
            }
        }
    }
}

/// Encodes and writes the editor text (line endings already applied by the
/// frontend), recording its hash first so the watcher ignores this save.
#[tauri::command]
pub async fn save_document(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, FileState>,
    id: String,
    path: String,
    text: String,
    encoding: String,
    bom: bool,
) -> Result<Saved, String> {
    let enc = encoding::lookup(&encoding).ok_or_else(|| format!("unknown encoding {encoding}"))?;
    let bytes = encoding::encode(&text, enc, bom)?;
    let hash = content_hash(&bytes);
    let label = window.label();
    let key = (label.to_owned(), id.clone());
    let watched = {
        let watchers = state.watchers();
        watchers
            .get(&key)
            .filter(|w| w.path() == Path::new(&path))
            .map(|w| (w.known.clone(), w.known.get()))
    };
    if let Some((known, _)) = &watched {
        known.set(Some(hash));
    }
    let app = window.app_handle();
    if let Some(config) = crate::app_commands::config_file(app, Path::new(&path)) {
        crate::app_commands::own_write(app, config, hash);
    }
    let method = save::write_file(Path::new(&path), &bytes).map_err(|e| {
        if let Some((known, before)) = &watched {
            known.set(*before);
        }
        e.to_string()
    })?;
    perf::log(&format!("saved ({method:?}, {} bytes)", bytes.len()));
    if window.state::<crate::state::StateStore>().add_recent(&path) {
        crate::menu::refresh_recent(window.app_handle());
    }
    if watched.is_none() {
        // First save or Save As: the new file is watched, its folder serves
        // the preview's images.
        state.watch(
            window.app_handle(),
            label,
            &id,
            Path::new(&path),
            Some(hash),
        );
        window.state::<crate::resources::ResourceRoots>().set(
            label,
            &id,
            crate::open::document_folder(&path),
        );
    }
    Ok(Saved {
        backup_key: backup::key_for_path(&path),
        config_file: crate::app_commands::config_file(window.app_handle(), Path::new(&path)),
    })
}

/// Reads a file again: reload after an external change, "Reopen with
/// encoding…", "Open disk version". `encoding` = `None`: by BOM / UTF-8.
#[tauri::command]
pub async fn read_document(path: String, encoding: Option<String>) -> Result<Document, String> {
    let forced = match encoding.as_deref() {
        Some(label) => {
            Some(encoding::lookup(label).ok_or_else(|| format!("unknown encoding {label}"))?)
        }
        None => None,
    };
    Ok(Document::load(Path::new(&path), forced))
}

#[tauri::command]
pub async fn write_backup(
    state: tauri::State<'_, FileState>,
    backup: Backup,
) -> Result<(), String> {
    state.backups.write(&backup).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn remove_backup(state: tauri::State<'_, FileState>, key: String) -> Result<(), String> {
    state.backups.remove(&key).map_err(|e| e.to_string())
}

/// `.editorconfig` properties for `path` (after Save As, §5.4).
#[tauri::command]
pub fn editorconfig_for(path: String) -> crate::files::editorconfig::EditorConfig {
    crate::files::editorconfig::lookup(Path::new(&path))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    #[test]
    fn watchers_per_window_and_document() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.md");
        let b = dir.path().join("b.md");
        std::fs::write(&a, "a").unwrap();
        std::fs::write(&b, "b").unwrap();
        let state = FileState::new(Backups::new(dir.path().join("backups")));
        let (tx, rx) = mpsc::channel::<(String, &'static str)>();
        for (id, path) in [("d1", &a), ("d2", &b)] {
            let tx = tx.clone();
            let known = Some(content_hash(&std::fs::read(path).unwrap()));
            state.watch_with("main", id, path, known, move |c| {
                let _ = tx.send((c.id, c.kind));
            });
        }
        state.watch_with("other", "d3", &a, None, |_| {});
        assert_eq!(state.watched(), 3);
        std::fs::write(&b, "changed").unwrap();
        let (id, kind) = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!((id.as_str(), kind), ("d2", "changed"));
        // Closing a tab stops its watcher only.
        state.unwatch("main", "d2");
        assert_eq!(state.watched(), 2);
        state.unwatch_window("main");
        assert_eq!(state.watched(), 1);
    }
}
