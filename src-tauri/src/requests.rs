//! Open requests (EDITOR_SPEC §3): a command line — this process's own, or
//! one forwarded by another `pome` (`instance.rs`) — or a followed `.md`
//! link, a new window, a dragged-out tab. Each goes to the window the rules
//! of `windows::choose` pick: an existing window gets an `open-request`
//! event (its frontend opens the tabs), a new one is created with its
//! documents ready (`initial_document`). `--wait` callers are released when
//! the tabs they opened are closed (`Waits`).

use crate::cli::{self, Action};
use crate::file_commands::FileState;
use crate::files::encoding;
use crate::instance::{Conn, Reply, Request};
use crate::open::{self, Opened, Target};
use crate::resources::ResourceRoots;
use crate::state::{FolderTabs, Geometry, StateStore};
use crate::windows::{self, Ask, Choice, Windows};
use crate::{links, logs, perf};
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

/// What a new window opens with (`initial_document`).
#[derive(Debug, Clone)]
pub struct InitialWindow {
    /// One tab each; `active` (an index), else the last one, is active.
    pub docs: Vec<Opened>,
    pub active: Option<usize>,
    pub root: PathBuf,
    /// A command run once the window is up: `file.quickOpen` for `pome dir/`
    /// / `pome` (§3), a menu command chosen with no window (keep running).
    pub command: Option<String>,
    /// The last closed window was maximized (§4.1).
    pub maximized: bool,
}

/// New windows' documents, by label, until their page asks for them (kept:
/// a reloaded page opens them again). `bool` = served.
#[derive(Default)]
pub struct Initial(Mutex<HashMap<String, (InitialWindow, bool)>>);

impl Initial {
    fn lock(&self) -> MutexGuard<'_, HashMap<String, (InitialWindow, bool)>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn set(&self, label: &str, w: InitialWindow) {
        self.lock().insert(label.to_owned(), (w, false));
    }

    /// The window's documents; from now on new ones go by event.
    pub fn serve(&self, label: &str) -> Option<InitialWindow> {
        let mut m = self.lock();
        let (w, served) = m.get_mut(label)?;
        *served = true;
        Some(w.clone())
    }

    /// Adds documents to a window whose page hasn't asked for its own yet
    /// (an event would be lost); `false` if it already has.
    pub fn append(&self, label: &str, docs: &mut Vec<Opened>) -> bool {
        match self.lock().get_mut(label) {
            Some((w, false)) => {
                w.docs.append(docs);
                true
            }
            _ => false,
        }
    }

    pub fn remove(&self, label: &str) {
        self.lock().remove(label);
    }
}

/// `--wait` callers (§3) and the documents each waits on.
#[derive(Default)]
pub struct Waits(Mutex<WaitsInner>);

#[derive(Default)]
struct WaitsInner {
    next: u64,
    pending: HashMap<u64, Pending>,
}

struct Pending {
    reply: Box<dyn FnMut(&Reply) + Send>,
    /// `None` until the window reports which tabs the request opened.
    docs: Option<HashSet<String>>,
    /// Exit code once all are closed: 2 if one went with the app quitting.
    code: i32,
}

impl Waits {
    fn lock(&self) -> MutexGuard<'_, WaitsInner> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// A caller starts waiting; its documents come with `set_docs`.
    pub fn start(&self, reply: impl FnMut(&Reply) + Send + 'static) -> u64 {
        let mut i = self.lock();
        i.next += 1;
        let id = i.next;
        i.pending.insert(
            id,
            Pending {
                reply: Box::new(reply),
                docs: None,
                code: 0,
            },
        );
        id
    }

    /// The tabs request `wait` opened (or focused). None: released at once.
    pub fn set_docs(&self, wait: u64, ids: Vec<String>) {
        let mut i = self.lock();
        if let Some(p) = i.pending.get_mut(&wait) {
            p.docs = Some(ids.into_iter().collect());
        }
        Self::release_done(&mut i);
    }

    /// Documents closed; `code` 2 = closed by the app quitting.
    pub fn closed(&self, ids: &[String], code: i32) {
        let mut i = self.lock();
        for p in i.pending.values_mut() {
            if let Some(docs) = &mut p.docs {
                let before = docs.len();
                docs.retain(|d| !ids.contains(d));
                if docs.len() != before {
                    p.code = p.code.max(code);
                }
            }
        }
        Self::release_done(&mut i);
    }

