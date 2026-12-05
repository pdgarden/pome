//! `pome-file://` (EDITOR_SPEC §7 "Relative resources"): serves the images and
//! media a document embeds with a relative path.
//!
//! The preview rewrites a relative `src` to the absolute path in this scheme
//! (built with Tauri's `convertFileSrc`, which differs per platform). A file
//! is served only if, **after canonicalizing** (`..`, symlinks), it is under
//! one of the roots of the requesting document (its folder; the
//! window root later) and has an image / media type. Everything else is 403.
//! SVG is served as an image, used through `<img>` only, so its scripts never
//! run.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::http::{Request, Response, StatusCode, header};

pub const SCHEME: &str = "pome-file";

/// Allowed folders per (webview label, document id), canonicalized: a tab's
/// preview can only load files of its own document's folder (step 22).
#[derive(Default)]
pub struct ResourceRoots(Mutex<HashMap<(String, String), Vec<PathBuf>>>);

impl ResourceRoots {
    /// Replaces the roots of document `doc` of `label`. Folders that don't
    /// exist are dropped.
    pub fn set(&self, label: &str, doc: &str, roots: impl IntoIterator<Item = PathBuf>) {
        let roots = roots
            .into_iter()
            .filter_map(|r| r.canonicalize().ok())
            .collect();
        self.lock()
            .insert((label.to_owned(), doc.to_owned()), roots);
    }

    pub fn get(&self, label: &str, doc: &str) -> Vec<PathBuf> {
        self.lock()
            .get(&(label.to_owned(), doc.to_owned()))
            .cloned()
            .unwrap_or_default()
    }

    /// The document was closed.
    pub fn remove(&self, label: &str, doc: &str) {
        self.lock().remove(&(label.to_owned(), doc.to_owned()));
    }

    /// The window is gone.
    pub fn remove_window(&self, label: &str) {
        self.lock().retain(|(l, _), _| l != label);
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<(String, String), Vec<PathBuf>>> {
        self.0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

/// MIME type of the image / media files that may be embedded.
pub fn media_type(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "png" | "apng" => "image/png",
        "jpg" | "jpeg" | "jfif" | "pjpeg" | "pjp" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" | "cur" => "image/x-icon",
        "tif" | "tiff" => "image/tiff",
        "heic" => "image/heic",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "ogv" => "video/ogg",
        "mov" => "video/quicktime",
        "mp3" => "audio/mpeg",
        "m4a" | "aac" => "audio/mp4",
        "wav" => "audio/wav",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "flac" => "audio/flac",
        "vtt" => "text/vtt", // <track> subtitles
        _ => return None,
    })
}

#[derive(Debug, PartialEq, Eq)]
pub enum Refusal {
    /// Outside every root, not a media file, not a regular file, or not an
    /// absolute path.
    Forbidden,
    NotFound,
}

/// The file to serve for `requested`, or why not.
pub fn resolve(roots: &[PathBuf], requested: &Path) -> Result<(PathBuf, &'static str), Refusal> {
    if !requested.is_absolute() {
        return Err(Refusal::Forbidden);
    }
    let under_a_root = |p: &Path| roots.iter().any(|root| p.starts_with(root));
    let real = requested.canonicalize().map_err(|e| {
        // "Not found" only inside a root: never tell whether a file exists elsewhere.
        if e.kind() == std::io::ErrorKind::NotFound && under_a_root(&lexical(requested)) {
            Refusal::NotFound
        } else {
            Refusal::Forbidden
        }
    })?;
    if !under_a_root(&real) {
        return Err(Refusal::Forbidden);
    }
    let mime = media_type(&real).ok_or(Refusal::Forbidden)?;
    if !real.is_file() {
        return Err(Refusal::Forbidden);
    }
    Ok((real, mime))
}

/// `path` with `.` and `..` removed textually (no file system access).
fn lexical(path: &Path) -> PathBuf {
    use std::path::Component;
    let mut out = PathBuf::new();
    for c in path.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            c => out.push(c),
        }
    }
    out
}

