//! Opening documents (EDITOR_SPEC §4.2): each tab's document is prepared here
//! — the file read, its crash backup, its `.editorconfig` — and registered for
//! its window: watched (§4.4), its folder allowed to the preview (§7), added
//! to the recent files (§11). At startup for the command line's paths
//! (`initial_document`), then by `open_documents` (open dialog, new tab,
//! links); `close_document` undoes the registration.

use crate::app_commands::{self, ConfigFile};
use crate::cli::{self, Cli};
use crate::document::{Document, Eol, Origin};
use crate::file_commands::FileState;
use crate::files::backup::{self, Backups};
use crate::files::editorconfig::{self, EditorConfig};
use crate::files::encoding;
use crate::resources::ResourceRoots;
use crate::state::StateStore;
use crate::windows::Windows;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Manager};

/// One document, prepared for a tab.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    /// Document id, unique in this process (`d1`, `d2`…): watchers, preview
    /// resource roots and events are keyed by it.
    pub id: String,
    pub document: Document,
    pub line: Option<u32>,
    pub col: Option<u32>,
    /// `--view` (wins over the remembered view and `defaultView`, §6).
    pub view: Option<cli::View>,
    /// `--readonly` (§5.7).
    pub readonly: bool,
    /// Crash backup key of this buffer (`files/backup.rs`).
    pub backup_key: String,
    /// Unsaved text from a crash backup, restored as a dirty buffer over
    /// `document.text` (§4.2).
    pub restored: Option<String>,
    /// `.editorconfig` properties of the file (§5.4).
    pub editorconfig: EditorConfig,
    /// Remembered state of this file (`file-state.ts`), if any.
    pub file_state: Option<Value>,
    /// "Open disk version" (§4.4): the file this read-only copy was read from.
    pub disk_of: Option<String>,
    /// Text made by pome ("Default Settings", §11): its tab's name.
    pub title: Option<String>,
    /// `file.md#anchor` (a followed link, §7): the heading to go to.
    pub anchor: Option<String>,
    /// A toast once it is open (`pome -` with invalid UTF-8).
    pub notice: Option<String>,
    /// Moved from another window (a dragged-out tab, §4.1): `restored` is its
    /// unsaved text, applied silently; `file_state` has its cursor, folds, view.
    pub moved: bool,
    /// pome's own `settings.json` / `keybindings.json` (§11).
    pub config_file: Option<ConfigFile>,
}

/// A document asked for by the frontend: a file (`path`), or a new untitled
/// buffer (`path` absent).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    pub path: Option<String>,
    pub line: Option<u32>,
    pub col: Option<u32>,
    /// Untitled: its initial (unsaved) text (`pome -`).
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub readonly: bool,
    /// `--view`, or a followed link's view (wins over the remembered one).
    #[serde(default)]
    pub view: Option<cli::View>,
    #[serde(default)]
    pub anchor: Option<String>,
}

static NEXT_ID: AtomicU64 = AtomicU64::new(1);

fn next_id() -> String {
    format!("d{}", NEXT_ID.fetch_add(1, Ordering::Relaxed))
}

/// The folder a document's preview may load files from (§7); an untitled
/// one's is its window's root.
pub fn document_folder(path: &str) -> Option<PathBuf> {
    Path::new(path).parent().map(Path::to_path_buf)
}

/// What the command line asks for: one document per path; without paths,
/// every untitled buffer a crash left behind, else one empty buffer (§4.2).
pub fn startup_documents(cli: &Cli, backups: &Backups) -> Vec<Opened> {
    let mut docs: Vec<Opened> = if cli.targets.is_empty() {
        backups
            .untitled()
            .into_iter()
            .map(|b| {
                let mut doc = Document::untitled();
                apply_backup_format(&mut doc, &b);
                opened(doc, b.key, Some(b.text), EditorConfig::default())
            })
            .collect()
    } else {
        cli.targets
            .iter()
            .map(|t| {
                let mut o = open_path(&t.path, backups);
                o.line = t.line;
                o.col = t.col;
                o
            })
            .collect()
    };
    if docs.is_empty() {
        docs.push(untitled());
    }
    for d in &mut docs {
        d.view = cli.view;
        d.readonly = cli.readonly;
    }
    docs
}

