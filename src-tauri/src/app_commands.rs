//! App-level services and their commands: live settings (§11), notices
//! (toasts for errors the frontend didn't cause: settings, state, panics),
//! per-file and layout state, logs (§13.6), the `pome` command install (§3)
//! and the settings window.

use crate::files::content_hash;
use crate::files::save::write_file;
use crate::files::watch::{FileWatcher, LastWrite};
use crate::settings::{self, Parsed};
use crate::state::StateStore;
use crate::{jsonc, logs, perf};
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, PoisonError};
use tauri::{AppHandle, Emitter, Manager};

/// A toast for every window (§10 "Notifications").
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    /// `error` stays until dismissed; `info` fades.
    pub kind: &'static str,
    pub message: String,
    /// Offer "Open log folder".
    pub log_action: bool,
}

/// Notices raised before any page is up are kept for `initial_document`.
#[derive(Default)]
pub struct Notices {
    queue: Mutex<Vec<Notice>>,
    ready: AtomicBool,
    last_panic_ms: AtomicU64,
}

impl Notices {
    pub fn notify(&self, app: &AppHandle, notice: Notice) {
        if self.ready.load(Ordering::Acquire) {
            let _ = app.emit("app-notice", notice);
        } else {
            self.queue
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .push(notice);
        }
    }

    /// Notices so far; later ones are sent as events.
    pub fn take(&self) -> Vec<Notice> {
        self.ready.store(true, Ordering::Release);
        std::mem::take(&mut *self.queue.lock().unwrap_or_else(PoisonError::into_inner))
    }

    /// A Rust panic (§13.6), at most one toast per 10 s.
    pub fn panicked(&self, app: &AppHandle) {
        let now = logs::epoch_ms() as u64;
        let last = self.last_panic_ms.swap(now, Ordering::Relaxed);
        if now.saturating_sub(last) < 10_000 {
            return;
        }
        self.notify(
            app,
            Notice {
                kind: "error",
                message: "pome hit an internal error. Your text is safe; details are in the log."
                    .into(),
                log_action: true,
            },
        );
    }
}

/// Logs and shows an error once.
pub fn report(app: &AppHandle, message: String) {
    logs::warn(&message);
    app.state::<Notices>().notify(
        app,
        Notice {
            kind: "error",
            message,
            log_action: false,
        },
    );
}

/// `settings.json`, parsed, watched, and pushed to every window on change.
pub struct SettingsService {
    pub dir: PathBuf,
    pub path: PathBuf,
    written: LastWrite,
    current: Mutex<Parsed>,
    watcher: Mutex<Option<FileWatcher>>,
    /// What the theme migration at startup did (logged), and whether it
    /// shows as a toast.
    migration: Mutex<Option<(Notice, bool)>>,
}

impl SettingsService {
    pub fn load(dir: PathBuf) -> Self {
        let path = dir.join(settings::FILE_NAME);
        let migration = migrate_file(&dir, &path);
        let (parsed, _) = settings::load(&path);
        Self {
            dir,
            path,
            written: LastWrite::default(),
            current: Mutex::new(parsed),
            watcher: Mutex::new(None),
            migration: Mutex::new(migration),
        }
    }

    pub fn take_migration_notice(&self) -> Option<(Notice, bool)> {
        self.migration
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take()
    }