    /// The request failed after being accepted: exit 1.
    pub fn fail(&self, wait: u64, message: String) {
        if let Some(mut p) = self.lock().pending.remove(&wait) {
            (p.reply)(&Reply::Error { message });
        }
    }

    /// The app exits: everyone still waiting gets 2.
    pub fn quit_all(&self) {
        for (_, mut p) in self.lock().pending.drain() {
            (p.reply)(&Reply::Exit { code: 2 });
        }
    }

    fn release_done(i: &mut WaitsInner) {
        let done: Vec<u64> = i
            .pending
            .iter()
            .filter(|(_, p)| p.docs.as_ref().is_some_and(HashSet::is_empty))
            .map(|(id, _)| *id)
            .collect();
        for id in done {
            if let Some(mut p) = i.pending.remove(&id) {
                (p.reply)(&Reply::Exit { code: p.code });
            }
        }
    }

    #[cfg(test)]
    fn len(&self) -> usize {
        self.lock().pending.len()
    }
}

/// The app is quitting (§4.2): documents closed now release `--wait` with 2.
pub static QUITTING: AtomicBool = AtomicBool::new(false);

/// No window was ever created: the first request restores untitled crash
/// backups (decision 22).
static STARTED: AtomicBool = AtomicBool::new(false);

/// `open-request` event: documents for an existing window.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenEvent {
    targets: Vec<EventTarget>,
    /// Tell the frontend which tabs it opened (`request_opened`).
    wait_id: Option<u64>,
    /// Followed link: back returns to where it was.
    link: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EventTarget {
    path: Option<String>,
    line: Option<u32>,
    col: Option<u32>,
    text: Option<String>,
    readonly: bool,
    view: Option<cli::View>,
    anchor: Option<String>,
    notice: Option<String>,
}

impl From<&Target> for EventTarget {
    fn from(t: &Target) -> Self {
        Self {
            path: t.path.clone(),
            line: t.line,
            col: t.col,
            text: t.text.clone(),
            readonly: t.readonly,
            view: t.view,
            anchor: t.anchor.clone(),
            notice: None,
        }
    }
}

/// A file that exists but can't be read (`--wait` exits 1, §3).
fn unreadable(path: &Path) -> bool {
    path.exists() && !path.is_dir() && std::fs::File::open(path).is_err()
}

/// Serves one command line. `conn` (forwarded commands) gets the replies.
pub fn handle(app: &AppHandle, req: Request, mut conn: Option<Conn>) {
    let mut reply = |r: &Reply| {
        if let Some(c) = conn.as_mut() {
            c.reply(r);
        }
    };
    let cli = match cli::parse(req.args.clone(), &req.cwd, cli::kind_on_disk) {
        Ok(Action::Open(c)) => c,
        Ok(_) => {
            reply(&Reply::Accepted);
            return;
        }
        Err(e) => {
            reply(&Reply::Error { message: e });
            return;
        }
    };
    if cli.wait
        && let Some(t) = cli.targets.iter().find(|t| unreadable(&t.path))
    {
        reply(&Reply::Error {
            message: format!("can't open {}", t.path.display()),
        });
        return;
    }
    reply(&Reply::Accepted);
    let wait = match (cli.wait, conn) {
        (true, Some(mut c)) => Some(app.state::<Waits>().start(move |r| c.reply(r))),
        _ => None,
    };
    serve(app, &cli, req, wait);
}

/// `pome dir/` from the app itself (Open Recent, Reopen Closed Window): the
/// window rooted at `folder` comes forward, else a new one opens with its
/// last tabs.
pub fn open_folder(app: &AppHandle, folder: &Path) {
    let cli = cli::Cli {
        folder: Some(folder.to_path_buf()),
        ..cli::Cli::default()
    };
    serve(app, &cli, Request::default(), None);
}