/// The documents of `targets`, in order.
pub fn open_targets(targets: &[Target], backups: &Backups) -> Vec<Opened> {
    targets
        .iter()
        .map(|t| {
            let mut o = match (&t.path, &t.text) {
                (Some(p), _) => open_path(Path::new(p), backups),
                (None, Some(text)) => stdin_document(text.clone(), false),
                (None, None) => untitled(),
            };
            o.line = t.line;
            o.col = t.col;
            o.readonly = t.readonly;
            o.view = t.view;
            o.anchor = t.anchor.clone();
            o
        })
        .collect()
}

/// `pome -` (§3): stdin as a dirty untitled buffer (saved nowhere until Save
/// As); `lossy` = it wasn't valid UTF-8.
pub fn stdin_document(text: String, lossy: bool) -> Opened {
    let mut doc = Document::untitled();
    doc.origin = Origin::Stdin;
    let restored = (!text.is_empty()).then_some(text);
    let mut o = opened(
        doc,
        backup::new_untitled_key(),
        restored,
        EditorConfig::default(),
    );
    if lossy {
        o.notice = Some("Standard input wasn’t valid UTF-8: invalid bytes were replaced.".into());
    }
    o
}

pub fn untitled() -> Opened {
    opened(
        Document::untitled(),
        backup::new_untitled_key(),
        None,
        EditorConfig::default(),
    )
}

fn opened(
    document: Document,
    backup_key: String,
    restored: Option<String>,
    editorconfig: EditorConfig,
) -> Opened {
    Opened {
        id: next_id(),
        document,
        line: None,
        col: None,
        view: None,
        readonly: false,
        backup_key,
        restored,
        editorconfig,
        file_state: None,
        disk_of: None,
        title: None,
        anchor: None,
        notice: None,
        moved: false,
        config_file: None,
    }
}

/// "Open disk version" (§4.4): the content of `path` on disk as a read-only
/// buffer without a path (never watched, saved or backed up).
pub fn disk_version(path: &Path, forced: Option<&'static encoding_rs::Encoding>) -> Opened {
    let mut doc = Document::load(path, forced);
    doc.path = None;
    doc.read_only = true;
    doc.writable = false;
    doc.disk_hash = None;
    let mut o = opened(
        doc,
        backup::new_untitled_key(),
        None,
        EditorConfig::default(),
    );
    o.disk_of = Some(path.to_string_lossy().into_owned());
    o
}

/// A read-only buffer named `title`, made by pome (never watched, saved or
/// backed up).
pub fn generated(title: &str, text: String) -> Opened {
    let mut o = untitled();
    o.document.text = text;
    o.document.read_only = true;
    o.document.writable = false;
    o.title = Some(title.into());
    o
}

/// A tab dragged out of its window (§4.1): the file read again (in the
/// encoding it was shown in), same id and backup key, its unsaved text and
/// state carried over.
pub fn moved_document(
    id: String,
    path: Option<&Path>,
    encoding: Option<&'static encoding_rs::Encoding>,
    backup_key: String,
    text: Option<String>,
    file_state: Option<Value>,
) -> Opened {
    let (document, ec) = match path {
        Some(p) => {
            let mut d = Document::load(p, encoding);
            let ec = editorconfig::lookup(p);
            editorconfig::apply_to_new(&mut d, &ec);
            (d, ec)
        }
        None => (Document::untitled(), EditorConfig::default()),
    };
    let mut o = opened(document, backup_key, text, ec);
    o.id = id;
    o.file_state = file_state;
    o.moved = true;
    o
}

/// A file, with its crash backup if pome didn't close cleanly last time.
fn open_path(path: &Path, backups: &Backups) -> Opened {
    let (mut document, key, restored) = open_file(path, backups);
    let ec = editorconfig::lookup(path);
    editorconfig::apply_to_new(&mut document, &ec);
    opened(document, key, restored, ec)
}

