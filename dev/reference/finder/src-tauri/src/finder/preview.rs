//! The preview column (spec §8).

use super::Entry;
use super::filter::is_markdown;
use std::fs::{self, File};
use std::io::{ErrorKind, Read};
use std::path::Path;
use std::time::UNIX_EPOCH;

/// Bytes read at most.
pub const MAX_BYTES: usize = 64 * 1024;
/// Lines shown at most.
pub const MAX_LINES: usize = 80;

#[derive(Debug, serde::Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Preview {
    #[serde(rename_all = "camelCase")]
    Markdown {
        text: String,
        truncated: bool,
        modified: i64,
    },
    #[serde(rename_all = "camelCase")]
    File { size: u64, modified: i64 },
    #[serde(rename_all = "camelCase")]
    Dir {
        entries: Vec<Entry>,
        md_count: Option<u32>,
    },
}

/// Seconds since the epoch (0 when unknown).
pub fn modified_secs(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs() as i64)
}

/// The start of a text file: ≤ [`MAX_BYTES`], ≤ [`MAX_LINES`] lines.
/// Binary or non-UTF-8 content is an error (shown as a short message).
pub fn read_head(abs: &Path) -> Result<(String, bool), String> {
    let file = File::open(abs).map_err(|e| match e.kind() {
        ErrorKind::PermissionDenied => "Permission denied".to_owned(),
        ErrorKind::NotFound => "This file no longer exists".to_owned(),
        _ => e.to_string(),
    })?;
    let mut buf = Vec::with_capacity(8 * 1024);
    file.take(MAX_BYTES as u64 + 1)
        .read_to_end(&mut buf)
        .map_err(|e| e.to_string())?;
    let mut truncated = buf.len() > MAX_BYTES;
    buf.truncate(MAX_BYTES);
    if buf.contains(&0) {
        return Err("Binary content: no preview".to_owned());
    }
    let mut text = match String::from_utf8(buf) {
        Ok(s) => s,
        Err(e) => {
            let err = e.utf8_error();
            // A character cut by the byte limit is fine; anything else isn't UTF-8.
            if truncated && err.error_len().is_none() {
                let mut b = e.into_bytes();
                b.truncate(err.valid_up_to());
                String::from_utf8(b).map_err(|e| e.to_string())?
            } else {
                return Err("Not UTF-8 text: no preview".to_owned());
            }
        }
    };
    if let Some((i, _)) = text.match_indices('\n').nth(MAX_LINES - 1) {
        if i + 1 < text.len() {
            truncated = true;
        }
        text.truncate(i);
    }
    Ok((text, truncated))
}

/// A file's preview (folders are listed by the caller).
pub fn file_preview(abs: &Path, rel: &str) -> Result<Preview, String> {
    let meta = fs::metadata(abs).map_err(|e| match e.kind() {
        ErrorKind::NotFound => "This file no longer exists".to_owned(),
        _ => e.to_string(),
    })?;
    if is_markdown(rel) {
        let (text, truncated) = read_head(abs)?;
        Ok(Preview::Markdown {
            text,
            truncated,
            modified: modified_secs(&meta),
        })
    } else {
        Ok(Preview::File {
            size: meta.len(),
            modified: modified_secs(&meta),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn heads_and_errors() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.md");
        std::fs::write(&p, "# t\nbody\n").unwrap();
        assert_eq!(read_head(&p).unwrap(), ("# t\nbody\n".to_owned(), false));
        let many: String = (0..200).map(|i| format!("line {i}\n")).collect();
        std::fs::write(&p, &many).unwrap();
        let (text, truncated) = read_head(&p).unwrap();
        assert!(truncated);
        assert_eq!(text.lines().count(), MAX_LINES);
        std::fs::write(&p, "é".repeat(MAX_BYTES)).unwrap();
        let (text, truncated) = read_head(&p).unwrap();
        assert!(truncated && text.len() <= MAX_BYTES);
        std::fs::write(&p, b"a\0b").unwrap();
        assert!(read_head(&p).is_err());
        std::fs::write(&p, b"\xff\xfe junk").unwrap();
        assert!(read_head(&p).is_err());
    }
}
