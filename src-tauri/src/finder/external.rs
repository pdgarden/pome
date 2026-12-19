//! Files pome doesn't edit (FINDER_SPEC §7): opened in their default app,
//! unless the OS would run them; those are revealed in the file manager.

use crate::links::reveal_path;
use std::path::Path;
use std::process::Command;

/// Types that run, or launch something else, when opened. Case-insensitive.
const EXECUTABLE: &[&str] = &[
    // macOS
    "command", "tool", "terminal", "workflow", "action", "scpt", "scptd", "fileloc", "inetloc",
    "pkg", "mpkg", // Linux
    "desktop", "appimage", "run", "deb", "rpm", // Windows
    "exe", "com", "bat", "cmd", "ps1", "vbs", "vbe", "wsf", "wsh", "jse", "msi", "msp", "scr",
    "pif", "lnk", "reg", "hta", "cpl", "url", // An interpreter may be their default app.
    "sh", "bash", "zsh", "fish", "csh", "py", "pyw", "jar",
];

/// Scripts Windows runs, plain source files elsewhere.
const EXECUTABLE_WINDOWS: &[&str] = &["js"];

fn runs(path: &Path) -> bool {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
    let among = |list: &[&str]| list.iter().any(|e| e.eq_ignore_ascii_case(ext));
    among(EXECUTABLE) || (cfg!(windows) && among(EXECUTABLE_WINDOWS)) || has_execute_bit(path)
}

#[cfg(unix)]
fn has_execute_bit(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    // Unknown counts as executable: it is then only shown.
    path.metadata()
        .map_or(true, |m| m.permissions().mode() & 0o111 != 0)
}

#[cfg(not(unix))]
fn has_execute_bit(_: &Path) -> bool {
    false
}

/// What opening `path` does.
#[derive(Debug, PartialEq, Eq)]
enum Action {
    Open,
    Reveal,
}

fn action(path: &Path) -> Result<Action, String> {
    // A link is judged by its own name and by what it leads to.
    let real = path.canonicalize().map_err(|e| e.to_string())?;
    if !real.is_file() {
        return Err("Not a regular file".to_owned());
    }
    Ok(if runs(path) || runs(&real) {
        Action::Reveal
    } else {
        Action::Open
    })
}

/// Opens `path` (absolute); `false` = revealed instead.
pub fn open(path: &Path) -> Result<bool, String> {
    if action(path)? == Action::Reveal {
        reveal_path(path.to_string_lossy().into_owned())?;
        return Ok(false);
    }
    if cfg!(target_os = "macos") {
        // Returns at once, with an error when no app opens this type.
        let out = Command::new("/usr/bin/open")
            .arg(path)
            .output()
            .map_err(|e| e.to_string())?;
        if !out.status.success() {
            return Err("No application opens this file".to_owned());
        }
    } else {
        let opener = if cfg!(windows) {
            "explorer"
        } else {
            "xdg-open"
        };
        Command::new(opener)
            .arg(path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::super::testutil::root;
    use super::*;

    #[test]
    fn executables_are_revealed() {
        let (_d, r) = root(&[
            "logo.png",
            "a.PDF",
            "Run.COMMAND",
            "setup.exe",
            "x.desktop",
            "noext",
        ]);
        let of = |p: &str| action(&r.join(p));
        for p in ["logo.png", "a.PDF", "noext"] {
            assert_eq!(of(p), Ok(Action::Open), "{p}");
        }
        for p in ["Run.COMMAND", "setup.exe", "x.desktop"] {
            assert_eq!(of(p), Ok(Action::Reveal), "{p}");
        }
        assert!(of("gone.png").is_err());
        assert!(action(&r).is_err(), "a folder");
    }

    #[cfg(unix)]
    #[test]
    fn execute_permission_and_links() {
        use std::os::unix::fs::{PermissionsExt, symlink};
        let (_d, r) = root(&["logo.png", "tool.bin", "run.command"]);
        for mode in [0o744, 0o654, 0o645] {
            let p = std::fs::Permissions::from_mode(mode);
            std::fs::set_permissions(r.join("tool.bin"), p).unwrap();
            assert_eq!(action(&r.join("tool.bin")), Ok(Action::Reveal), "{mode:o}");
        }
        symlink(r.join("tool.bin"), r.join("innocent.png")).unwrap();
        symlink(r.join("run.command"), r.join("notes.pdf")).unwrap();
        symlink(r.join("logo.png"), r.join("other.png")).unwrap();
        assert_eq!(action(&r.join("innocent.png")), Ok(Action::Reveal));
        assert_eq!(action(&r.join("notes.pdf")), Ok(Action::Reveal));
        assert_eq!(action(&r.join("other.png")), Ok(Action::Open));
    }
}
