//! Files the OS hands to the app (EDITOR_SPEC §15 "Open with pome"): Finder's
//! "Open With", a double-click when pome is the default app, `open file.md`, a
//! drop on the Dock icon. macOS sends them as an Apple Event (`RunEvent::Opened`),
//! not on the command line, to the running instance (warm) or right after
//! launch (cold).
//!
//! A cold launch by the OS has no arguments, which alone would mean `pome .`
//! (an empty window). When it may carry files, that default request is held
//! until `RunEvent::Ready`: AppKit delivers a launch's files before
//! `applicationDidFinishLaunching` (seen: open event, then setup, then
//! `Ready`), so files received by then replace it, else it is served as before.

use crate::instance::Request;
use std::path::PathBuf;
use std::sync::{Mutex, PoisonError};
use tauri::AppHandle;

#[derive(Default)]
struct Inner {
    /// `RunEvent::Ready` came (setup done: requests can be served).
    ready: bool,
    /// Files received before `ready`.
    pending: Vec<PathBuf>,
    /// The launch's own request, held (`hold`).
    held: Option<Request>,
}

static STATE: Mutex<Inner> = Mutex::new(Inner {
    ready: false,
    pending: Vec::new(),
    held: None,
});

fn lock() -> std::sync::MutexGuard<'static, Inner> {
    STATE.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The launch request may stand for an OS open (macOS, no arguments, no
/// stdin, no terminal): hold it instead of serving it in setup.
pub fn should_hold(req: &Request, terminal: bool) -> bool {
    // Old systems add a process serial number when the Finder launches an app.
    let bare = req.args.iter().all(|a| a.starts_with("-psn_"));
    cfg!(target_os = "macos") && bare && req.stdin.is_none() && !terminal
}

/// Keeps the launch request until `ready` decides.
pub fn hold(req: Request) {
    lock().held = Some(req);
}

/// The request for files opened by the OS: `pome -- <paths>` from the home
/// folder (paths are absolute; `--` so a name starting with `-` is a path).
pub fn request_for(paths: &[PathBuf], home: PathBuf) -> Request {
    let mut args = vec!["--".to_owned()];
    args.extend(paths.iter().map(|p| p.to_string_lossy().into_owned()));
    Request {
        cwd: home,
        args,
        ..Request::default()
    }
}

/// Local paths of `file://` URLs (others are ignored).
pub fn paths_of(urls: &[tauri::Url]) -> Vec<PathBuf> {
    urls.iter()
        .filter(|u| u.scheme() == "file")
        .filter_map(|u| u.to_file_path().ok())
        .collect()
}

fn home() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/"))
}

fn serve(app: &AppHandle, paths: &[PathBuf]) {
    crate::logs::info(&format!("os open: {} file(s)", paths.len()));
    crate::requests::handle(app, request_for(paths, home()), None);
}

/// `RunEvent::Opened`.
pub fn opened(app: &AppHandle, urls: &[tauri::Url]) {
    let paths = paths_of(urls);
    if paths.is_empty() {
        return;
    }
    let mut s = lock();
    if !s.ready {
        s.pending.extend(paths);
        return;
    }
    drop(s);
    serve(app, &paths);
}

/// `RunEvent::Ready`: the files received so far instead of the held
/// request (no empty window next to them), else the held request.
pub fn ready(app: &AppHandle) {
    let mut s = lock();
    s.ready = true;
    let pending = std::mem::take(&mut s.pending);
    let held = s.held.take();
    drop(s);
    if !pending.is_empty() {
        serve(app, &pending);
    } else if let Some(req) = held {
        crate::requests::handle(app, req, None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_for_files() {
        let r = request_for(
            &[PathBuf::from("/a/b.md"), PathBuf::from("/c/-d.md")],
            PathBuf::from("/Users/x"),
        );
        assert_eq!(r.args, ["--", "/a/b.md", "/c/-d.md"]);
        assert_eq!(r.cwd, PathBuf::from("/Users/x"));
        assert!(r.stdin.is_none());
    }

    #[test]
    fn file_urls_only() {
        let urls: Vec<tauri::Url> = ["file:///tmp/a%20b.md", "https://example.com/x.md"]
            .iter()
            .map(|u| u.parse().unwrap())
            .collect();
        assert_eq!(paths_of(&urls), [PathBuf::from("/tmp/a b.md")]);
    }

    #[test]
    fn hold_only_a_bare_launch_without_terminal() {
        let bare = Request::default();
        assert_eq!(should_hold(&bare, false), cfg!(target_os = "macos"));
        assert!(!should_hold(&bare, true));
        let args = Request {
            args: vec!["a.md".into()],
            ..Request::default()
        };
        assert!(!should_hold(&args, false));
    }
}
