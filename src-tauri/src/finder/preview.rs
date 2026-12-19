//! The preview column (FINDER_SPEC §8): the start of a text file's source, a
//! few facts about another file, or what a folder holds.

use super::Entry;
use serde::Serialize;
use std::fs::{self, File};
use std::io::{ErrorKind, Read};
use std::path::Path;
use std::time::UNIX_EPOCH;

const MAX_BYTES: usize = 64 * 1024;
const MAX_LINES: usize = 80;
/// Entries of a folder at most.
pub const MAX_ENTRIES: usize = 200;

#[derive(Debug, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Preview {
    Text {
        text: String,
        /// There is more in the file.
        truncated: bool,
    },
    /// Size in bytes, modification time in epoch milliseconds.
    File { size: u64, modified: Option<u64> },
    Folder {
        entries: Vec<Entry>,
        /// Entries in all, those cut included.
        total: usize,
        /// Listed files below it, when known.
        count: Option<u32>,
    },
}

/// The error text shows as is in the column.
pub fn file(abs: &Path, is_text: bool) -> Result<Preview, String> {
    let meta = fs::metadata(abs).map_err(message)?;
    // A pipe would block the read for ever.
    if !meta.is_file() {
        return Err("Not a regular file".to_owned());
    }
    if is_text {
        return head(abs);
    }
    let modified = meta.modified().ok();
    Ok(Preview::File {
        size: meta.len(),
        modified: modified
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64),
    })
}

fn message(e: std::io::Error) -> String {
    match e.kind() {
        ErrorKind::PermissionDenied => "Permission denied".to_owned(),
        ErrorKind::NotFound => "This file no longer exists".to_owned(),
        _ => e.to_string(),
    }
}

/// The start of a text file, at most [`MAX_BYTES`] and [`MAX_LINES`].
fn head(abs: &Path) -> Result<Preview, String> {
    let mut buf = Vec::new();
    File::open(abs)
        .and_then(|f| f.take(MAX_BYTES as u64 + 1).read_to_end(&mut buf))
        .map_err(message)?;
    let mut truncated = buf.len() > MAX_BYTES;
    buf.truncate(MAX_BYTES);
    if buf.contains(&0) {
        return Err("Binary content: no preview".to_owned());
    }
    let valid = match std::str::from_utf8(&buf) {
        Ok(s) => s,
        // A character cut by the byte limit is fine.
        Err(e) if truncated && e.error_len().is_none() => {
            std::str::from_utf8(&buf[..e.valid_up_to()]).unwrap_or_default()
        }
        Err(_) => return Err("Not UTF-8 text: no preview".to_owned()),
    };
    let mut text = valid.strip_prefix('\u{feff}').unwrap_or(valid);
    if let Some((i, _)) = text.match_indices('\n').nth(MAX_LINES - 1) {
        truncated |= i + 1 < text.len();
        text = &text[..i];
    }
    Ok(Preview::Text {
        text: text.to_owned(),
        truncated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(bytes: &[u8]) -> Result<(String, bool), String> {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.md");
        fs::write(&p, bytes).unwrap();
        match file(&p, true)? {
            Preview::Text { text, truncated } => Ok((text, truncated)),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn limits() {
        assert_eq!(text(b"# t\nbody\n"), Ok(("# t\nbody\n".to_owned(), false)));
        assert_eq!(text(b"\xef\xbb\xbf# t"), Ok(("# t".to_owned(), false)));
        let lines = |n: usize| "line\n".repeat(n).into_bytes();
        let (t, cut) = text(&lines(80)).unwrap();
        assert_eq!((t.lines().count(), cut), (80, false));
        let (t, cut) = text(&lines(81)).unwrap();
        assert_eq!((t.lines().count(), cut), (80, true));
        // Cut in the middle of a character.
        let (t, cut) = text(format!("a{}", "é".repeat(MAX_BYTES)).as_bytes()).unwrap();
        assert_eq!((t.len(), cut), (MAX_BYTES - 1, true));
    }

    #[test]
    fn messages() {
        assert!(text(b"a\0b").unwrap_err().starts_with("Binary"));
        assert!(text(b"\xff\xfe junk").unwrap_err().starts_with("Not UTF-8"));
        assert!(text(b"cut \xc3").is_err(), "not cut by the limit");
        let d = tempfile::tempdir().unwrap();
        let gone = file(&d.path().join("x.md"), true).unwrap_err();
        assert_eq!(gone, "This file no longer exists");
        assert!(file(d.path(), true).is_err());
        let p = d.path().join("a.png");
        fs::write(&p, b"12345").unwrap();
        match file(&p, false) {
            Ok(Preview::File { size, modified }) => {
                assert_eq!(size, 5);
                assert!(modified.is_some_and(|m| m > 1_600_000_000_000));
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn wire_format() {
        let v = serde_json::to_value(Preview::File {
            size: 1,
            modified: None,
        });
        assert_eq!(
            v.unwrap(),
            serde_json::json!({ "kind": "file", "size": 1, "modified": null })
        );
    }
}