/// Opens what `cli` asks for, by the rules of §3; `req` = where it comes from
/// (folder, stdin).
fn serve(app: &AppHandle, cli: &cli::Cli, req: Request, wait: Option<u64>) {
    let start = std::time::Instant::now();
    let mut targets: Vec<Target> = cli
        .targets
        .iter()
        .map(|t| Target {
            path: Some(t.path.to_string_lossy().into_owned()),
            line: t.line,
            col: t.col,
            readonly: cli.readonly,
            view: cli.view,
            ..Target::default()
        })
        .collect();
    let mut notice = None;
    if let Some(text) = req.stdin {
        if req.stdin_lossy {
            notice = Some("Standard input wasn’t valid UTF-8: invalid bytes were replaced.");
        }
        targets.push(Target {
            text: Some(text),
            readonly: cli.readonly,
            view: cli.view,
            ..Target::default()
        });
    }
    let first_path = cli.targets.first().map(|t| t.path.as_path());
    let windows = app.state::<Windows>();
    let open_in = first_path.and_then(|p| app.state::<FileState>().window_of(p));
    // `pome dir/` / `pome`: the folder's window, else a new one with its last tabs (§3).
    let folder = targets.is_empty().then(|| {
        cli.folder
            .clone()
            .unwrap_or_else(|| root_for_folder(app, &req.cwd))
    });
    if let Some(f) = &folder
        && !cli.new_window
        && !cli.reuse_window
        && STARTED.load(Ordering::Acquire)
        && let Some(w) = windows.order().into_iter().find(|w| &w.root == f)
    {
        if let Some(id) = wait {
            app.state::<Waits>().set_docs(id, Vec::new());
        }
        if let Some(win) = app.get_webview_window(&w.label) {
            let _ = win.unminimize();
            let _ = win.set_focus();
        }
        return;
    }
    let choice = if !STARTED.load(Ordering::Acquire) || (targets.is_empty() && !cli.reuse_window) {
        // A folder, or no path at all: an empty window rooted there (§3).
        Choice::New
    } else {
        windows::choose(
            &windows.order(),
            Ask {
                path: first_path,
                open_in: open_in.as_ref().map(|(l, _)| l.as_str()),
                untitled: !targets.is_empty() && first_path.is_none(),
                new_window: cli.new_window,
                reuse_window: cli.reuse_window,
            },
        )
    };
    match choice {
        Choice::Window(label) => {
            let mut docs = docs_for(app, &targets, notice);
            let ids: Vec<String> = docs.iter().map(|d| d.id.clone()).collect();
            if app.state::<Initial>().append(&label, &mut docs) {
                // Its page is still loading: the documents join its first ones.
                if let Some(w) = wait {
                    app.state::<Waits>().set_docs(w, ids);
                }
                if let Some(w) = app.get_webview_window(&label) {
                    let _ = w.set_focus();
                }
                return;
            }
            let mut ev: Vec<EventTarget> = targets.iter().map(EventTarget::from).collect();
            if let (Some(n), Some(last)) = (notice, ev.last_mut())
                && last.text.is_some()
            {
                last.notice = Some(n.to_owned());
            }
            send_to(app, &label, ev, wait, false);
        }
        Choice::New => {
            let first = !STARTED.swap(true, Ordering::AcqRel);
            let (mut docs, active) = match &folder {
                Some(f) => folder_documents(app, cli, f),
                None => (Vec::new(), None),
            };
            let restored = !docs.is_empty();
            let mut more = if first && targets.is_empty() {
                open::startup_documents(cli, &app.state::<FileState>().backups)
            } else {
                docs_for(app, &targets, notice)
            };
            if restored {
                // Only crash-left untitled buffers join the folder's tabs.
                more.retain(|d| d.restored.is_some());
            }
            docs.append(&mut more);
            if docs.is_empty() {
                docs.push(open::untitled());
            }
            let root = folder
                .clone()
                .or_else(|| first_path.map(|p| windows::root_for(p, windows::git_marker)))
                .unwrap_or_else(|| root_for_folder(app, &req.cwd));
            if let Some(w) = wait {
                app.state::<Waits>()
                    .set_docs(w, docs.iter().map(|d| d.id.clone()).collect());
            }
            let command = (targets.is_empty() && !restored).then(|| "file.quickOpen".to_owned());
            if let Err(e) = create_window_with(app, docs, active, root, command, None) {
                logs::error(&format!("can't create a window: {e}"));
                if let Some(w) = wait {
                    app.state::<Waits>()
                        .fail(w, format!("can't create a window: {e}"));
                }
            }
        }
    }
    perf::log(&format!(
        "request served ({:.1} ms)",
        start.elapsed().as_secs_f64() * 1000.0
    ));
}

