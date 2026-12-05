//! Files around the document (EDITOR_SPEC §5.3): pasted images saved next to
//! it, dropped files copied / linked, folder listings and another file's
//! headings for completion. Plain functions on paths (tested on temp
//! folders) + thin commands.
//!
//! Writing rules: a new file is never written over an existing one (a
//! `-n` suffix instead), names are generated here (never taken from the
//! page), and the images folder must stay inside the document's folder tree
//! (symlinks resolved) unless the `editor.imagesFolder` setting itself is
//! absolute or leads out with `..`.

use crate::app_commands::SettingsService;
use crate::files::save;
use serde::Serialize;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

/// Image extensions saved / copied as images (pasted data types and dropped files).
const IMAGE_EXTS: [&str; 9] = [
    "png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp", "ico",
];

/// Folder names never listed for completion (besides hidden ones).
const SKIPPED: [&str; 2] = ["node_modules", "target"];

/// Entries listed per folder, at most.
pub const LIST_CAP: usize = 500;

/// A file the document now refers to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Inserted {
    /// Relative to the document's folder, `/` separators, not encoded.
    pub path: String,
    pub name: String,
    pub image: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Entry {
    pub name: String,
    pub dir: bool,
}

fn doc_dir(doc: &Path) -> Result<PathBuf, String> {
    if !doc.is_absolute() {
        return Err("the document has no folder (save it first)".into());
    }
    let dir = doc.parent().ok_or("the document has no folder")?;
    fs::canonicalize(dir).map_err(|e| format!("document folder: {e}"))
}

/// `a/./b/../c` → `a/c`; `None` if it climbs out (`..` past the start).
fn normalize(rel: &Path) -> Option<PathBuf> {
    let mut out = PathBuf::new();
    for c in rel.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    return None;
                }
            }
            Component::Normal(n) => out.push(n),
            Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    Some(out)
}

/// The images folder for a document (created if missing), checked.
pub fn images_dir(doc: &Path, setting: &str) -> Result<PathBuf, String> {
    let base = doc_dir(doc)?;
    let setting = setting.trim();
    let setting = if setting.is_empty() { "." } else { setting };
    let raw = Path::new(setting);
    // Explicitly elsewhere: used as written.
    let inside = !raw.is_absolute() && normalize(raw).is_some();
    let dir = if raw.is_absolute() {
        raw.to_path_buf()
    } else {
        base.join(raw)
    };
    fs::create_dir_all(&dir).map_err(|e| format!("images folder: {e}"))?;
    let real = fs::canonicalize(&dir).map_err(|e| format!("images folder: {e}"))?;
    if inside && !real.starts_with(&base) {
        return Err("the images folder leads out of the document's folder (a link?)".into());
    }
    Ok(real)
}

/// `to` relative to the folder `from` (both absolute and canonical), `/` separated.
pub fn relative(from: &Path, to: &Path) -> String {
    let a: Vec<_> = from.components().collect();
    let b: Vec<_> = to.components().collect();
    let common = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let mut parts: Vec<String> = vec!["..".into(); a.len() - common];
    parts.extend(
        b[common..]
            .iter()
            .map(|c| c.as_os_str().to_string_lossy().into_owned()),
    );
    parts.join("/")
}

fn ext_of(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
}

fn is_image(path: &Path) -> bool {
    ext_of(path).is_some_and(|e| IMAGE_EXTS.contains(&e.as_str()))
}

/// `YYYYMMDD-HHMMSS` (local time, from the page): digits and one dash only.
fn checked_stamp(stamp: &str) -> Result<&str, String> {
    let ok = stamp.len() == 15
        && stamp
            .char_indices()
            .all(|(i, c)| if i == 8 { c == '-' } else { c.is_ascii_digit() });
    ok.then_some(stamp).ok_or_else(|| "bad timestamp".into())
}

