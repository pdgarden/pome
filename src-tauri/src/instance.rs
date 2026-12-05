//! Single instance (EDITOR_SPEC §3): one pome process serves every window.
//! The app listens on a local socket; a `pome …` command first tries to reach
//! it, sends `{cwd, args, stdin}` and exits — or, with `--wait`, stays until
//! the app replies with an exit code. No app answering: the command starts
//! one in the background and forwards to it (`cli::launch_background`).
//!
//! Protocol: one JSON line from the command (`Request`), JSON lines back
//! (`Reply`): `accepted`, then with `--wait` an `exit`; `error` instead when
//! the request can't be served. A connection closed while waiting = the app
//! is gone (exit 2).
//!
//! Transport: a Unix domain socket in the user's temporary folder (short
//! path: macOS limits it to ~104 bytes), mode 0600. Windows' named pipe comes
//! with step 26: there, no instance is ever found (one process per command).

use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::time::{Duration, Instant};

/// Names a separate instance (tests, benchmarks): `pome-<name>.sock`, and the
/// background app is started directly (LaunchServices would drop the
/// variable).
pub const INSTANCE_ENV: &str = "POME_INSTANCE";

/// Largest stdin accepted by `pome -` (§3).
pub const MAX_STDIN: usize = 50 * 1024 * 1024;

/// A command line forwarded to the running app.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    /// The caller's working folder: relative paths resolve against it.
    pub cwd: PathBuf,
    /// Arguments, program name excluded (parsed again by the app).
    pub args: Vec<String>,
    /// `pome -`: what the command read from stdin.
    #[serde(default)]
    pub stdin: Option<String>,
    /// Stdin wasn't valid UTF-8 (decoded lossily: the app warns).
    #[serde(default)]
    pub stdin_lossy: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Reply {
    Accepted,
    /// `--wait` is over: the command exits with `code`.
    Exit {
        code: i32,
    },
    Error {
        message: String,
    },
}

/// The socket of this instance name (debug builds have their own, so a dev
/// build never forwards to the installed app).
pub fn socket_path() -> PathBuf {
    let name = match std::env::var(INSTANCE_ENV) {
        Ok(n) if !n.is_empty() && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') => n,
        _ if cfg!(debug_assertions) => "dev".to_owned(),
        _ => String::new(),
    };
    socket_path_in(&std::env::temp_dir(), user_id(), &name)
}

fn socket_path_in(dir: &std::path::Path, uid: u32, name: &str) -> PathBuf {
    let suffix = if name.is_empty() {
        String::new()
    } else {
        format!("-{name}")
    };
    dir.join(format!("pome-{uid}{suffix}.sock"))
}

#[cfg(unix)]
fn user_id() -> u32 {
    // SAFETY: getuid has no preconditions and can't fail.
    unsafe { libc::getuid() }
}

#[cfg(not(unix))]
fn user_id() -> u32 {
    0
}

/// Reads stdin for `pome -` (to EOF, at most `MAX_STDIN` bytes); invalid
/// UTF-8 is decoded lossily (`true`).
pub fn read_stdin(input: impl std::io::Read) -> Result<(String, bool), String> {
    let mut bytes = Vec::new();
    input
        .take(MAX_STDIN as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("can't read stdin: {e}"))?;
    if bytes.len() > MAX_STDIN {
        return Err(format!(
            "stdin is larger than {} MB",
            MAX_STDIN / 1024 / 1024
        ));
    }
    Ok(match String::from_utf8(bytes) {
        Ok(s) => (s, false),
        Err(e) => (String::from_utf8_lossy(e.as_bytes()).into_owned(), true),
    })
}