fn open_file(path: &Path, backups: &Backups) -> (Document, String, Option<String>) {
    let key = backup::key_for_path(&path.to_string_lossy());
    let mut doc = Document::load(path, None);
    let Some(b) = backups.read(&key) else {
        return (doc, key, None);
    };
    if b.encoding != doc.encoding
        && let Some(enc) = encoding::lookup(&b.encoding)
    {
        // The backup was made after "Reopen with encoding…".
        doc = Document::load(path, Some(enc));
    }
    if doc.read_only {
        return (doc, key, None); // keep the backup, nothing safe to do with it
    }
    if backup::same_text(&b.text, &doc.text) {
        let _ = backups.remove(&key); // stale: the file already has it
        return (doc, key, None);
    }
    apply_backup_format(&mut doc, &b);
    (doc, key, Some(b.text))
}

/// Line endings / BOM the user had chosen in the lost session.
fn apply_backup_format(doc: &mut Document, b: &backup::Backup) {
    doc.eol = if b.eol == "\r\n" { Eol::Crlf } else { Eol::Lf };
    doc.bom = b.bom;
    if encoding::lookup(&b.encoding).is_some() {
        doc.encoding = b.encoding.clone();
    }
}

/// Registers an opened document for window `label`: watcher, preview
/// resource root (an untitled one gets the window's root), recent files,
/// remembered state.
pub fn register(app: &AppHandle, label: &str, o: &mut Opened) {
    let windows = app.state::<Windows>();
    windows.doc_in(&o.id, label);
    let Some(path) = o.document.path.clone() else {
        if o.disk_of.is_none() {
            app.state::<ResourceRoots>()
                .set(label, &o.id, windows.root(label));
        }
        return;
    };
    o.config_file = app_commands::config_file(app, Path::new(&path));
    app.state::<FileState>()
        .watch(app, label, &o.id, Path::new(&path), o.document.disk_hash);
    app.state::<ResourceRoots>()
        .set(label, &o.id, document_folder(&path));
    let store = app.state::<StateStore>();
    if store.add_recent(&path) {
        crate::menu::refresh_recent(app);
    }
    if !o.moved {
        o.file_state = store.file(&path);
    }
}

/// New tabs (§4.2): files from the open dialog, links, new untitled buffers.
#[tauri::command]
pub async fn open_documents(
    window: tauri::WebviewWindow,
    targets: Vec<Target>,
) -> Result<Vec<Opened>, String> {
    let app = window.app_handle();
    let mut docs = open_targets(&targets, &app.state::<FileState>().backups);
    for d in &mut docs {
        register(app, window.label(), d);
    }
    Ok(docs)
}

/// "Open disk version" (§4.4) as a read-only tab: its preview may load images
/// from the file's folder (§7).
#[tauri::command]
pub async fn open_disk_version(
    window: tauri::WebviewWindow,
    path: String,
    encoding: Option<String>,
) -> Result<Opened, String> {
    let forced = match encoding.as_deref() {
        Some(label) => {
            Some(encoding::lookup(label).ok_or_else(|| format!("unknown encoding {label}"))?)
        }
        None => None,
    };
    let o = disk_version(Path::new(&path), forced);
    window
        .app_handle()
        .state::<ResourceRoots>()
        .set(window.label(), &o.id, document_folder(&path));
    Ok(o)
}