/// Writes `bytes` as `image-<stamp>[-n].<ext>` in `dir`, never over a file.
fn write_unique(dir: &Path, stamp: &str, ext: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    for n in 0..1000 {
        let name = if n == 0 {
            format!("image-{stamp}.{ext}")
        } else {
            format!("image-{stamp}-{n}.{ext}")
        };
        let path = dir.join(name);
        match save::write_new_file(&path, bytes) {
            Ok(()) => return Ok(path),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("too many images with this timestamp".into())
}

fn inserted(base: &Path, path: &Path, image: bool) -> Inserted {
    Inserted {
        path: relative(base, path),
        name: path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        image,
    }
}

/// Saves pasted image data (§5.3); `ext` from its type (`png` for raw data).
pub fn save_image(
    doc: &Path,
    setting: &str,
    stamp: &str,
    ext: &str,
    bytes: &[u8],
) -> Result<Inserted, String> {
    let ext = ext.to_ascii_lowercase();
    if !IMAGE_EXTS.contains(&ext.as_str()) {
        return Err(format!("not an image type: {ext}"));
    }
    let stamp = checked_stamp(stamp)?;
    let base = doc_dir(doc)?;
    let dir = images_dir(doc, setting)?;
    let path = write_unique(&dir, stamp, &ext, bytes)?;
    Ok(inserted(&base, &path, true))
}

/// Dropped files (§5.3): an image from outside the document's folder tree
/// is copied into the images folder; an image inside it, or any other file,
/// is linked where it is.
pub fn import_files(
    doc: &Path,
    setting: &str,
    stamp: &str,
    paths: &[PathBuf],
) -> Result<Vec<Inserted>, String> {
    let stamp = checked_stamp(stamp)?;
    let base = doc_dir(doc)?;
    let mut out = Vec::new();
    for p in paths {
        let real = fs::canonicalize(p).map_err(|e| format!("{}: {e}", p.display()))?;
        let image = real.is_file() && is_image(&real);
        if image && !real.starts_with(&base) {
            let dir = images_dir(doc, setting)?;
            let bytes = fs::read(&real).map_err(|e| e.to_string())?;
            let ext = ext_of(&real).unwrap_or_else(|| "png".into());
            let copy = write_unique(&dir, stamp, &ext, &bytes)?;
            out.push(inserted(&base, &copy, true));
        } else {
            out.push(inserted(&base, &real, image));
        }
    }
    Ok(out)
}

/// Entries of `rel` (relative to the document's folder) for path completion:
/// hidden entries, `node_modules` and `target` skipped, sorted by name
/// (case-insensitive), at most `LIST_CAP`.
pub fn list_dir(doc: &Path, rel: &str) -> Result<Vec<Entry>, String> {
    let dir = doc_dir(doc)?.join(rel);
    let mut out: Vec<Entry> = fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || SKIPPED.contains(&name.as_str()) {
                return None;
            }
            // Through symlinks: a linked folder is a folder.
            let dir = fs::metadata(e.path()).map(|m| m.is_dir()).unwrap_or(false);
            Some(Entry { name, dir })
        })
        .collect();
    out.sort_by_cached_key(|e| e.name.to_lowercase());
    out.truncate(LIST_CAP);
    Ok(out)
}

/// Largest file read for its headings.
const HEADINGS_MAX: u64 = 5 * 1024 * 1024;

/// Headings (the renderer's ids) of the markdown file `rel`, relative to the document.
pub fn file_headings(doc: &Path, rel: &str) -> Result<Vec<pome_render::Heading>, String> {
    let path = doc_dir(doc)?.join(rel);
    if crate::links::checked_markdown(&path.to_string_lossy()).is_err() {
        return Err("not a markdown file".into());
    }
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > HEADINGS_MAX {
        return Err("file too large".into());
    }
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&bytes);
    Ok(pome_render::render(&text, &pome_render::RenderOptions::default()).headings)
}

// --- Commands ------------------------------------------------------------------

fn images_setting(settings: &SettingsService) -> String {
    settings.current().text("editor.imagesFolder")
}