    pub fn current(&self) -> Parsed {
        self.current
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    /// The file changed: reads it again.
    fn reload(&self) -> Parsed {
        let (mut parsed, hash) = settings::load(&self.path);
        parsed.from_pome = self.written.is_own(hash);
        *self.current.lock().unwrap_or_else(PoisonError::into_inner) = parsed.clone();
        parsed
    }

    /// Watches the file (its folder is created so it can be watched before
    /// the file exists): every change is parsed and sent as `settings-changed`.
    pub fn watch(&self, app: &AppHandle) {
        if let Err(e) = std::fs::create_dir_all(&self.dir) {
            logs::warn(&format!("settings folder: {e}"));
            return;
        }
        let known = settings::load(&self.path).1;
        let app2 = app.clone();
        let watcher = FileWatcher::new(&self.path, known, move |_| {
            let parsed = app2.state::<SettingsService>().reload();
            apply_perf(&parsed);
            app2.state::<crate::finder::registry::Registry>()
                .set_rules(&crate::finder::filter::Rules::from_settings(&parsed));
            logs::info("settings changed");
            let _ = app2.emit("settings-changed", parsed);
        });
        match watcher {
            Ok(w) => *self.watcher.lock().unwrap_or_else(PoisonError::into_inner) = Some(w),
            Err(e) => logs::warn(&format!("can't watch settings.json: {e}")),
        }
    }

    /// Writes the schema next to the settings and creates a short
    /// `settings.json` if missing.
    fn prepare_files(&self) -> Result<(), String> {
        if let Some(m) = settings::dangling_message(&self.path) {
            return Err(m);
        }
        std::fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        let schema = serde_json::to_vec_pretty(&settings::schema()).map_err(|e| e.to_string())?;
        let schema_path = self.dir.join(settings::SCHEMA_FILE_NAME);
        if std::fs::read(&schema_path).ok().as_deref() != Some(&schema[..]) {
            write_file(&schema_path, &schema).map_err(|e| e.to_string())?;
        }
        if !self.path.exists() {
            write_file(&self.path, settings::new_file().as_bytes()).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    /// Writes one setting into the file, the rest kept.
    fn update(&self, key: &str, value: &Value) -> Result<(), String> {
        check_key(key)?;
        self.prepare_files()?;
        self.edit(|text| jsonc::set_key(text, key, &value.to_string()))
    }

    /// Takes one setting out of the file, wherever it is written.
    fn reset(&self, key: &str) -> Result<(), String> {
        check_key(key)?;
        if let Some(m) = settings::dangling_message(&self.path) {
            return Err(m);
        }
        if !self.path.exists() {
            return Ok(());
        }
        self.edit(|text| {
            if text.trim().is_empty() {
                return Ok(text.to_owned());
            }
            jsonc::remove_key(text, key)
        })
    }

    /// Rewrites the file through `change`, unless nothing changes.
    fn edit(&self, change: impl FnOnce(&str) -> Result<String, String>) -> Result<(), String> {
        let text = std::fs::read_to_string(&self.path).map_err(|e| e.to_string())?;
        let out = change(&text)?;
        // Broken elsewhere: every default applies, the new value wouldn't.
        if let Some(e) = settings::parse_current(&out).error {
            return Err(e);
        }
        if out == text {
            return Ok(());
        }
        self.written.record(content_hash(out.as_bytes()));
        write_file(&self.path, out.as_bytes())
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    /// The modified settings, from the file as it is now.
    pub fn modified(&self) -> Result<Vec<settings::Modified>, String> {
        if let Some(m) = settings::dangling_message(&self.path) {
            return Err(m);
        }
        match std::fs::read_to_string(&self.path) {
            Ok(text) => settings::modified(&text),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(e) => Err(e.to_string()),
        }
    }
}

fn check_key(key: &str) -> Result<(), String> {
    match settings::def(key) {
        Some(_) => Ok(()),
        None => Err(format!("unknown setting {key}")),
    }
}

/// Which of pome's own config files a document is (§4.2, §11): never auto
/// saved, completed from the schema / the commands.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ConfigFile {
    Settings,
    Keybindings,
}

/// pome is about to write `hash` to the config file `config` (a tab's save):
/// the change it makes isn't an outside one.
pub fn own_write(app: &AppHandle, config: ConfigFile, hash: u64) {
    match config {
        ConfigFile::Settings => app.state::<SettingsService>().written.record(hash),
        ConfigFile::Keybindings => app
            .state::<crate::keybindings::KeybindingsService>()
            .written
            .record(hash),
    }
}

/// Compares real paths: the file opened through a symlink (dotfiles) or at
/// its target is the config file, another folder's `settings.json` isn't.
pub fn config_file(app: &AppHandle, path: &Path) -> Option<ConfigFile> {
    let settings = app.try_state::<SettingsService>()?;
    let keys = app.try_state::<crate::keybindings::KeybindingsService>()?;
    config_file_in(&settings.path, &keys.path, path)
}

fn config_file_in(settings: &Path, keybindings: &Path, path: &Path) -> Option<ConfigFile> {
    let same = |config: &Path| {
        path == config
            || matches!((path.canonicalize(), config.canonicalize()), (Ok(a), Ok(b)) if a == b)
    };
    if same(settings) {
        Some(ConfigFile::Settings)
    } else if same(keybindings) {
        Some(ConfigFile::Keybindings)
    } else {
        None
    }
}

/// Rewrites a pre-0.3 `settings.json` once (step P2, EDITOR_SPEC §11): the
/// theme list replaces the mode and palettes, comments kept. Unwritable: the
/// translation still applies (`settings::load` makes it in memory) and an
/// error says so; `auto` with Solarized: a toast names the entry picked.
fn migrate_file(dir: &Path, path: &Path) -> Option<(Notice, bool)> {
    let text = std::fs::read_to_string(path).ok()?;
    let m = crate::theme_migration::migrate(&text, &crate::theme_migration::os_dark)?;
    if let Err(e) = write_file(path, m.text.as_bytes()) {
        let message = format!(
            "Couldn’t update the theme in {}: {e}. The new setting applies anyway.",
            settings::FILE_NAME
        );
        return Some((
            Notice {
                kind: "error",
                message,
                log_action: false,
            },
            true,
        ));
    }
    // Completion in other editors (`$schema`) knows the new values.
    if let Ok(schema) = serde_json::to_vec_pretty(&settings::schema()) {
        let _ = write_file(&dir.join(settings::SCHEMA_FILE_NAME), &schema);
    }
    let theme = m.theme?;
    let notice = Notice {
        kind: "info",
        message: if m.from_os {
            format!(
                "Themes are now one list: \"theme\" is \"{theme}\" (your palette for the \
                 current OS appearance). \"system\" follows the OS with GitHub only."
            )
        } else {
            format!("settings.json migrated to the theme list: \"theme\" is \"{theme}\"")
        },
        log_action: false,
    };
    Some((notice, m.from_os))
}

/// `debug.perf`: the setting, or forced by the environment / command line.
pub fn apply_perf(parsed: &Parsed) {
    logs::set_perf(perf::forced() || parsed.bool("debug.perf"));
}

/// Changes one setting in `settings.json`, keeping the rest of the file
/// (comments included). The watcher then tells every window.
#[tauri::command]
pub async fn update_setting(
    service: tauri::State<'_, SettingsService>,
    key: String,
    value: Value,
) -> Result<(), String> {
    service.update(&key, &value)
}

/// Resets one setting: its key leaves `settings.json`, comments kept.
#[tauri::command]
pub async fn reset_setting(
    service: tauri::State<'_, SettingsService>,
    key: String,
) -> Result<(), String> {
    service.reset(&key)
}

/// The settings that differ from their default, with their lines (§11).
#[tauri::command]
pub async fn modified_settings(
    service: tauri::State<'_, SettingsService>,
) -> Result<Vec<settings::Modified>, String> {
    service.modified()
}

#[tauri::command]
pub fn settings_schema() -> Value {
    settings::schema()
}

/// `settings.open` (`Mod+,`): the path of `settings.json`, created the
/// first time; the window opens it as a tab (§11).
#[tauri::command]
pub fn open_settings(service: tauri::State<'_, SettingsService>) -> Result<String, String> {
    service.prepare_files()?;
    Ok(service.path.to_string_lossy().into_owned())
}

/// `settings.openDefaults`: every setting with its default, a read-only
/// document (§11).
#[tauri::command]
pub fn open_default_settings() -> crate::open::Opened {
    crate::open::generated("Default Settings", settings::defaults_document())
}

/// Per-file state (view, selections, scroll, folds, preview scroll), LRU 500.
#[tauri::command]
pub fn save_file_state(store: tauri::State<'_, StateStore>, path: String, state: Value) {
    store.touch_file(&path, state);
}

/// The window's file tabs as it closes, under its root folder: `pome dir/`
/// reopens them (§3). `active` = the active tab's path.
#[tauri::command]
pub fn save_folder_tabs(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, StateStore>,
    windows: tauri::State<'_, crate::windows::Windows>,
    tabs: Vec<String>,
    active: Option<String>,
) {
    let Some(root) = windows.root(window.label()) else {
        return;
    };
    let active = active.filter(|a| tabs.contains(a));
    store.set_folder(crate::state::FolderTabs {
        root: root.to_string_lossy().into_owned(),
        tabs,
        active,
    });
}

/// Split ratio, orientation, sides (global).
#[tauri::command]
pub fn save_layout(store: tauri::State<'_, StateStore>, layout: Value) {
    store.set_layout(layout);
}

/// UI zoom factor (§13.5, global), clamped to 50–300 %.
#[tauri::command]
pub fn save_zoom(store: tauri::State<'_, StateStore>, zoom: f64) {
    if zoom.is_finite() {
        store.set_zoom(zoom.clamp(0.5, 3.0));
    }
}

/// A command run from the palette (recently used first, EDITOR_SPEC §10).
/// A tab was closed (§11 "recently closed tabs").
#[tauri::command]
pub fn add_closed_tab(store: tauri::State<'_, StateStore>, path: String) {
    store.add_closed_tab(&path);
}

#[tauri::command]
pub fn add_recent_command(store: tauri::State<'_, StateStore>, id: String) {
    store.add_recent_command(&id);
}

/// A query searched in the editor or preview find (EDITOR_SPEC §5.5).
#[tauri::command]
pub fn add_find_query(store: tauri::State<'_, StateStore>, query: String) {
    store.add_find_query(&query);
}

/// Frontend errors and warnings (never document content).
#[tauri::command]
pub fn log_message(level: String, message: String) {
    let message: String = message.chars().take(2000).collect();
    match level.as_str() {
        "error" => logs::error(&format!("[ui] {message}")),
        "warn" => logs::warn(&format!("[ui] {message}")),
        _ => logs::info(&format!("[ui] {message}")),
    }
}

/// Opens `dir` in the system file manager.
fn reveal(dir: &Path) -> Result<(), String> {
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else if cfg!(windows) {
        "explorer"
    } else {
        "xdg-open"
    };
    std::process::Command::new(opener)
        .arg(dir)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_log_folder() -> Result<(), String> {
    let dir = logs::dir().ok_or("the log isn't open")?;
    reveal(&dir)
}

/// The user docs bundled with the app (step 31): `guide`, `shortcuts`.
const HELP_DOCS: [(&str, &str); 2] = [("guide", "guide.md"), ("shortcuts", "shortcuts.md")];

/// Path of a bundled help document (opened read-only in a tab).
#[tauri::command]
pub fn help_document(app: tauri::AppHandle, name: String) -> Result<String, String> {
    use tauri::Manager;
    let file = HELP_DOCS
        .iter()
        .find(|(n, _)| *n == name)
        .map(|(_, f)| *f)
        .ok_or_else(|| format!("no help document {name}"))?;
    let path = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("docs")
        .join(file);
    if !path.is_file() {
        return Err(format!("{} is missing from the app", path.display()));
    }
    Ok(path.to_string_lossy().into_owned())
}

/// Where releases are published ("Check for Updates…": no updater in the first release, §15).
const RELEASES_URL: &str = "https://github.com/pdgarden/pome/releases";

#[tauri::command]
pub fn open_releases_page() -> Result<(), String> {
    crate::links::open_url(RELEASES_URL.to_owned())
}

#[tauri::command]
pub async fn install_cli() -> Result<Value, String> {
    #[cfg(target_os = "macos")]
    {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let exe = exe.canonicalize().unwrap_or(exe);
        let done = crate::install::install(&exe)?;
        logs::info(&format!("pome command installed in {}", done.path));
        serde_json::to_value(done).map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    Err("Linux and Windows packages put pome on the PATH".into())
}

#[tauri::command]
pub async fn uninstall_cli() -> Result<Vec<String>, String> {
    #[cfg(target_os = "macos")]
    {
        crate::install::uninstall()
    }
    #[cfg(not(target_os = "macos"))]
    Err("Linux and Windows packages put pome on the PATH".into())
}

/// Open Recent (§4.2): the recent files still on disk, most recent first.
#[tauri::command]
pub fn recent_files(store: tauri::State<'_, StateStore>) -> Vec<String> {
    crate::menu::recent_files(&store)
}

/// "Clear Recently Opened" (palette; the menu item does the same).
#[tauri::command]
pub fn clear_recent(app: AppHandle, store: tauri::State<'_, StateStore>) {
    store.clear_recent();
    crate::menu::refresh_recent(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    const OLD: &str = "{\n  // mine\n  \"theme\": \"dark\",\n  \"theme.dark\": \"solarized\"\n}\n";

    #[test]
    fn migration_rewrites_the_file_once() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(settings::FILE_NAME);
        std::fs::write(&path, OLD).unwrap();
        let (n, show) = migrate_file(dir.path(), &path).unwrap();
        assert!(!show, "{}", n.message);
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "{\n  // mine\n  \"theme\": \"solarized-dark\"\n}\n"
        );
        assert!(dir.path().join(settings::SCHEMA_FILE_NAME).exists());
        assert!(migrate_file(dir.path(), &path).is_none());
        assert!(migrate_file(dir.path(), &dir.path().join("missing.json")).is_none());
    }

    /// `<config>/<name>` a symlink to `<dotfiles>/<name>` holding `text`
    /// (`None`: dangling).
    #[cfg(unix)]
    fn linked(root: &Path, name: &str, text: Option<&str>) -> (PathBuf, PathBuf, PathBuf) {
        let (config, dots) = (root.join("pome"), root.join("dotfiles"));
        std::fs::create_dir_all(&config).unwrap();
        std::fs::create_dir_all(&dots).unwrap();
        let (link, real) = (config.join(name), dots.join(name));
        if let Some(t) = text {
            std::fs::write(&real, t).unwrap();
        }
        std::os::unix::fs::symlink(&real, &link).unwrap();
        (config, link, real)
    }

    #[cfg(unix)]
    #[test]
    fn symlinked_settings_stay_a_link() {
        let root = tempfile::tempdir().unwrap();
        let (config, link, real) = linked(root.path(), settings::FILE_NAME, Some(OLD));
        // Migration at load, then the files prepared, then a toggle.
        let service = SettingsService::load(config);
        assert!(link.is_symlink());
        assert_eq!(service.current().text("theme"), "solarized-dark");
        assert!(
            std::fs::read_to_string(&real)
                .unwrap()
                .contains("\"solarized-dark\"")
        );
        service.prepare_files().unwrap();
        service.update("theme", &"github-light".into()).unwrap();
        assert!(link.is_symlink());
        assert_eq!(
            std::fs::read_to_string(&real).unwrap(),
            "{\n  // mine\n  \"theme\": \"github-light\"\n}\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn dangling_settings_link_reported_not_written() {
        let root = tempfile::tempdir().unwrap();
        let (config, link, real) = linked(root.path(), settings::FILE_NAME, None);
        let service = SettingsService::load(config);
        let error = service.current().error.unwrap();
        assert!(error.contains("doesn't exist"), "{error}");
        assert!(service.prepare_files().is_err());
        assert!(service.update("theme", &"system".into()).is_err());
        assert!(link.is_symlink() && !real.exists());
    }

    #[test]
    fn update_edits_nested_keys_and_refuses_a_broken_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(settings::FILE_NAME);
        std::fs::write(&path, "{ \"preview\": { \"toc\": true } }").unwrap();
        let service = SettingsService::load(dir.path().to_path_buf());
        service.update("preview.toc", &false.into()).unwrap();
        let read = || std::fs::read_to_string(&path).unwrap();
        assert_eq!(read(), "{ \"preview\": { \"toc\": false } }");
        assert!(!service.reload().bool("preview.toc"));

        let broken = "{ \"theme\": sys }";
        std::fs::write(&path, broken).unwrap();
        let e = service.update("preview.toc", &true.into()).unwrap_err();
        assert!(e.contains("syntax error"), "{e}");
        assert_eq!(read(), broken);
    }

    #[test]
    fn reset_takes_the_key_out() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(settings::FILE_NAME);
        let service = SettingsService::load(dir.path().to_path_buf());
        // No file: nothing to do, and none is made.
        service.reset("theme").unwrap();
        assert!(!path.exists() && service.modified().unwrap().is_empty());
        assert!(service.reset("nope").is_err());

        let read = || std::fs::read_to_string(&path).unwrap();
        std::fs::write(&path, "\n").unwrap();
        service.reset("theme").unwrap();
        assert_eq!(read(), "\n");

        std::fs::write(
            &path,
            "{\n  // mine\n  \"theme\": 1,\n  \"preview\": { \"toc\": false }\n}\n",
        )
        .unwrap();
        assert_eq!(service.modified().unwrap().len(), 2);
        service.reset("preview.toc").unwrap();
        assert_eq!(read(), "{\n  // mine\n  \"theme\": 1\n}\n");
        service.reset("theme").unwrap();
        assert_eq!(read(), "{\n  // mine\n}\n");
        assert!(service.reload().from_pome);

        let broken = "{ \"theme\": sys }";
        std::fs::write(&path, broken).unwrap();
        for e in [
            service.reset("editor.tabSize").unwrap_err(),
            service.modified().unwrap_err(),
        ] {
            assert!(e.contains("syntax error"), "{e}");
        }
        assert_eq!(read(), broken);
    }

    /// Launch, another program's change, pome's own writes (a toggle, a tab's save).
    #[test]
    fn own_writes_told_from_outside_changes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(settings::FILE_NAME);
        let bad = "{ \"theme\": 1 }";
        std::fs::write(&path, bad).unwrap();
        let service = SettingsService::load(dir.path().to_path_buf());
        let now = service.current();
        assert!(!now.from_pome && now.warnings.len() == 1);

        service.update("editor.tabSize", &4.into()).unwrap();
        let now = service.reload();
        assert!(now.from_pome && now.warnings.len() == 1);
        assert_eq!(service.current(), now);

        std::fs::write(&path, bad).unwrap();
        assert!(!service.reload().from_pome);

        let save = |text: &str| {
            service.written.record(content_hash(text.as_bytes()));
            std::fs::write(&path, text).unwrap();
        };
        save("{ \"theme\": 2 }");
        assert!(service.reload().from_pome);
        // Outside, then outside again with the text pome wrote before.
        std::fs::write(&path, "{}").unwrap();
        assert!(!service.reload().from_pome);
        std::fs::write(&path, "{ \"theme\": 2 }").unwrap();
        assert!(!service.reload().from_pome);
        std::fs::remove_file(&path).unwrap();
        assert!(!service.reload().from_pome);
    }

    #[test]
    fn config_files_by_real_path() {
        let root = tempfile::tempdir().unwrap();
        let (dir, other) = (root.path().join("pome"), root.path().join("other"));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::create_dir_all(&other).unwrap();
        let s = dir.join(settings::FILE_NAME);
        let k = dir.join(crate::keybindings::FILE_NAME);
        let is = |p: &Path| config_file_in(&s, &k, p);
        assert_eq!(is(&s), Some(ConfigFile::Settings)); // not created yet
        std::fs::write(&s, "{}").unwrap();
        std::fs::write(&k, "[]").unwrap();
        assert_eq!(is(&s), Some(ConfigFile::Settings));
        assert_eq!(is(&k), Some(ConfigFile::Keybindings));
        assert_eq!(
            is(&dir.join("..").join("pome").join(settings::FILE_NAME)),
            Some(ConfigFile::Settings)
        );
        let foreign = other.join(settings::FILE_NAME);
        std::fs::write(&foreign, "{}").unwrap();
        assert_eq!(is(&foreign), None);
        #[cfg(unix)]
        {
            std::fs::remove_file(&s).unwrap();
            std::os::unix::fs::symlink(&foreign, &s).unwrap();
            assert_eq!(is(&foreign), Some(ConfigFile::Settings));
            assert_eq!(is(&s), Some(ConfigFile::Settings));
        }
    }

    #[cfg(unix)]
    #[test]
    fn unwritable_file_migrates_in_memory() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("pome");
        std::fs::create_dir(&sub).unwrap();
        let path = sub.join(settings::FILE_NAME);
        std::fs::write(&path, OLD).unwrap();
        // `write_file` falls back to writing in place: lock both.
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o444)).unwrap();
        std::fs::set_permissions(&sub, std::fs::Permissions::from_mode(0o555)).unwrap();
        let out = migrate_file(&sub, &path);
        let (p, _) = settings::load(&path);
        std::fs::set_permissions(&sub, std::fs::Permissions::from_mode(0o755)).unwrap();
        let (n, show) = out.unwrap();
        assert!(show && n.kind == "error", "{}", n.message);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), OLD);
        assert_eq!(p.text("theme"), "solarized-dark");
        assert!(p.warnings.is_empty(), "{:?}", p.warnings);
    }
}