/// Sends `request` over `stream` and follows the replies. Returns the exit
/// code of the command.
pub fn forward<S: std::io::Read + Write>(stream: S, request: &Request, wait: bool) -> i32 {
    let mut stream = stream;
    let mut line = match serde_json::to_string(request) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("pome: {e}");
            return 1;
        }
    };
    line.push('\n');
    if let Err(e) = stream
        .write_all(line.as_bytes())
        .and_then(|()| stream.flush())
    {
        eprintln!("pome: can't reach the running app: {e}");
        return 1;
    }
    let mut accepted = false;
    for l in BufReader::new(stream).lines() {
        let Ok(l) = l else { break };
        match serde_json::from_str::<Reply>(&l) {
            Ok(Reply::Accepted) => {
                accepted = true;
                if !wait {
                    return 0;
                }
            }
            Ok(Reply::Exit { code }) => return code,
            Ok(Reply::Error { message }) => {
                eprintln!("pome: {message}");
                return 1;
            }
            Err(_) => {}
        }
    }
    if accepted {
        2 // the app quit (or crashed) while we waited
    } else {
        eprintln!("pome: the running app didn't answer");
        1
    }
}

/// One served connection: replies go back to the command.
pub struct Conn {
    #[cfg(unix)]
    stream: std::os::unix::net::UnixStream,
}

impl Conn {
    pub fn reply(&mut self, reply: &Reply) {
        #[cfg(unix)]
        {
            let Ok(mut line) = serde_json::to_string(reply) else {
                return;
            };
            line.push('\n');
            // The command may be gone (Ctrl+C): nothing to do then.
            let _ = self.stream.write_all(line.as_bytes());
        }
        #[cfg(not(unix))]
        let _ = reply;
    }
}

#[cfg(unix)]
pub use unix::{Listener, bind, connect, connect_retry};

#[cfg(unix)]
mod unix {
    use super::*;
    use std::os::unix::net::{UnixListener, UnixStream};

    pub struct Listener {
        listener: UnixListener,
        path: PathBuf,
    }

    /// The running app's socket, if one answers.
    pub fn connect() -> Option<UnixStream> {
        UnixStream::connect(socket_path()).ok()
    }

    /// Connects to an app being started (`--background`), within `timeout`.
    pub fn connect_retry(timeout: Duration) -> Option<UnixStream> {
        let end = Instant::now() + timeout;
        loop {
            if let Some(s) = connect() {
                return Some(s);
            }
            if Instant::now() >= end {
                return None;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    /// Claims the socket. `Ok(None)`: another live instance owns it. A stale
    /// socket (crashed app: nothing accepts) is removed and claimed.
    pub fn bind() -> std::io::Result<Option<Listener>> {
        bind_at(socket_path())
    }

    pub(super) fn bind_at(path: PathBuf) -> std::io::Result<Option<Listener>> {
        for attempt in 0..2 {
            match UnixListener::bind(&path) {
                Ok(listener) => {
                    use std::os::unix::fs::PermissionsExt;
                    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600))?;
                    return Ok(Some(Listener { listener, path }));
                }
                Err(e) if e.kind() == std::io::ErrorKind::AddrInUse && attempt == 0 => {
                    if UnixStream::connect(&path).is_ok() {
                        return Ok(None);
                    }
                    crate::logs::info("stale instance socket removed");
                    std::fs::remove_file(&path)?;
                }
                Err(e) => return Err(e),
            }
        }
        Ok(None)
    }

    impl Listener {
        /// Accepts commands on a thread of its own; each request (read on
        /// its own thread, 5 s at most) goes to `handle` with its connection.
        pub fn serve(self, handle: impl Fn(Request, Conn) + Send + Sync + 'static) {
            let handle = std::sync::Arc::new(handle);
            std::thread::Builder::new()
                .name("pome-instance".into())
                .spawn(move || {
                    for stream in self.listener.incoming() {
                        let Ok(stream) = stream else { continue };
                        let handle = handle.clone();
                        std::thread::spawn(move || {
                            let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                            let mut line = String::new();
                            let read = BufReader::new(&stream).read_line(&mut line);
                            let _ = stream.set_read_timeout(None);
                            let mut conn = Conn { stream };
                            match read.map_err(|e| e.to_string()).and_then(|_| {
                                serde_json::from_str::<Request>(&line).map_err(|e| e.to_string())
                            }) {
                                Ok(req) => handle(req, conn),
                                Err(e) => conn.reply(&Reply::Error {
                                    message: format!("bad request: {e}"),
                                }),
                            }
                        });
                    }
                })
                .map(|_| ())
                .unwrap_or_else(|e| crate::logs::error(&format!("instance thread: {e}")));
        }

        pub fn path(&self) -> &std::path::Path {
            &self.path
        }
    }
}

#[cfg(not(unix))]
pub use other::{Listener, bind, connect, connect_retry};

#[cfg(not(unix))]
mod other {
    use super::*;