/// Pasted image data: raw body (the bytes), document path / type / time in headers.
#[tauri::command]
pub async fn save_pasted_image(
    settings: tauri::State<'_, SettingsService>,
    request: tauri::ipc::Request<'_>,
) -> Result<Inserted, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw image bytes".into());
    };
    let header = |name: &str| -> Result<String, String> {
        let v = request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .ok_or(format!("missing {name}"))?;
        percent_encoding::percent_decode_str(v)
            .decode_utf8()
            .map(|s| s.into_owned())
            .map_err(|e| e.to_string())
    };
    let doc = PathBuf::from(header("x-pome-doc")?);
    let r = save_image(
        &doc,
        &images_setting(&settings),
        &header("x-pome-stamp")?,
        &header("x-pome-ext")?,
        bytes,
    );
    // Kinds and sizes only (§13.6).
    let outcome = if r.is_ok() { "saved" } else { "failed" };
    crate::logs::perf(
        None,
        &format!("image paste · {} bytes · {outcome}", bytes.len()),
    );
    r
}

/// The clipboard's text for `Mod+K` / `Mod+Shift+V` (§5.3): the webview's
/// own clipboard API asks the user for permission on macOS. `None` when it
/// holds no text.
#[tauri::command]
pub async fn clipboard_text() -> Option<String> {
    arboard::Clipboard::new().ok()?.get_text().ok()
}

