//! The log (EDITOR_SPEC §13.6): `<app data>/logs/pome.log`, rotated over
//! 5 × 1 MB (`pome.log`, `pome.1.log` … `pome.4.log`). Errors, warnings and
//! startup phases always; perf timings only with `debug.perf` (`perf.rs`).
//! Never document content.
//!
//! Lines are `<epoch ms>\t+<ms since main>\t<what>` (bench scripts line them
//! up with their launch time); warnings and errors start with `WARN ` /
//! `ERROR `.

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock, PoisonError};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

pub const MAX_LOG_BYTES: u64 = 1024 * 1024;
/// `pome.log` + 4 rotated files.
pub const LOG_FILES: usize = 5;

struct Logger {
    start: Instant,
    perf: AtomicBool,
    sink: Mutex<Sink>,
}

enum Sink {
    /// Before the app data folder is known (`setup`): lines kept in memory,
    /// perf lines tagged so they can be dropped if `debug.perf` turns out off.
    Pending(Vec<(bool, String)>),
    File {
        dir: PathBuf,
        file: File,
        size: u64,
    },
    /// The log couldn't be opened: lines go to stderr.
    Stderr,
}

static LOGGER: OnceLock<Logger> = OnceLock::new();

fn logger() -> &'static Logger {
    LOGGER.get_or_init(|| Logger {
        start: Instant::now(),
        perf: AtomicBool::new(false),
        sink: Mutex::new(Sink::Pending(Vec::new())),
    })
}

pub fn epoch_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

/// Call first thing in `main`: takes the reference time; `perf` = asked for
/// by the environment / command line (the setting may turn it on later).
pub fn init(perf: bool) {
    logger().perf.store(perf, Ordering::Relaxed);
}

pub fn perf_enabled() -> bool {
    logger().perf.load(Ordering::Relaxed)
}

pub fn set_perf(on: bool) {
    logger().perf.store(on, Ordering::Relaxed);
}

/// Opens `dir/pome.log` and writes the lines logged so far (perf lines only
/// if `debug.perf` is on by now). Called from `setup`.
pub fn open(dir: &Path) {
    let perf = perf_enabled();
    let mut sink = logger().sink.lock().unwrap_or_else(PoisonError::into_inner);
    let Sink::Pending(lines) = &mut *sink else {
        return;
    };
    let lines: Vec<String> = std::mem::take(lines)
        .into_iter()
        .filter(|(is_perf, _)| perf || !is_perf)
        .map(|(_, l)| l)
        .collect();
    *sink = match open_log(dir) {
        Ok((mut file, mut size)) => {
            for l in &lines {
                if writeln!(file, "{l}").is_ok() {
                    size += l.len() as u64 + 1;
                }
            }
            Sink::File {
                dir: dir.to_path_buf(),
                file,
                size,
            }
        }
        Err(e) => {
            eprintln!("pome: can't open the log in {}: {e}", dir.display());
            for l in &lines {
                eprintln!("{l}");
            }
            Sink::Stderr
        }
    };
}

/// The log folder, once opened.
pub fn dir() -> Option<PathBuf> {
    let sink = logger().sink.lock().unwrap_or_else(PoisonError::into_inner);
    match &*sink {
        Sink::File { dir, .. } => Some(dir.clone()),
        _ => None,
    }
}

pub fn log_path(dir: &Path) -> PathBuf {
    dir.join("pome.log")
}

fn rotated(dir: &Path, n: usize) -> PathBuf {
    dir.join(format!("pome.{n}.log"))
}

/// `pome.log` → `pome.1.log` → … → `pome.4.log` (the oldest is dropped).
fn rotate(dir: &Path) -> std::io::Result<()> {
    let _ = fs::remove_file(rotated(dir, LOG_FILES - 1));
    for n in (1..LOG_FILES - 1).rev() {
        let from = rotated(dir, n);
        if from.exists() {
            fs::rename(&from, rotated(dir, n + 1))?;
        }
    }
    fs::rename(log_path(dir), rotated(dir, 1))
}

fn open_log(dir: &Path) -> std::io::Result<(File, u64)> {
    fs::create_dir_all(dir)?;
    let path = log_path(dir);
    let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let size = if size > MAX_LOG_BYTES {
        rotate(dir)?;
        0
    } else {
        size
    };
    let file = OpenOptions::new().create(true).append(true).open(path)?;
    Ok((file, size))
}