/// Root of a window without a file; from the Dock (cwd `/`), the last folder
/// used.
fn root_for_folder(app: &AppHandle, cwd: &Path) -> PathBuf {
    windows::root_for_folder(cwd, || {
        let state = app.state::<StateStore>().snapshot();
        windows::last_folder(state.folders.iter().map(|f| f.root.as_str()))
    })
}

/// The tabs a window rooted at `folder` had when it last closed (§3), the
/// files still there; the index of the active one.
fn folder_documents(
    app: &AppHandle,
    cli: &cli::Cli,
    folder: &Path,
) -> (Vec<Opened>, Option<usize>) {
    if !app
        .state::<crate::app_commands::SettingsService>()
        .current()
        .bool("app.restoreFolderTabs")
    {
        return (Vec::new(), None);
    }
    let snapshot = app.state::<StateStore>().snapshot();
    let Some(saved) = snapshot.folder(&folder.to_string_lossy()) else {
        return (Vec::new(), None);
    };
    let (paths, active) = folder_tabs(saved, |p| {
        cli::kind_on_disk(Path::new(p)) == cli::Kind::File
    });
    let targets: Vec<Target> = paths
        .into_iter()
        .map(|p| Target {
            path: Some(p),
            readonly: cli.readonly,
            view: cli.view,
            ..Target::default()
        })
        .collect();
    (
        open::open_targets(&targets, &app.state::<FileState>().backups),
        active,
    )
}

/// The saved tabs that are still files, and the index of the active one
/// among them (if it is).
pub fn folder_tabs(
    saved: &FolderTabs,
    is_file: impl Fn(&str) -> bool,
) -> (Vec<String>, Option<usize>) {
    let mut seen = HashSet::new();
    let paths: Vec<String> = saved
        .tabs
        .iter()
        .filter(|p| seen.insert(p.as_str()) && is_file(p))
        .cloned()
        .collect();
    let active = saved
        .active
        .as_ref()
        .and_then(|a| paths.iter().position(|p| p == a));
    (paths, active)
}

/// The documents of `targets`, the stdin one with its notice.
fn docs_for(app: &AppHandle, targets: &[Target], notice: Option<&str>) -> Vec<Opened> {
    let mut docs = open::open_targets(targets, &app.state::<FileState>().backups);
    if let (Some(n), Some(last)) = (notice, docs.last_mut())
        && last.document.path.is_none()
    {
        last.notice = Some(n.to_owned());
    }
    docs
}

