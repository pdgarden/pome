//! macOS "Install `pome` command in PATH" (EDITOR_SPEC §3), like VS Code's
//! `code`: a small shell launcher in `/usr/local/bin` that runs this app's
//! executable (which detaches itself from the terminal, `cli.rs`). Admin
//! prompt when the folder isn't writable; `~/.local/bin` if that is refused.

use std::path::{Path, PathBuf};
use std::process::Command;

/// First line after the shebang; uninstall only removes files carrying it.
const MARKER: &str = "# pome command-line launcher";
const NAME: &str = "pome";
const SYSTEM_DIR: &str = "/usr/local/bin";

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    pub path: String,
    /// Shown to the user (fallback folder, PATH hint).
    pub note: Option<String>,
}

/// `exe` quoted for `sh`.
fn sh_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', r"'\''"))
}

pub fn launcher_script(exe: &Path) -> String {
    format!(
        "#!/bin/sh\n{MARKER} (installed by pome; remove it with “Uninstall ‘pome’ Command”)\n\
         exec {} \"$@\"\n",
        sh_quote(&exe.to_string_lossy())
    )
}

pub fn is_ours(path: &Path) -> bool {
    std::fs::read_to_string(path).is_ok_and(|s| s.contains(MARKER))
}

fn user_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/bin"))
}

fn on_path(dir: &Path) -> bool {
    std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|d| d == dir))
}

/// Writes the launcher at `target` without privileges.
fn write_plain(target: &Path, script: &str) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    if let Some(dir) = target.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let _ = std::fs::remove_file(target); // a symlink would be written through
    std::fs::write(target, script)?;
    std::fs::set_permissions(target, std::fs::Permissions::from_mode(0o755))
}

/// Runs `script` (with `argv` as `$1`…) as root, through the macOS admin
/// password prompt. `Ok(false)` = the user cancelled.
fn run_as_admin(script: &str, argv: &[&str]) -> Result<bool, String> {
    let apple = format!(
        "on run argv\n do shell script \"/bin/sh -c \" & quoted form of {} & \" sh \" & \
         (quoted form of item 1 of argv) & \" \" & (quoted form of item 2 of argv) \
         with administrator privileges\nend run",
        applescript_string(script)
    );
    let out = Command::new("/usr/bin/osascript")
        .arg("-e")
        .arg(apple)
        .args(argv)
        .output()
        .map_err(|e| e.to_string())?;
    if out.status.success() {
        return Ok(true);
    }
    let err = String::from_utf8_lossy(&out.stderr);
    if err.contains("-128") {
        return Ok(false); // User canceled.
    }
    Err(err.trim().to_owned())
}

fn applescript_string(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
}

/// Installs the launcher for `exe`.
pub fn install(exe: &Path) -> Result<Installed, String> {
    let script = launcher_script(exe);
    let target = Path::new(SYSTEM_DIR).join(NAME);
    if target.exists() && !is_ours(&target) {
        return Err(format!(
            "{} already exists and isn't pome's launcher: remove it first.",
            target.display()
        ));
    }
    match write_plain(&target, &script) {
        Ok(()) => return Ok(installed(&target, None)),
        Err(e) if e.kind() != std::io::ErrorKind::PermissionDenied => {
            crate::logs::warn(&format!("install launcher: {e}"));
        }
        Err(_) => {}
    }
    // Not writable: the admin prompt, through a temp copy of the script.
    let tmp = tempfile::NamedTempFile::new().map_err(|e| e.to_string())?;
    std::fs::write(tmp.path(), &script).map_err(|e| e.to_string())?;
    let copy = r#"mkdir -p "$(dirname "$2")" && rm -f "$2" && cp "$1" "$2" && chmod 755 "$2""#;
    let src = tmp.path().to_string_lossy().into_owned();
    let dst = target.to_string_lossy().into_owned();
    match run_as_admin(copy, &[&src, &dst]) {
        Ok(true) => return Ok(installed(&target, None)),
        Ok(false) => {}
        Err(e) => crate::logs::warn(&format!("install launcher as admin: {e}")),
    }
    // Refused or failed: the user's own bin folder.
    let dir = user_dir().ok_or("no home folder")?;
    let target = dir.join(NAME);
    if target.exists() && !is_ours(&target) {
        return Err(format!(
            "{} already exists and isn't pome's launcher.",
            target.display()
        ));
    }
    write_plain(&target, &script).map_err(|e| format!("{}: {e}", target.display()))?;
    let mut note = format!(
        "Installed in {} ({SYSTEM_DIR} needs an administrator).",
        dir.display()
    );
    if !on_path(&dir) {
        note.push_str(&format!(
            " Add it to your PATH: echo 'export PATH=\"{}:$PATH\"' >> ~/.zshrc",
            dir.display()
        ));
    }
    Ok(installed(&target, Some(note)))
}

fn installed(target: &Path, note: Option<String>) -> Installed {
    Installed {
        path: target.to_string_lossy().into_owned(),
        note,
    }
}

/// Removes pome's launchers; returns the paths removed.
pub fn uninstall() -> Result<Vec<String>, String> {
    let mut removed = Vec::new();
    let candidates = [
        Some(Path::new(SYSTEM_DIR).join(NAME)),
        user_dir().map(|d| d.join(NAME)),
    ];
    for target in candidates.into_iter().flatten() {
        if !is_ours(&target) {
            continue;
        }
        match std::fs::remove_file(&target) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => {
                let dst = target.to_string_lossy().into_owned();
                if !run_as_admin(r#"rm -f "$2""#, &["", &dst])? {
                    continue;
                }
            }
            Err(e) => return Err(format!("{}: {e}", target.display())),
        }
        removed.push(target.to_string_lossy().into_owned());
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launcher_quotes_the_path() {
        let s = launcher_script(Path::new("/Apps/it's pome.app/Contents/MacOS/pome"));
        assert!(s.starts_with("#!/bin/sh\n# pome command-line launcher"));
        assert!(s.contains(r#"exec '/Apps/it'\''s pome.app/Contents/MacOS/pome' "$@""#));
    }

    #[test]
    fn written_launcher_runs_and_is_recognized() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("bin/pome");
        write_plain(&target, &launcher_script(Path::new("/bin/echo"))).unwrap();
        assert!(is_ours(&target));
        let out = Command::new(&target).args(["a b", "c"]).output().unwrap();
        assert_eq!(String::from_utf8_lossy(&out.stdout), "a b c\n");
        std::fs::write(dir.path().join("other"), "#!/bin/sh\n").unwrap();
        assert!(!is_ours(&dir.path().join("other")));
    }
}