    pub struct Listener;

    pub fn connect() -> Option<std::fs::File> {
        None
    }

    pub fn connect_retry(_timeout: Duration) -> Option<std::fs::File> {
        None
    }

    pub fn bind() -> std::io::Result<Option<Listener>> {
        Ok(Some(Listener))
    }

    impl Listener {
        pub fn serve(self, _handle: impl Fn(Request, Conn) + Send + Sync + 'static) {}

        pub fn path(&self) -> &std::path::Path {
            std::path::Path::new("")
        }
    }
}

/// Removes the socket at exit (only if this process created it).
pub fn remove_socket(path: &std::path::Path) {
    if !path.as_os_str().is_empty() {
        let _ = std::fs::remove_file(path);
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::net::UnixStream;

    #[test]
    fn socket_path_is_short_and_named() {
        let p = socket_path_in(std::path::Path::new("/tmp"), 501, "");
        assert_eq!(p, PathBuf::from("/tmp/pome-501.sock"));
        let p = socket_path_in(std::path::Path::new("/tmp"), 501, "bench");
        assert_eq!(p, PathBuf::from("/tmp/pome-501-bench.sock"));
        // macOS's per-user temp folder keeps it well under the 104-byte limit.
        assert!(socket_path().as_os_str().len() < 100);
    }

    #[test]
    fn stdin_utf8_lossy_and_cap() {
        assert_eq!(read_stdin(&b"# hi\n"[..]), Ok(("# hi\n".into(), false)));
        let (s, lossy) = read_stdin(&b"a\xffb"[..]).unwrap();
        assert!(lossy && s.starts_with('a') && s.ends_with('b'));
        let big = vec![b'x'; MAX_STDIN + 1];
        assert!(read_stdin(&big[..]).is_err());
    }

    fn served(dir: &std::path::Path) -> PathBuf {
        let path = dir.join("s.sock");
        let listener = unix::bind_at(path.clone()).unwrap().unwrap();
        listener.serve(|req, mut conn| {
            conn.reply(&Reply::Accepted);
            if req.args.first().map(String::as_str) == Some("--wait") {
                // Paths were sent as typed, with the caller's cwd.
                let code = if req.cwd == std::path::Path::new("/w") {
                    0
                } else {
                    3
                };
                conn.reply(&Reply::Exit { code });
            }
        });
        path
    }

    #[test]
    fn round_trip_accept_and_wait() {
        let dir = tempfile::tempdir().unwrap();
        let path = served(dir.path());
        let req = Request {
            cwd: "/w".into(),
            args: vec!["a.md".into()],
            ..Request::default()
        };
        assert_eq!(forward(UnixStream::connect(&path).unwrap(), &req, false), 0);
        let req = Request {
            cwd: "/w".into(),
            args: vec!["--wait".into()],
            stdin: Some("text".into()),
            ..Request::default()
        };
        assert_eq!(forward(UnixStream::connect(&path).unwrap(), &req, true), 0);
    }

    #[test]
    fn closed_while_waiting_is_exit_2() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("s.sock");
        let listener = unix::bind_at(path.clone()).unwrap().unwrap();
        listener.serve(|_req, mut conn| {
            conn.reply(&Reply::Accepted);
            drop(conn); // the app quits
        });
        let req = Request::default();
        assert_eq!(forward(UnixStream::connect(&path).unwrap(), &req, true), 2);
    }

    #[test]
    fn stale_socket_is_replaced_live_one_kept() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("s.sock");
        // A crashed app leaves its socket file behind: nothing accepts.
        drop(std::os::unix::net::UnixListener::bind(&path).unwrap());
        assert!(path.exists());
        let live = unix::bind_at(path.clone()).unwrap();
        assert!(live.is_some(), "stale socket claimed");
        // While it is alive, a second app doesn't take it over.
        assert!(unix::bind_at(path.clone()).unwrap().is_none());
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }
}
