//! External changes (EDITOR_SPEC §4.4): the document's folder is watched (so
//! a rename over the file by another editor is seen), events are filtered on
//! the file name and debounced, and the file is compared with what pome last
//! read or wrote (content hash), so pome's own saves are never reported.

use super::content_hash;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

/// Bursts (temp file + rename, several writes) end within this delay.
const DEBOUNCE: Duration = Duration::from_millis(100);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileEvent {
    /// The content on disk differs from what pome knows.
    Changed,
    /// The file is gone (deleted or moved away).
    Deleted,
}

/// Hash of the content pome knows to be on disk; `None` = no file.
#[derive(Debug, Default, Clone)]
pub struct Known(Arc<Mutex<Option<u64>>>);

impl Known {
    pub fn new(hash: Option<u64>) -> Self {
        Self(Arc::new(Mutex::new(hash)))
    }

    pub fn get(&self) -> Option<u64> {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Records what pome is about to write (set **before** writing).
    pub fn set(&self, hash: Option<u64>) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = hash;
    }
}

/// Hash of the last content pome wrote to a config file, set **before**
/// writing: tells pome's own changes from another program's, by content.
#[derive(Debug, Default)]
pub struct LastWrite(Mutex<Option<u64>>);

impl LastWrite {
    pub fn record(&self, hash: u64) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(hash);
    }

    /// Whether the content now on disk (`None` = no file) is pome's. Another
    /// program's ends it: writing pome's old content back is a change too.
    pub fn is_own(&self, now: Option<u64>) -> bool {
        let mut last = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let own = now.is_some() && *last == now;
        if !own {
            *last = None;
        }
        own
    }
}

/// Watches one file until dropped.
pub struct FileWatcher {
    path: PathBuf,
    pub known: Known,
    _watcher: RecommendedWatcher,
}