/// The document id and absolute file path carried by a request URI path:
/// the preview asks for `convertFileSrc("<doc>/<path>")`, which encodes the
/// whole string (`/d3%2F%2FUsers%2Fme%2Fimg.png`). No `/` → no document.
pub fn request_target(uri_path: &str) -> (String, PathBuf) {
    let encoded = uri_path.strip_prefix('/').unwrap_or(uri_path);
    let decoded = percent_encoding::percent_decode_str(encoded).decode_utf8_lossy();
    match decoded.split_once('/') {
        Some((doc, path)) => (doc.to_owned(), PathBuf::from(path)),
        None => (String::new(), PathBuf::from(decoded.into_owned())),
    }
}

/// Inclusive byte range of a `Range: bytes=…` header for a file of `len`
/// bytes. `None` = unsatisfiable or unsupported (multi-range).
pub fn parse_range(value: &str, len: u64) -> Option<(u64, u64)> {
    let spec = value.trim().strip_prefix("bytes=")?;
    if spec.contains(',') || len == 0 {
        return None;
    }
    let (start, end) = spec.split_once('-')?;
    let (start, end) = match (start.trim(), end.trim()) {
        ("", suffix) => {
            let n: u64 = suffix.parse().ok()?;
            if n == 0 {
                return None;
            }
            (len.saturating_sub(n), len - 1)
        }
        (s, "") => (s.parse().ok()?, len - 1),
        (s, e) => (s.parse().ok()?, e.parse::<u64>().ok()?.min(len - 1)),
    };
    (start <= end && start < len).then_some((start, end))
}

fn status(code: StatusCode) -> Response<Vec<u8>> {
    let mut r = Response::new(Vec::new());
    *r.status_mut() = code;
    r
}

/// Answers one `pome-file://` request; `roots_of` gives the roots of the
/// document named in the request.
pub fn respond(
    roots_of: impl FnOnce(&str) -> Vec<PathBuf>,
    request: &Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let (doc, requested) = request_target(request.uri().path());
    let roots = roots_of(&doc);
    let (path, mime) = match resolve(&roots, &requested) {
        Ok(found) => found,
        Err(Refusal::NotFound) => return status(StatusCode::NOT_FOUND),
        Err(Refusal::Forbidden) => return status(StatusCode::FORBIDDEN),
    };
    match read(&path, request.headers().get(header::RANGE)) {
        Ok((code, body, range)) => {
            let mut b = Response::builder()
                .status(code)
                .header(header::CONTENT_TYPE, mime)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CACHE_CONTROL, "no-cache")
                .header("X-Content-Type-Options", "nosniff")
                // If the file is ever opened as a page (it shouldn't), nothing runs.
                .header(
                    header::CONTENT_SECURITY_POLICY,
                    "default-src 'none'; style-src 'unsafe-inline'",
                );
            if let Some(range) = range {
                b = b.header(header::CONTENT_RANGE, range);
            }
            b.body(body)
                .unwrap_or_else(|_| status(StatusCode::INTERNAL_SERVER_ERROR))
        }
        Err(code) => status(code),
    }
}

type Read3 = (StatusCode, Vec<u8>, Option<String>);