fn write(is_perf: bool, at: Option<f64>, what: &str) {
    let log = logger();
    let now = epoch_ms();
    let at = at.unwrap_or(now);
    let since_main = log.start.elapsed().as_secs_f64() * 1000.0 - (now - at);
    let line = format!("{at:.1}\t+{since_main:.1}\t{what}");
    if cfg!(debug_assertions) {
        eprintln!("[log] {line}");
    }
    let mut sink = log.sink.lock().unwrap_or_else(PoisonError::into_inner);
    match &mut *sink {
        Sink::Pending(lines) => lines.push((is_perf, line)),
        Sink::File { dir, file, size } => {
            if *size > MAX_LOG_BYTES
                && let Ok((f, s)) = rotate(dir).and_then(|()| open_log(dir))
            {
                *file = f;
                *size = s;
            }
            if writeln!(file, "{line}").is_ok() {
                *size += line.len() as u64 + 1;
            }
        }
        Sink::Stderr => eprintln!("{line}"),
    }
}

/// A perf line (no-op when `debug.perf` is off); `at` = when it happened
/// (epoch ms, e.g. from the webview's clock), default now.
pub fn perf(at: Option<f64>, what: &str) {
    if perf_enabled() {
        write(true, at, what);
    }
}

/// Startup phases and other events worth a line in every log.
pub fn info(what: &str) {
    write(false, None, what);
}

pub fn warn(what: &str) {
    write(false, None, &format!("WARN {what}"));
}

pub fn error(what: &str) {
    write(false, None, &format!("ERROR {what}"));
}

/// A panic message without the text it may quote (`str` slicing panics
/// quote the string, which may be document content).
pub fn scrub_panic_message(msg: &str) -> String {
    match (msg.find('`'), msg.rfind('`')) {
        (Some(a), Some(b)) if b > a => format!("{}`…`{}", &msg[..a], &msg[b + 1..]),
        _ => msg.to_owned(),
    }
}

/// Rust panics (§13.6): message, location and backtrace to the log, then
/// `notify` (a toast with "Open log folder" in every window).
pub fn install_panic_hook(notify: impl Fn() + Send + Sync + 'static) {
    std::panic::set_hook(Box::new(move |info| {
        let payload = info.payload();
        let msg = payload
            .downcast_ref::<&str>()
            .map(|s| (*s).to_owned())
            .or_else(|| payload.downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "panic".into());
        let at = info
            .location()
            .map(|l| format!("{}:{}", l.file(), l.line()))
            .unwrap_or_default();
        let thread = std::thread::current().name().unwrap_or("?").to_owned();
        let bt = std::backtrace::Backtrace::force_capture();
        error(&format!(
            "panic in thread {thread} at {at}: {}\n{bt}",
            scrub_panic_message(&msg)
        ));
        notify();
    }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rotates_over_one_megabyte_keeping_five_files() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        for n in 1..LOG_FILES {
            fs::write(rotated(d, n), format!("old {n}")).unwrap();
        }
        fs::write(log_path(d), vec![b'x'; MAX_LOG_BYTES as usize + 1]).unwrap();
        let (mut f, size) = open_log(d).unwrap();
        assert_eq!(size, 0);
        writeln!(f, "fresh").unwrap();
        assert_eq!(fs::read_to_string(log_path(d)).unwrap(), "fresh\n");
        assert_eq!(
            fs::read(rotated(d, 1)).unwrap().len(),
            MAX_LOG_BYTES as usize + 1
        );
        assert_eq!(fs::read_to_string(rotated(d, 2)).unwrap(), "old 1");
        assert_eq!(fs::read_to_string(rotated(d, 4)).unwrap(), "old 3");
        assert!(!rotated(d, 5).exists());
    }

    #[test]
    fn small_log_is_appended() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(log_path(dir.path()), "a\n").unwrap();
        let (_, size) = open_log(dir.path()).unwrap();
        assert_eq!(size, 2);
        assert!(!rotated(dir.path(), 1).exists());
    }

    #[test]
    fn panic_messages_lose_quoted_text() {
        assert_eq!(
            scrub_panic_message("byte index 3 is not a char boundary of `secret text`"),
            "byte index 3 is not a char boundary of `…`"
        );
        assert_eq!(scrub_panic_message("plain"), "plain");
    }
}
