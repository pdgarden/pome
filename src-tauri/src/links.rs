//! Links clicked in the preview (EDITOR_SPEC §7): the preview classifies the
//! link (`app/preview/links.ts`) and asks for one of these. Each command
//! checks its own argument again: the page is not trusted to have done it.
//!
//! - `open_url`: `http(s)` / `mailto` only, in the system browser / mail app.
//! - a local markdown file opens as a tab (`open::open_documents`).
//! - `reveal_path`: any other existing local file, selected in the file
//!   manager; never opened or executed.

use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::Url;

/// Schemes `open_url` hands to the system.
const SCHEMES: [&str; 3] = ["http", "https", "mailto"];

/// Whether a window (or its preview iframe) may load `url`: the app's own
/// pages only. A web page would replace the app, with no way back (§7).
pub fn is_app_page(url: &Url, dev: bool) -> bool {
    match url.scheme() {
        "tauri" => true,
        "about" => matches!(url.path(), "blank" | "srcdoc"),
        // `tauri.localhost`: Windows; `localhost:1420`: the dev server.
        "http" | "https" => match url.host_str() {
            Some("tauri.localhost") => true,
            Some("localhost") => dev && url.port() == Some(1420),
            _ => false,
        },
        _ => false,
    }
}

/// Markdown extensions a link opens in pome (the open dialog's filter, §4.2).
const MARKDOWN: [&str; 5] = ["md", "markdown", "mdown", "mkd", "mkdn"];

/// The URL if its scheme may be opened, else an error.
pub fn checked_url(url: &str) -> Result<&str, String> {
    let url = url.trim();
    let scheme = url
        .split_once(':')
        .map(|(s, _)| s.to_ascii_lowercase())
        .ok_or("not a URL")?;
    if !SCHEMES.contains(&scheme.as_str()) {
        return Err(format!("links with “{scheme}:” are not opened"));
    }
    // No control characters or spaces: one argument, nothing a shell or
    // `open` could read as an option or a second target.
    if url.starts_with('-') || url.chars().any(|c| c.is_control() || c == ' ') {
        return Err("malformed URL".into());
    }
    Ok(url)
}

/// An absolute path to a markdown file (it need not exist: pome creates it on
/// first save, like `pome new.md`). Used by the image import checks.
pub fn checked_markdown(path: &str) -> Result<PathBuf, String> {
    let p = Path::new(path);
    if !p.is_absolute() {
        return Err("not an absolute path".into());
    }
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    match ext {
        Some(e) if MARKDOWN.contains(&e.as_str()) => Ok(p.to_path_buf()),
        _ => Err("not a markdown file".into()),
    }
}

/// An absolute path to an existing file or folder.
pub fn checked_reveal(path: &str) -> Result<PathBuf, String> {
    let p = Path::new(path);
    if !p.is_absolute() {
        return Err("not an absolute path".into());
    }
    if !p.exists() {
        return Err("file not found".into());
    }
    Ok(p.to_path_buf())
}

#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    let url = checked_url(&url)?;
    let mut cmd = if cfg!(target_os = "macos") {
        Command::new("/usr/bin/open")
    } else if cfg!(windows) {
        let mut c = Command::new("rundll32");
        c.arg("url.dll,FileProtocolHandler");
        c
    } else {
        Command::new("xdg-open")
    };
    cmd.arg(url).spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn reveal_path(path: String) -> Result<(), String> {
    let path = checked_reveal(&path)?;
    let status = if cfg!(target_os = "macos") {
        Command::new("/usr/bin/open").arg("-R").arg(&path).spawn()
    } else if cfg!(windows) {
        let mut arg = std::ffi::OsString::from("/select,");
        arg.push(&path);
        Command::new("explorer").arg(arg).spawn()
    } else {
        // No portable "select": open the folder (step 26 refines it).
        Command::new("xdg-open")
            .arg(path.parent().unwrap_or(&path))
            .spawn()
    };
    status.map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn urls() {
        assert_eq!(
            checked_url("https://x.org/a?b#c"),
            Ok("https://x.org/a?b#c")
        );
        assert!(checked_url("HTTP://x.org").is_ok());
        assert!(checked_url("mailto:a@b.c").is_ok());
        assert!(checked_url("javascript:alert(1)").is_err());
        assert!(checked_url("file:///etc/passwd").is_err());
        assert!(checked_url("vscode://x").is_err());
        assert!(checked_url("/abs/path").is_err());
        assert!(checked_url("https://x.org/a b").is_err());
        assert!(checked_url("https://x.org/\n-a").is_err());
    }

    #[test]
    fn app_pages() {
        let ok = |u: &str, dev| is_app_page(&Url::parse(u).unwrap(), dev);
        assert!(ok("tauri://localhost/index.html", false));
        assert!(ok("tauri://localhost/preview.html", false));
        assert!(ok("http://tauri.localhost/index.html", false));
        assert!(ok("about:blank", false));
        assert!(ok("http://localhost:1420/", true));
        assert!(!ok("http://localhost:1420/", false));
        assert!(!ok("http://localhost:8080/", true));
        assert!(!ok("https://github.com/pdgarden/pome", true));
        assert!(!ok("https://tauri.localhost.evil.org/", false));
        assert!(!ok("file:///etc/passwd", false));
    }

    #[test]
    fn markdown_paths() {
        assert!(checked_markdown("/a/b/c.md").is_ok());
        assert!(checked_markdown("/a/b/c.MARKDOWN").is_ok());
        assert!(checked_markdown("/a/new file.md").is_ok());
        assert!(checked_markdown("c.md").is_err());
        assert!(checked_markdown("/a/b/c.sh").is_err());
        assert!(checked_markdown("/a/b/md").is_err());
    }

    #[test]
    fn reveal_paths() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("x.sh");
        std::fs::write(&f, "echo").unwrap();
        assert!(checked_reveal(f.to_str().unwrap()).is_ok());
        assert!(checked_reveal(dir.path().join("nope").to_str().unwrap()).is_err());
        assert!(checked_reveal("x.sh").is_err());
    }
}