/// Whole file, or the requested range (video / audio seeking needs it).
fn read(path: &Path, range: Option<&header::HeaderValue>) -> Result<Read3, StatusCode> {
    let mut file = File::open(path).map_err(|_| StatusCode::NOT_FOUND)?;
    let len = file.metadata().map_err(|_| StatusCode::NOT_FOUND)?.len();
    let Some(range) = range.and_then(|r| r.to_str().ok()) else {
        let mut body = Vec::with_capacity(usize::try_from(len).unwrap_or(0));
        file.read_to_end(&mut body)
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        return Ok((StatusCode::OK, body, None));
    };
    let (start, end) = parse_range(range, len).ok_or(StatusCode::RANGE_NOT_SATISFIABLE)?;
    let size = usize::try_from(end - start + 1).map_err(|_| StatusCode::RANGE_NOT_SATISFIABLE)?;
    let mut body = vec![0; size];
    file.seek(SeekFrom::Start(start))
        .and_then(|_| file.read_exact(&mut body))
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok((
        StatusCode::PARTIAL_CONTENT,
        body,
        Some(format!("bytes {start}-{end}/{len}")),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// `<tmp>/docs/{a.png, notes.txt, sub/b.svg}` and `<tmp>/secret.png`.
    fn tree() -> (tempfile::TempDir, PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let docs = tmp.path().join("docs");
        fs::create_dir_all(docs.join("sub")).unwrap();
        fs::write(docs.join("a.png"), b"0123456789").unwrap();
        fs::write(docs.join("notes.txt"), b"text").unwrap();
        fs::write(docs.join("sub/b.svg"), b"<svg/>").unwrap();
        fs::write(tmp.path().join("secret.png"), b"no").unwrap();
        let root = docs.canonicalize().unwrap();
        (tmp, root)
    }

    #[test]
    fn serves_media_under_the_root() {
        let (_tmp, root) = tree();
        let roots = [root.clone()];
        assert_eq!(resolve(&roots, &root.join("a.png")).unwrap().1, "image/png");
        assert_eq!(
            resolve(&roots, &root.join("sub/b.svg")).unwrap().1,
            "image/svg+xml"
        );
        assert_eq!(
            resolve(&roots, &root.join("sub/../a.png")).unwrap().0,
            root.join("a.png")
        );
    }

    #[test]
    fn refuses_paths_escaping_the_root() {
        let (_tmp, root) = tree();
        let roots = [root.clone()];
        assert_eq!(
            resolve(&roots, &root.join("../secret.png")),
            Err(Refusal::Forbidden)
        );
        assert_eq!(
            resolve(&roots, &root.join("sub/../../secret.png")),
            Err(Refusal::Forbidden)
        );
        assert_eq!(
            resolve(&roots, &root.join("../../../../../../etc/passwd")),
            Err(Refusal::Forbidden)
        );
        assert_eq!(
            resolve(&roots, Path::new("/etc/passwd")),
            Err(Refusal::Forbidden)
        );
        assert_eq!(resolve(&roots, Path::new("a.png")), Err(Refusal::Forbidden));
    }

    #[test]
    fn refuses_non_media_and_folders() {
        let (_tmp, root) = tree();
        let roots = [root.clone()];
        assert_eq!(
            resolve(&roots, &root.join("notes.txt")),
            Err(Refusal::Forbidden)
        );
        assert_eq!(resolve(&roots, &root), Err(Refusal::Forbidden));
        fs::create_dir(root.join("dir.png")).unwrap();
        assert_eq!(
            resolve(&roots, &root.join("dir.png")),
            Err(Refusal::Forbidden)
        );
        assert_eq!(
            resolve(&roots, &root.join("missing.png")),
            Err(Refusal::NotFound)
        );
    }

    #[test]
    fn no_roots_serves_nothing() {
        let (_tmp, root) = tree();
        assert_eq!(resolve(&[], &root.join("a.png")), Err(Refusal::Forbidden));
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_are_checked_on_their_target() {
        let (tmp, root) = tree();
        let roots = [root.clone()];
        std::os::unix::fs::symlink(tmp.path().join("secret.png"), root.join("out.png")).unwrap();
        std::os::unix::fs::symlink(root.join("notes.txt"), root.join("in.png")).unwrap();
        std::os::unix::fs::symlink(root.join("a.png"), root.join("ok.png")).unwrap();
        assert_eq!(
            resolve(&roots, &root.join("out.png")),
            Err(Refusal::Forbidden)
        );
        assert_eq!(
            resolve(&roots, &root.join("in.png")),
            Err(Refusal::Forbidden)
        );
        assert!(resolve(&roots, &root.join("ok.png")).is_ok());
    }

    #[test]
    fn decodes_convert_file_src_paths() {
        assert_eq!(
            request_target("/d3%2F%2FUsers%2Fme%2Fmy%20img.png"),
            ("d3".to_owned(), PathBuf::from("/Users/me/my img.png"))
        );
        assert_eq!(
            request_target("/d1%2FC%3A%5Cdocs%5Ca.png"),
            ("d1".to_owned(), PathBuf::from("C:\\docs\\a.png"))
        );
        assert_eq!(request_target("/%2Fa.png").0, "");
    }

    #[test]
    fn ranges() {
        assert_eq!(parse_range("bytes=0-3", 10), Some((0, 3)));
        assert_eq!(parse_range("bytes=4-", 10), Some((4, 9)));
        assert_eq!(parse_range("bytes=-3", 10), Some((7, 9)));
        assert_eq!(parse_range("bytes=5-100", 10), Some((5, 9)));
        assert_eq!(parse_range("bytes=10-", 10), None);
        assert_eq!(parse_range("bytes=3-1", 10), None);
        assert_eq!(parse_range("bytes=0-1,4-5", 10), None);
        assert_eq!(parse_range("items=0-1", 10), None);
    }

    fn get_as(doc: &str, roots: &ResourceRoots, path: &Path) -> Response<Vec<u8>> {
        let enc = percent_encoding::utf8_percent_encode(
            &format!("{doc}/{}", path.to_str().unwrap()),
            percent_encoding::NON_ALPHANUMERIC,
        )
        .to_string();
        let b = Request::builder().uri(format!("pome-file://localhost/{enc}"));
        respond(|d| roots.get("main", d), &b.body(Vec::new()).unwrap())
    }

    fn get(roots: &[PathBuf], path: &Path, range: Option<&str>) -> Response<Vec<u8>> {
        let enc = percent_encoding::utf8_percent_encode(
            &format!("d1/{}", path.to_str().unwrap()),
            percent_encoding::NON_ALPHANUMERIC,
        )
        .to_string();
        let mut b = Request::builder().uri(format!("pome-file://localhost/{enc}"));
        if let Some(r) = range {
            b = b.header(header::RANGE, r);
        }
        respond(|_| roots.to_vec(), &b.body(Vec::new()).unwrap())
    }

    #[test]
    fn roots_per_document() {
        let (tmp, root) = tree();
        let other = tmp.path().join("other");
        fs::create_dir_all(&other).unwrap();
        fs::write(other.join("c.png"), b"c").unwrap();
        let roots = ResourceRoots::default();
        roots.set("main", "d1", [root.clone()]);
        roots.set("main", "d2", [other.clone()]);
        assert_eq!(
            get_as("d1", &roots, &root.join("a.png")).status(),
            StatusCode::OK
        );
        // Another tab's folder: refused, whichever document asks.
        let c = other.canonicalize().unwrap().join("c.png");
        assert_eq!(get_as("d1", &roots, &c).status(), StatusCode::FORBIDDEN);
        assert_eq!(get_as("d2", &roots, &c).status(), StatusCode::OK);
        assert_eq!(get_as("", &roots, &c).status(), StatusCode::FORBIDDEN);
        roots.remove("main", "d2");
        assert_eq!(get_as("d2", &roots, &c).status(), StatusCode::FORBIDDEN);
        roots.remove_window("main");
        assert_eq!(
            get_as("d1", &roots, &root.join("a.png")).status(),
            StatusCode::FORBIDDEN
        );
    }

    #[test]
    fn responses() {
        let (_tmp, root) = tree();
        let roots = [root.clone()];
        let ok = get(&roots, &root.join("a.png"), None);
        assert_eq!(ok.status(), StatusCode::OK);
        assert_eq!(ok.headers()[header::CONTENT_TYPE], "image/png");
        assert_eq!(ok.body(), b"0123456789");

        let part = get(&roots, &root.join("a.png"), Some("bytes=2-4"));
        assert_eq!(part.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(part.headers()[header::CONTENT_RANGE], "bytes 2-4/10");
        assert_eq!(part.body(), b"234");

        assert_eq!(
            get(&roots, &root.join("../secret.png"), None).status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            get(&roots, &root.join("notes.txt"), None).status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            get(&roots, &root.join("x.png"), None).status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            get(&roots, &root.join("a.png"), Some("bytes=50-")).status(),
            StatusCode::RANGE_NOT_SATISFIABLE
        );
    }
}