/// Documents for an existing window: its frontend opens them; the window
/// comes to the front.
fn send_to(app: &AppHandle, label: &str, targets: Vec<EventTarget>, wait: Option<u64>, link: bool) {
    let ev = OpenEvent {
        targets,
        wait_id: wait,
        link,
    };
    if let Err(e) = app.emit_to(
        tauri::EventTarget::webview_window(label),
        "open-request",
        ev,
    ) {
        logs::warn(&format!("open-request event: {e}"));
    }
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// A new window showing `docs`, rooted at `root`, at the remembered geometry
/// (cascaded off other windows) or with its title bar at `at` (screen,
/// logical px).
pub fn create_window(
    app: &AppHandle,
    docs: Vec<Opened>,
    root: PathBuf,
    command: Option<String>,
    at: Option<(f64, f64)>,
) -> tauri::Result<String> {
    create_window_with(app, docs, None, root, command, at)
}

/// `create_window` with the tab to activate (`None`: the last one).
fn create_window_with(
    app: &AppHandle,
    docs: Vec<Opened>,
    active: Option<usize>,
    root: PathBuf,
    command: Option<String>,
    at: Option<(f64, f64)>,
) -> tauri::Result<String> {
    STARTED.store(true, Ordering::Release);
    let windows = app.state::<Windows>();
    let label = windows.next_label();
    let snapshot = app.state::<StateStore>().snapshot();
    let maximized = at.is_none() && snapshot.window_maximized;
    app.state::<Initial>().set(
        &label,
        InitialWindow {
            docs,
            active,
            root: root.clone(),
            command,
            maximized,
        },
    );
    windows.add(&label, root);
    crate::window::emit_windows(app);
    let mut b = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title("pome")
        .min_inner_size(480.0, 320.0)
        .visible(false)
        .on_navigation(|url| {
            let ok = links::is_app_page(url, tauri::is_dev());
            if !ok {
                // The scheme only: a link target is document content (§13.6).
                logs::info(&format!("navigation blocked ({}:)", url.scheme()));
            }
            ok
        });
    let g = snapshot
        .window
        .filter(|g| g.width >= 480.0 && g.height >= 320.0)
        .unwrap_or(Geometry {
            x: 0.0,
            y: 0.0,
            width: 1200.0,
            height: 800.0,
        });
    b = b.inner_size(g.width, g.height);
    if let Some((x, y)) = at {
        // The pointer stays over the new window's title bar.
        b = b.position((x - 120.0).max(0.0), (y - 12.0).max(0.0));
    } else if snapshot.window.is_some() && windows::title_bar_on_screen(&g, &screens(app)) {
        let g = windows::cascade(g, &positions(app));
        b = b.position(g.x, g.y);
    } else {
        b = b.center();
    }
    let built = b.build();
    if let Err(e) = built {
        app.state::<Initial>().remove(&label);
        app.state::<Windows>().remove(&label);
        return Err(e);
    }
    // Its folder is open: no longer one to reopen.
    crate::menu::refresh_recent(app);
    logs::info(&format!("window created ({label})"));
    Ok(label)
}

/// Monitors in logical px.
fn screens(app: &AppHandle) -> Vec<windows::Screen> {
    app.available_monitors()
        .map(|ms| {
            ms.iter()
                .map(|m| {
                    let s = m.scale_factor();
                    let p = m.position().to_logical::<f64>(s);
                    let z = m.size().to_logical::<f64>(s);
                    (p.x, p.y, z.width, z.height)
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Top-left corners of the open windows, logical px.
fn positions(app: &AppHandle) -> Vec<(f64, f64)> {
    app.webview_windows()
        .values()
        .filter_map(|w| {
            let s = w.scale_factor().ok()?;
            let p = w.outer_position().ok()?.to_logical::<f64>(s);
            Some((p.x, p.y))
        })
        .collect()
}

/// What `initial_document` hands a window: its documents (registered for it)
/// and root.
pub fn initial_for(app: &AppHandle, label: &str) -> Option<InitialWindow> {
    let mut w = app.state::<Initial>().serve(label)?;
    for d in &mut w.docs {
        open::register(app, label, d);
    }
    Some(w)
}

/// A followed `.md` link (§7) goes where `pome file.md` would (§3): `true` =
/// this window (the frontend opens it), else another window got it.
#[tauri::command]
pub fn open_paths(window: tauri::WebviewWindow, targets: Vec<Target>) -> Result<bool, String> {
    let app = window.app_handle();
    let first = targets
        .first()
        .and_then(|t| t.path.clone())
        .map(PathBuf::from);
    let Some(first) = first else { return Ok(true) };
    let open_in = app.state::<FileState>().window_of(&first);
    let windows = app.state::<Windows>();
    let mut order = windows.order();
    // The caller is the focused window (a click, a key).
    if let Some(at) = order.iter().position(|w| w.label == window.label()) {
        let w = order.remove(at);
        order.insert(0, w);
    }
    let choice = windows::choose(
        &order,
        Ask {
            path: Some(&first),
            open_in: open_in.as_ref().map(|(l, _)| l.as_str()),
            ..Ask::default()
        },
    );
    match choice {
        Choice::Window(l) if l == window.label() => Ok(true),
        Choice::Window(l) => {
            send_to(
                app,
                &l,
                targets.iter().map(EventTarget::from).collect(),
                None,
                true,
            );
            Ok(false)
        }
        Choice::New => {
            let docs = open::open_targets(&targets, &app.state::<FileState>().backups);
            let root = windows::root_for(&first, windows::git_marker);
            create_window(app, docs, root, None, None).map_err(|e| e.to_string())?;
            Ok(false)
        }
    }
}

/// The tabs an `open-request` opened or focused, for its `--wait` caller.
#[tauri::command]
pub fn request_opened(waits: tauri::State<'_, Waits>, wait_id: u64, ids: Vec<String>) {
    waits.set_docs(wait_id, ids);
}

/// `Mod+Shift+N` (§4.2): an empty window rooted at this window's root.
#[tauri::command]
pub fn new_window(window: tauri::WebviewWindow) -> Result<(), String> {
    let app = window.app_handle();
    let root = app
        .state::<Windows>()
        .root(window.label())
        .unwrap_or_else(|| root_for_folder(app, Path::new("/")));
    create_window(app, vec![open::untitled()], root, None, None)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// The finder (`Mod+Shift+Enter`): the file in a new window rooted at its git
/// repository or folder (or focused where it is already open).
#[tauri::command]
pub fn open_in_new_window(window: tauri::WebviewWindow, target: Target) -> Result<(), String> {
    let app = window.app_handle();
    let Some(path) = target.path.clone().map(PathBuf::from) else {
        return Err("no file".into());
    };
    if let Some((label, _)) = app.state::<FileState>().window_of(&path) {
        send_to(app, &label, vec![EventTarget::from(&target)], None, false);
        return Ok(());
    }
    let docs = open::open_targets(&[target], &app.state::<FileState>().backups);
    let root = windows::root_for(&path, windows::git_marker);
    create_window(app, docs, root, None, None)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Root of a window opened with no other window around (keep running): the last closed window's, else the last folder used.
pub fn windowless_root(app: &AppHandle) -> PathBuf {
    app.state::<Windows>()
        .last_root()
        .unwrap_or_else(|| root_for_folder(app, Path::new("/")))
}

/// The Dock icon clicked with no window open: the last folder used, with its
/// tabs, else the finder on it (§3).
pub fn from_dock(app: &AppHandle) {
    let req = Request {
        cwd: PathBuf::from("/"),
        ..Request::default()
    };
    handle(app, req, None);
}

/// A new window with an untitled tab, running `command` once it is up
/// (keep running: a menu command with no window, §13.1).
pub fn windowless(app: &AppHandle, command: Option<&str>) {
    let root = windowless_root(app);
    if let Err(e) = create_window(
        app,
        vec![open::untitled()],
        root,
        command.map(str::to_owned),
        None,
    ) {
        logs::error(&format!("can't create a window: {e}"));
    }
}

/// Open Recent from the menu (§4.2): a tab of the focused window (rules of
/// §4.2: focused if open), or a new window when none is open.
pub fn open_recent(app: &AppHandle, path: &str) {
    let target = Target {
        path: Some(path.to_owned()),
        ..Target::default()
    };
    let focused = app
        .webview_windows()
        .values()
        .find(|w| w.is_focused().unwrap_or(false))
        .map(|w| w.label().to_owned())
        .or_else(|| app.state::<Windows>().last_focused());
    if let Some(label) = focused {
        send_to(app, &label, vec![EventTarget::from(&target)], None, false);
        return;
    }
    let docs = open::open_targets(&[target], &app.state::<FileState>().backups);
    let root = windows::root_for(Path::new(path), windows::git_marker);
    if let Err(e) = create_window(app, docs, root, None, None) {
        logs::error(&format!("can't create a window: {e}"));
    }
}

/// A tab dragged out of its window (§4.1): its document moves to a new
/// window whose title bar is at (`x`, `y`) (screen, logical px), with its
/// unsaved text (`text`, when dirty) and state (cursor, folds, view, scroll).
/// Undo history is not carried over.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn detach_tab(
    window: tauri::WebviewWindow,
    id: String,
    path: Option<String>,
    encoding: Option<String>,
    eol: Option<String>,
    bom: Option<bool>,
    backup_key: String,
    text: Option<String>,
    file_state: Option<Value>,
    x: f64,
    y: f64,
) -> Result<(), String> {
    let app = window.app_handle();
    let enc = encoding.as_deref().and_then(encoding::lookup);
    let mut o = open::moved_document(
        id.clone(),
        path.as_deref().map(Path::new),
        enc,
        backup_key,
        text,
        file_state,
    );
    // Line endings / BOM chosen but not saved yet (they make it dirty too).
    if let Some(e) = eol {
        o.document.eol = if e == "\r\n" {
            crate::document::Eol::Crlf
        } else {
            crate::document::Eol::Lf
        };
    }
    if let Some(b) = bom {
        o.document.bom = b;
    }
    // Off the old window: no longer watched or served there.
    app.state::<FileState>().unwatch(window.label(), &id);
    app.state::<ResourceRoots>().remove(window.label(), &id);
    let root = match &path {
        Some(p) => windows::root_for(Path::new(p), windows::git_marker),
        None => app
            .state::<Windows>()
            .root(window.label())
            .unwrap_or_else(|| root_for_folder(app, Path::new("/"))),
    };
    let label = create_window(app, vec![o], root, None, Some((x, y))).map_err(|e| e.to_string())?;
    app.state::<Windows>().doc_in(&id, &label);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    fn recorder() -> (Arc<Mutex<Vec<Reply>>>, impl FnMut(&Reply) + Send + 'static) {
        let got = Arc::new(Mutex::new(Vec::new()));
        let g = got.clone();
        (got, move |r: &Reply| g.lock().unwrap().push(r.clone()))
    }

    #[test]
    fn folder_tabs_skip_missing_files_and_keep_the_active_one() {
        let saved = FolderTabs {
            root: "/w".into(),
            tabs: vec![
                "/w/a.md".into(),
                "/w/gone.md".into(),
                "/w/b.md".into(),
                "/w/a.md".into(),
            ],
            active: Some("/w/b.md".into()),
        };
        let (paths, active) = folder_tabs(&saved, |p| p != "/w/gone.md");
        assert_eq!(paths, ["/w/a.md", "/w/b.md"]);
        assert_eq!(active, Some(1));
        let gone = FolderTabs {
            active: Some("/w/gone.md".into()),
            ..saved
        };
        assert_eq!(folder_tabs(&gone, |p| p != "/w/gone.md").1, None);
    }

    #[test]
    fn released_when_every_tab_is_closed() {
        let waits = Waits::default();
        let (got, reply) = recorder();
        let w = waits.start(reply);
        waits.closed(&["d1".into()], 0); // before the ids are known: ignored
        waits.set_docs(w, vec!["d1".into(), "d2".into()]);
        waits.closed(&["d1".into()], 0);
        assert!(got.lock().unwrap().is_empty());
        waits.closed(&["d9".into(), "d2".into()], 0);
        assert_eq!(*got.lock().unwrap(), vec![Reply::Exit { code: 0 }]);
        assert_eq!(waits.len(), 0);
    }

    #[test]
    fn quit_and_errors() {
        let waits = Waits::default();
        let (a, ra) = recorder();
        let (b, rb) = recorder();
        let (c, rc) = recorder();
        let wa = waits.start(ra);
        let wb = waits.start(rb);
        let wc = waits.start(rc);
        waits.set_docs(wa, vec!["d1".into(), "d2".into()]);
        waits.set_docs(wb, vec!["d3".into()]);
        waits.fail(wc, "can't open".into());
        // d1's window closed as the app quits, d2's later: still 2.
        waits.closed(&["d1".into()], 2);
        waits.closed(&["d2".into()], 0);
        assert_eq!(*a.lock().unwrap(), vec![Reply::Exit { code: 2 }]);
        assert!(matches!(c.lock().unwrap()[0], Reply::Error { .. }));
        waits.quit_all();
        assert_eq!(*b.lock().unwrap(), vec![Reply::Exit { code: 2 }]);
        // No tabs at all: released at once.
        let (d, rd) = recorder();
        let wd = waits.start(rd);
        waits.set_docs(wd, vec![]);
        assert_eq!(*d.lock().unwrap(), vec![Reply::Exit { code: 0 }]);
    }

    #[test]
    fn unreadable_files() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!unreadable(&dir.path().join("missing.md")));
        let f = dir.path().join("a.md");
        std::fs::write(&f, "x").unwrap();
        assert!(!unreadable(&f));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o000)).unwrap();
            // Root reads anything: only meaningful as a normal user.
            if std::fs::File::open(&f).is_err() {
                assert!(unreadable(&f));
            }
            std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o644)).unwrap();
        }
    }
}