/// A tab was closed: its file is no longer watched or served.
#[tauri::command]
pub fn close_document(
    window: tauri::WebviewWindow,
    files: tauri::State<'_, FileState>,
    roots: tauri::State<'_, ResourceRoots>,
    id: String,
) {
    files.unwatch(window.label(), &id);
    roots.remove(window.label(), &id);
    let app = window.app_handle();
    app.state::<Windows>().doc_closed(&id);
    app.state::<crate::requests::Waits>().closed(&[id], 0);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::backup::Backup;

    fn backup(key: &str, path: Option<&str>, text: &str) -> Backup {
        Backup {
            key: key.into(),
            path: path.map(Into::into),
            text: text.into(),
            encoding: "UTF-8".into(),
            bom: false,
            eol: "\n".into(),
            saved_at: 0,
        }
    }

    fn target(p: &Path) -> Target {
        Target {
            path: Some(p.to_string_lossy().into_owned()),
            ..Target::default()
        }
    }

    #[test]
    fn several_files_missing_file_and_untitled() {
        let dir = tempfile::tempdir().unwrap();
        let backups = Backups::new(dir.path().join("backups"));
        let a = dir.path().join("a.md");
        std::fs::write(&a, "# a\n").unwrap();
        let missing = dir.path().join("new.md");
        let docs = open_targets(
            &[
                Target {
                    line: Some(2),
                    ..target(&a)
                },
                target(&missing),
                Target::default(),
            ],
            &backups,
        );
        assert_eq!(docs.len(), 3);
        assert_eq!(docs[0].document.text, "# a\n");
        assert_eq!(docs[0].line, Some(2));
        assert!(!docs[1].document.exists && !docs[1].document.read_only);
        assert_eq!(docs[2].document.path, None);
        assert!(docs[2].backup_key.starts_with("u-"));
        // Ids are distinct.
        assert!(docs[0].id != docs[1].id && docs[1].id != docs[2].id);
    }

    #[test]
    fn file_backup_restored() {
        let dir = tempfile::tempdir().unwrap();
        let backups = Backups::new(dir.path().join("backups"));
        let a = dir.path().join("a.md");
        std::fs::write(&a, "disk\n").unwrap();
        let key = backup::key_for_path(&a.to_string_lossy());
        backups
            .write(&backup(&key, Some(&a.to_string_lossy()), "unsaved\n"))
            .unwrap();
        let docs = open_targets(&[target(&a)], &backups);
        assert_eq!(docs[0].restored.as_deref(), Some("unsaved\n"));
        assert_eq!(docs[0].backup_key, key);
    }

    #[test]
    fn disk_version_is_a_read_only_copy() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.md");
        std::fs::write(&a, "on disk\n").unwrap();
        let o = disk_version(&a, None);
        assert_eq!(o.document.text, "on disk\n");
        assert_eq!(o.document.path, None);
        assert!(o.document.read_only && !o.document.writable);
        assert_eq!(o.disk_of.as_deref(), Some(a.to_string_lossy().as_ref()));
        assert!(o.restored.is_none());
    }

    #[test]
    fn generated_is_a_read_only_named_buffer() {
        let o = generated("Default Settings", "{}\n".into());
        assert_eq!(o.document.text, "{}\n");
        assert_eq!(o.document.path, None);
        assert!(o.document.read_only && !o.document.writable);
        assert_eq!(o.title.as_deref(), Some("Default Settings"));
        assert!(o.config_file.is_none() && o.disk_of.is_none());
    }

    #[test]
    fn startup_restores_every_untitled_backup() {
        let dir = tempfile::tempdir().unwrap();
        let backups = Backups::new(dir.path().join("backups"));
        let cli = Cli::default();
        let docs = startup_documents(&cli, &backups);
        assert_eq!(docs.len(), 1);
        assert!(docs[0].restored.is_none());
        backups.write(&backup("u-01", None, "one")).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        backups.write(&backup("u-02", None, "two")).unwrap();
        let docs = startup_documents(&cli, &backups);
        let texts: Vec<_> = docs.iter().filter_map(|d| d.restored.as_deref()).collect();
        assert_eq!(texts, ["one", "two"]);
    }

    #[test]
    fn startup_paths_one_tab_each() {
        let dir = tempfile::tempdir().unwrap();
        let backups = Backups::new(dir.path().join("backups"));
        let cli = Cli {
            targets: ["a.md", "b.md"]
                .iter()
                .map(|n| cli::OpenTarget {
                    path: dir.path().join(n),
                    line: None,
                    col: None,
                })
                .collect(),
            view: Some(cli::View::Preview),
            readonly: true,
            ..Cli::default()
        };
        let docs = startup_documents(&cli, &backups);
        assert_eq!(docs.len(), 2);
        assert!(
            docs.iter()
                .all(|d| d.readonly && d.view == Some(cli::View::Preview))
        );
    }
}