impl FileWatcher {
    /// `path` = the file as opened (symlinks resolved to watch the real
    /// file); `known` = hash of its content as read, `None` if missing.
    pub fn new(
        path: &Path,
        known: Option<u64>,
        on_event: impl Fn(FileEvent) + Send + 'static,
    ) -> notify::Result<Self> {
        let target = super::save::resolve_target(path).unwrap_or_else(|_| path.to_path_buf());
        let dir = target
            .parent()
            .filter(|d| !d.as_os_str().is_empty())
            .unwrap_or(Path::new("."))
            .to_path_buf();
        let name: OsString = target.file_name().unwrap_or_default().to_owned();
        let known = Known::new(known);

        let (tx, rx) = mpsc::channel::<()>();
        let filter_name = name.clone();
        let mut watcher =
            notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
                let Ok(event) = res else { return };
                if event.kind.is_access() {
                    return;
                }
                if event
                    .paths
                    .iter()
                    .any(|p| p.file_name() == Some(&filter_name))
                {
                    let _ = tx.send(());
                }
            })?;
        watcher.watch(&dir, RecursiveMode::NonRecursive)?;

        let file = dir.join(&name);
        let state = known.clone();
        std::thread::Builder::new()
            .name("pome-watch".into())
            .spawn(move || {
                // Ends when the watcher (and its sender) is dropped.
                while rx.recv().is_ok() {
                    loop {
                        match rx.recv_timeout(DEBOUNCE) {
                            Ok(()) => continue,
                            Err(RecvTimeoutError::Timeout) => break,
                            Err(RecvTimeoutError::Disconnected) => return,
                        }
                    }
                    if let Some(e) = check(&file, &state) {
                        on_event(e);
                    }
                }
            })
            .map_err(notify::Error::io)?;
        Ok(Self {
            path: path.to_path_buf(),
            known,
            _watcher: watcher,
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

/// Compares the file with what pome knows; records and reports a difference.
fn check(file: &Path, known: &Known) -> Option<FileEvent> {
    let now = match std::fs::read(file) {
        Ok(bytes) => Some(content_hash(&bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(_) => return None, // unreadable for a moment (being written): next event
    };
    if now == known.get() {
        return None;
    }
    known.set(now);
    Some(if now.is_some() {
        FileEvent::Changed
    } else {
        FileEvent::Deleted
    })
}

#[cfg(test)]
mod tests {
    use super::super::save::write_file;
    use super::*;
    use std::fs;
    use std::time::Instant;

    struct Probe {
        rx: mpsc::Receiver<FileEvent>,
        _w: FileWatcher,
    }

    fn watch(path: &Path) -> Probe {
        let known = fs::read(path).ok().map(|b| content_hash(&b));
        let (tx, rx) = mpsc::channel();
        let w = FileWatcher::new(path, known, move |e| {
            let _ = tx.send(e);
        })
        .unwrap();
        // FSEvents starts delivering slightly after the stream is created.
        std::thread::sleep(Duration::from_millis(300));
        Probe { rx, _w: w }
    }

    impl Probe {
        fn next(&self) -> Option<FileEvent> {
            self.rx.recv_timeout(Duration::from_secs(4)).ok()
        }
        fn none_within(&self, d: Duration) -> bool {
            let end = Instant::now() + d;
            while Instant::now() < end {
                if self.rx.recv_timeout(Duration::from_millis(50)).is_ok() {
                    return false;
                }
            }
            true
        }
    }

    #[test]
    fn own_save_not_reported() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.md");
        fs::write(&p, "old").unwrap();
        let probe = watch(&p);
        probe._w.known.set(Some(content_hash(b"mine")));
        write_file(&p, b"mine").unwrap();
        assert!(probe.none_within(Duration::from_millis(1200)));
    }

    #[test]
    fn external_write_reported_once() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.md");
        fs::write(&p, "old").unwrap();
        let probe = watch(&p);
        fs::write(&p, "theirs").unwrap();
        assert_eq!(probe.next(), Some(FileEvent::Changed));
        assert!(probe.none_within(Duration::from_millis(500)));
    }

    #[test]
    fn rename_over_by_another_tool_detected() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.md");
        fs::write(&p, "old").unwrap();
        let probe = watch(&p);
        let tmp = dir.path().join("a.md.swp");
        fs::write(&tmp, "vim wrote this").unwrap();
        fs::rename(&tmp, &p).unwrap();
        assert_eq!(probe.next(), Some(FileEvent::Changed));
    }

    #[cfg(unix)]
    #[test]
    fn change_of_a_link_target_in_another_folder() {
        let dir = tempfile::tempdir().unwrap();
        let (config, dots) = (dir.path().join("pome"), dir.path().join("dotfiles"));
        fs::create_dir(&config).unwrap();
        fs::create_dir(&dots).unwrap();
        // The target's name differs from the link's.
        let (link, real) = (config.join("settings.json"), dots.join("pome.json"));
        fs::write(&real, "old").unwrap();
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let probe = watch(&link);
        // `git pull`: a new file renamed over the target.
        let tmp = dots.join("tmp");
        fs::write(&tmp, "pulled").unwrap();
        fs::rename(&tmp, &real).unwrap();
        assert_eq!(probe.next(), Some(FileEvent::Changed));
        // Through the link (pome's own save of the file).
        write_file(&link, b"saved").unwrap();
        assert_eq!(probe.next(), Some(FileEvent::Changed));
        assert!(probe.none_within(Duration::from_millis(500)));
    }

    #[test]
    fn deletion_then_recreation() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.md");
        fs::write(&p, "old").unwrap();
        let probe = watch(&p);
        fs::remove_file(&p).unwrap();
        assert_eq!(probe.next(), Some(FileEvent::Deleted));
        fs::write(&p, "back").unwrap();
        assert_eq!(probe.next(), Some(FileEvent::Changed));
    }

    #[test]
    fn other_files_in_the_folder_ignored() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.md");
        fs::write(&p, "old").unwrap();
        let probe = watch(&p);
        fs::write(dir.path().join("b.md"), "x").unwrap();
        assert!(probe.none_within(Duration::from_millis(800)));
    }
}
