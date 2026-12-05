//! Document model (EDITOR_SPEC §14): `{ text, path?, origin }`, plus what the
//! frontend needs to save it back unchanged (encoding, BOM, line endings).

use crate::files::{content_hash, encoding};
use serde::Serialize;
use std::io::ErrorKind;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Origin {
    File,
    Untitled,
    Stdin,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum Eol {
    #[serde(rename = "\n")]
    Lf,
    #[serde(rename = "\r\n")]
    Crlf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    /// Text without the BOM.
    pub text: String,
    pub path: Option<String>,
    pub origin: Origin,
    /// `false` for `pome new.md`: the first save creates the file.
    pub exists: bool,
    /// `encoding_rs` name: `UTF-8`, `UTF-16LE`, `windows-1252`…
    pub encoding: String,
    pub bom: bool,
    pub eol: Eol,
    pub read_only: bool,
    /// The file can be written (or created): "Edit anyway" is offered when it
    /// is opened `--readonly` (§5.7).
    pub writable: bool,
    /// Bytes invalid in `encoding`: read-only, "Reopen with encoding…" (§4.2).
    pub malformed: bool,
    /// Shown to the user once the window is up (read error, bad encoding).
    pub warning: Option<String>,
    /// Hash of the bytes read, for the watcher (§4.4); `None` = no file.
    #[serde(skip)]
    pub disk_hash: Option<u64>,
}

impl Document {
    pub fn untitled() -> Self {
        Self {
            text: String::new(),
            path: None,
            origin: Origin::Untitled,
            exists: false,
            encoding: "UTF-8".into(),
            bom: false,
            eol: Eol::Lf,
            read_only: false,
            writable: true,
            malformed: false,
            warning: None,
            disk_hash: None,
        }
    }

    /// Reads `path`, as UTF-8 / UTF-16 by BOM or in `forced`. A missing file
    /// gives an empty buffer that creates it on save; bytes invalid in the
    /// encoding open read-only so the file can never be corrupted (§4.2).
    pub fn load(path: &Path, forced: Option<&'static encoding_rs::Encoding>) -> Self {
        let mut doc = Self {
            path: Some(path.to_string_lossy().into_owned()),
            origin: Origin::File,
            ..Self::untitled()
        };
        match std::fs::read(path) {
            Ok(bytes) => {
                doc.exists = true;
                doc.disk_hash = Some(content_hash(&bytes));
                let d = encoding::decode(&bytes, forced);
                doc.eol = detect_eol(&d.text);
                doc.text = d.text;
                doc.encoding = d.encoding.into();
                doc.bom = d.bom;
                doc.writable = writable(path);
                // Not writable: read-only, the status bar shows the lock (§5.7).
                doc.read_only = !doc.writable;
                if d.malformed {
                    doc.read_only = true;
                    doc.malformed = true;
                    doc.warning = Some(format!(
                        "This file isn't valid {}. It is open read-only so it can't be damaged: \
                         use “Reopen with Encoding…” to pick its encoding.",
                        d.encoding
                    ));
                }
            }
            Err(e) if e.kind() == ErrorKind::NotFound => {}
            Err(e) => {
                doc.read_only = true;
                doc.writable = false;
                doc.warning = Some(format!("Can't read {}: {e}", path.display()));
            }
        }
        doc
    }
}

/// Whether this process may write the file (`access(W_OK)`: owner, group,
/// ACLs, read-only volumes).
#[cfg(unix)]
pub fn writable(path: &Path) -> bool {
    use std::os::unix::ffi::OsStrExt;
    let Ok(c) = std::ffi::CString::new(path.as_os_str().as_bytes()) else {
        return false;
    };
    // SAFETY: `c` is a valid NUL-terminated path for the duration of the call.
    unsafe { libc::access(c.as_ptr(), libc::W_OK) == 0 }
}

#[cfg(not(unix))]
pub fn writable(path: &Path) -> bool {
    std::fs::metadata(path).is_ok_and(|m| !m.permissions().readonly())
}

/// Majority line ending; LF when there is none or on a tie (§4.2).
pub fn detect_eol(text: &str) -> Eol {
    let lf = text.bytes().filter(|&b| b == b'\n').count();
    let crlf = text.matches("\r\n").count();
    if crlf > lf - crlf { Eol::Crlf } else { Eol::Lf }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_file_is_an_empty_file_document() {
        let dir = tempfile::tempdir().unwrap();
        let doc = Document::load(&dir.path().join("new.md"), None);
        assert_eq!(doc.origin, Origin::File);
        assert!(!doc.exists && !doc.read_only && doc.text.is_empty());
    }

    #[test]
    fn bom_and_crlf_detected() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.md");
        std::fs::write(&p, "\u{feff}# a\r\nb\r\n").unwrap();
        let doc = Document::load(&p, None);
        assert!(doc.bom && doc.exists);
        assert_eq!(doc.eol, Eol::Crlf);
        assert_eq!(doc.text, "# a\r\nb\r\n");
    }

    #[test]
    fn invalid_utf8_opens_read_only() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("latin1.md");
        std::fs::write(&p, b"caf\xe9\n").unwrap();
        let doc = Document::load(&p, None);
        assert!(doc.read_only && doc.malformed && doc.warning.is_some());
        let doc = Document::load(&p, encoding::lookup("windows-1252"));
        assert!(!doc.read_only && !doc.malformed);
        assert_eq!(
            (doc.text.as_str(), doc.encoding.as_str()),
            ("caf\u{e9}\n", "windows-1252")
        );
    }

    #[test]
    fn utf16_by_bom() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("w.md");
        std::fs::write(&p, [0xFF, 0xFE, b'a', 0, b'\r', 0, b'\n', 0]).unwrap();
        let doc = Document::load(&p, None);
        assert_eq!(
            (doc.encoding.as_str(), doc.bom, doc.eol),
            ("UTF-16LE", true, Eol::Crlf)
        );
        assert_eq!(doc.text, "a\r\n");
    }

    #[cfg(unix)]
    #[test]
    fn non_writable_file_is_read_only() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("ro.md");
        std::fs::write(&p, "x").unwrap();
        assert!(Document::load(&p, None).writable);
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o444)).unwrap();
        let doc = Document::load(&p, None);
        assert!(doc.read_only && !doc.writable && doc.warning.is_none());
    }

    #[test]
    fn eol_majority() {
        assert_eq!(detect_eol(""), Eol::Lf);
        assert_eq!(detect_eol("a\r\nb\nc\r\n"), Eol::Crlf);
        assert_eq!(detect_eol("a\r\nb\n"), Eol::Lf);
    }

    #[test]
    fn serializes_camel_case() {
        let json = serde_json::to_value(Document::untitled()).unwrap();
        assert_eq!(json["origin"], "untitled");
        assert_eq!(json["eol"], "\n");
        assert_eq!(json["readOnly"], false);
    }
}