/// "Copy path" (§4.2): `text` on the clipboard.
#[tauri::command]
pub fn copy_text(text: String) -> Result<(), String> {
    arboard::Clipboard::new()
        .and_then(|mut c| c.set_text(text))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn import_dropped_files(
    settings: tauri::State<'_, SettingsService>,
    doc: String,
    stamp: String,
    paths: Vec<String>,
) -> Result<Vec<Inserted>, String> {
    let paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    import_files(Path::new(&doc), &images_setting(&settings), &stamp, &paths)
}

#[tauri::command]
pub async fn list_folder(doc: String, rel: String) -> Result<Vec<Entry>, String> {
    list_dir(Path::new(&doc), &rel)
}

#[tauri::command]
pub async fn markdown_file_headings(
    doc: String,
    rel: String,
) -> Result<Vec<pome_render::Heading>, String> {
    file_headings(Path::new(&doc), &rel)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, PathBuf) {
        let t = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(t.path()).unwrap();
        let doc = root.join("notes").join("doc.md");
        fs::create_dir_all(doc.parent().unwrap()).unwrap();
        fs::write(&doc, "# x\n").unwrap();
        (t, doc)
    }

    const STAMP: &str = "20261130-153012";

    #[test]
    fn saves_an_image_in_a_created_folder_never_overwriting() {
        let (_t, doc) = setup();
        let a = save_image(&doc, "images", STAMP, "PNG", b"1").unwrap();
        assert_eq!(a.path, "images/image-20261130-153012.png");
        assert!(a.image);
        let b = save_image(&doc, "./images/", STAMP, "png", b"2").unwrap();
        assert_eq!(b.path, "images/image-20261130-153012-1.png");
        let dir = doc.parent().unwrap().join("images");
        assert_eq!(
            fs::read(dir.join("image-20261130-153012.png")).unwrap(),
            b"1"
        );
        assert_eq!(
            fs::read(dir.join("image-20261130-153012-1.png")).unwrap(),
            b"2"
        );
    }

    #[test]
    fn refuses_bad_types_stamps_and_untitled_documents() {
        let (_t, doc) = setup();
        assert!(save_image(&doc, "images", STAMP, "exe", b"1").is_err());
        assert!(save_image(&doc, "images", "../../x", "png", b"1").is_err());
        assert!(save_image(Path::new("doc.md"), "images", STAMP, "png", b"1").is_err());
    }

    #[test]
    fn explicit_folders_outside_are_honored() {
        let (t, doc) = setup();
        let up = save_image(&doc, "../assets", STAMP, "png", b"1").unwrap();
        assert_eq!(up.path, "../assets/image-20261130-153012.png");
        let abs = fs::canonicalize(t.path()).unwrap().join("abs");
        let r = save_image(&doc, abs.to_str().unwrap(), STAMP, "png", b"1").unwrap();
        assert_eq!(r.path, "../abs/image-20261130-153012.png");
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_linking_out_of_the_tree_is_refused() {
        let (t, doc) = setup();
        let outside = fs::canonicalize(t.path()).unwrap().join("outside");
        fs::create_dir(&outside).unwrap();
        std::os::unix::fs::symlink(&outside, doc.parent().unwrap().join("images")).unwrap();
        let e = save_image(&doc, "images", STAMP, "png", b"1").unwrap_err();
        assert!(e.contains("leads out"), "{e}");
        assert_eq!(fs::read_dir(&outside).unwrap().count(), 0);
    }

    #[test]
    fn dropped_files_copy_outside_images_and_link_the_rest() {
        let (t, doc) = setup();
        let root = fs::canonicalize(t.path()).unwrap();
        let outside_img = root.join("shot.PNG");
        fs::write(&outside_img, b"img").unwrap();
        let inside_img = doc.parent().unwrap().join("pic one.png");
        fs::write(&inside_img, b"img").unwrap();
        let pdf = root.join("spec v2.pdf");
        fs::write(&pdf, b"pdf").unwrap();
        let r = import_files(&doc, "images", STAMP, &[outside_img, inside_img, pdf]).unwrap();
        assert_eq!(r[0].path, "images/image-20261130-153012.png");
        assert!(r[0].image);
        assert_eq!(r[1].path, "pic one.png");
        assert!(r[1].image);
        assert_eq!(r[2].path, "../spec v2.pdf");
        assert_eq!(r[2].name, "spec v2.pdf");
        assert!(!r[2].image);
        // The outside image was copied, not moved.
        assert!(root.join("shot.PNG").exists());
    }

    #[test]
    fn lists_folders_skipping_hidden_and_heavy_ones() {
        let (_t, doc) = setup();
        let dir = doc.parent().unwrap();
        for d in ["b", ".git", "node_modules"] {
            fs::create_dir(dir.join(d)).unwrap();
        }
        for f in ["A.md", ".hidden", "c.png"] {
            fs::write(dir.join(f), b"").unwrap();
        }
        let names: Vec<_> = list_dir(&doc, "")
            .unwrap()
            .into_iter()
            .map(|e| (e.name, e.dir))
            .collect();
        assert_eq!(
            names,
            vec![
                ("A.md".into(), false),
                ("b".into(), true),
                ("c.png".into(), false),
                ("doc.md".into(), false),
            ]
        );
        assert_eq!(list_dir(&doc, "b/").unwrap(), vec![]);
        assert!(list_dir(&doc, "missing/").is_err());
    }

    #[test]
    fn listing_is_capped() {
        let (_t, doc) = setup();
        let dir = doc.parent().unwrap().join("many");
        fs::create_dir(&dir).unwrap();
        for i in 0..(LIST_CAP + 20) {
            fs::write(dir.join(format!("f{i:04}")), b"").unwrap();
        }
        assert_eq!(list_dir(&doc, "many").unwrap().len(), LIST_CAP);
    }

    #[test]
    fn headings_of_another_file() {
        let (_t, doc) = setup();
        let other = doc.parent().unwrap().join("other.md");
        fs::write(&other, "# Hello World\n\n## Second\n").unwrap();
        let h = file_headings(&doc, "other.md").unwrap();
        let ids: Vec<_> = h.iter().map(|h| h.id.as_str()).collect();
        assert_eq!(ids, ["hello-world", "second"]);
        assert!(file_headings(&doc, "x.txt").is_err());
    }

    #[test]
    fn relative_paths() {
        assert_eq!(
            relative(Path::new("/a/b"), Path::new("/a/b/c/d.png")),
            "c/d.png"
        );
        assert_eq!(
            relative(Path::new("/a/b"), Path::new("/a/x.pdf")),
            "../x.pdf"
        );
        assert_eq!(relative(Path::new("/a/b"), Path::new("/c/y")), "../../c/y");
    }
}
