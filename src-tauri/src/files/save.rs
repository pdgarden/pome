//! Safe save (EDITOR_SPEC §4.2): temp file in the same folder → fsync →
//! rename, through symlinks, keeping permissions, owner (best effort) and
//! extended attributes. Hard-linked files and files in a read-only folder
//! are written in place instead.
//!
//! TODO(step 26, Windows): `ReplaceFileW` (keeps ACLs) instead of a rename,
//! and a ≈ 1 s retry when the target is locked by another process.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

/// How the bytes reached the disk (for tests and the log).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Method {
    /// Temp file renamed over the target.
    Atomic,
    /// Target overwritten (hard links, folder not writable).
    InPlace,
}

/// Writes `bytes` to `path` (§4.2). On failure the target is untouched
/// (atomic) or the error is reported (in place); no temp file is left.
pub fn write_file(path: &Path, bytes: &[u8]) -> io::Result<Method> {
    let target = resolve_target(path)?;
    let existing = fs::metadata(&target).ok().filter(fs::Metadata::is_file);
    if existing.as_ref().is_some_and(has_other_links) {
        // A rename would detach this path from the other links.
        write_in_place(&target, bytes)?;
        return Ok(Method::InPlace);
    }
    match atomic_write(&target, existing.as_ref(), bytes) {
        Err(Step::Create(e))
            if existing.is_some() && e.kind() == io::ErrorKind::PermissionDenied =>
        {
            // Folder not writable but the file may be.
            write_in_place(&target, bytes)?;
            Ok(Method::InPlace)
        }
        Err(Step::Create(e) | Step::Write(e)) => Err(e),
        Ok(()) => Ok(Method::Atomic),
    }
}

/// Writes a new file at `path` (temp file in the same folder → fsync →
/// link into place): fails with `AlreadyExists`, leaving it untouched, if
/// something is there already.
pub fn write_new_file(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let dir = path
        .parent()
        .filter(|d| !d.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let mut builder = tempfile::Builder::new();
    builder.prefix(".pome-new.").suffix(".pome-tmp");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(fs::Permissions::from_mode(0o666));
    }
    let mut tmp = builder.tempfile_in(dir)?;
    tmp.as_file_mut().write_all(bytes)?;
    tmp.as_file_mut().flush()?;
    tmp.as_file().sync_all()?;
    tmp.persist_noclobber(path).map_err(|e| e.error)?;
    sync_dir(dir);
    Ok(())
}

enum Step {
    /// The temp file couldn't be created.
    Create(io::Error),
    Write(io::Error),
}

fn atomic_write(target: &Path, existing: Option<&fs::Metadata>, bytes: &[u8]) -> Result<(), Step> {
    let dir = target
        .parent()
        .filter(|d| !d.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let name = target.file_name().unwrap_or_default().to_string_lossy();
    let prefix = format!(".{name}.");
    let mut builder = tempfile::Builder::new();
    builder.prefix(&prefix).suffix(".pome-tmp");
    #[cfg(unix)]
    {
        // New files get the usual 0666 & ~umask, not tempfile's 0600.
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(fs::Permissions::from_mode(0o666));
    }
    let mut tmp = builder.tempfile_in(dir).map_err(Step::Create)?;
    let mut write = || -> io::Result<()> {
        if let Some(meta) = existing {
            copy_metadata(target, tmp.as_file(), meta)?;
        }
        tmp.as_file_mut().write_all(bytes)?;
        tmp.as_file_mut().flush()?;
        tmp.as_file().sync_all()
    };
    write().map_err(Step::Write)?;
    tmp.persist(target).map_err(|e| Step::Write(e.error))?;
    sync_dir(dir);
    Ok(())
}

/// Overwrites the file's content without replacing the file: links,
/// permissions, owner and attributes stay as they are. Not atomic: written
/// over the old bytes, then truncated, then synced.
fn write_in_place(target: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut f = OpenOptions::new().write(true).open(target)?;
    f.write_all(bytes)?;
    f.set_len(bytes.len() as u64)?;
    f.sync_all()
}

#[cfg(unix)]
fn has_other_links(meta: &fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    meta.nlink() > 1
}

#[cfg(not(unix))]
fn has_other_links(_meta: &fs::Metadata) -> bool {
    false // TODO(step 26): GetFileInformationByHandle nNumberOfLinks
}

/// Permissions (required), owner and extended attributes (best effort: a
/// user can't always give a file away, some attributes are system-owned).
fn copy_metadata(target: &Path, tmp: &File, meta: &fs::Metadata) -> io::Result<()> {
    tmp.set_permissions(meta.permissions())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let _ = std::os::unix::fs::fchown(tmp, Some(meta.uid()), Some(meta.gid()));
        copy_xattrs(target, tmp);
    }
    #[cfg(not(unix))]
    let _ = target;
    Ok(())
}

/// Finder tags, quarantine, `com.apple.*`… (§4.2); also user xattrs on Linux.
#[cfg(unix)]
fn copy_xattrs(from: &Path, to: &File) {
    use xattr::FileExt;
    let Ok(names) = xattr::list(from) else { return };
    for name in names {
        if let Ok(Some(value)) = xattr::get(from, &name) {
            let _ = to.set_xattr(&name, &value);
        }
    }
}

/// Writes through symlinks to their target (§4.2).
pub fn resolve_target(path: &Path) -> io::Result<PathBuf> {
    match fs::canonicalize(path) {
        Ok(p) => Ok(p),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            // A dangling symlink: its target is created, at the end of the
            // chain (a link to a link keeps both). No loop here: that is
            // another error of `canonicalize`.
            let mut target = path.to_path_buf();
            while let Ok(dest) = fs::read_link(&target) {
                target = target.parent().unwrap_or(Path::new("")).join(dest);
            }
            Ok(target)
        }
        Err(e) => Err(e),
    }
}

/// `path` is a symlink whose target doesn't exist: that target.
pub fn dangling_link(path: &Path) -> Option<PathBuf> {
    let link = fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink());
    let missing = fs::metadata(path).is_err_and(|e| e.kind() == io::ErrorKind::NotFound);
    (link && missing).then(|| resolve_target(path).unwrap_or_else(|_| path.to_path_buf()))
}

/// Makes the rename durable. Best effort: the data is already in place.
fn sync_dir(_dir: &Path) {
    #[cfg(unix)]
    if let Ok(d) = File::open(_dir) {
        let _ = d.sync_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entries(dir: &Path) -> Vec<String> {
        let mut v: Vec<_> = fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        v.sort();
        v
    }

    #[test]
    fn replaces_content_atomically_without_leftovers() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.md");
        fs::write(&p, "old").unwrap();
        assert_eq!(write_file(&p, b"new\r\n").unwrap(), Method::Atomic);
        assert_eq!(fs::read(&p).unwrap(), b"new\r\n");
        assert_eq!(entries(dir.path()), ["a.md"]);
    }

    #[test]
    fn creates_missing_file() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("new.md");
        write_file(&p, b"x").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"x");
    }

    #[test]
    fn missing_folder_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        assert!(write_file(&dir.path().join("nope/a.md"), b"x").is_err());
        assert!(entries(dir.path()).is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn symlink_target_updated_and_link_kept() {
        use std::os::unix::fs::symlink;
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().join("real.md");
        fs::write(&real, "old").unwrap();
        let link = dir.path().join("link.md");
        symlink("real.md", &link).unwrap();
        write_file(&link, b"new").unwrap();
        assert!(
            fs::symlink_metadata(&link)
                .unwrap()
                .file_type()
                .is_symlink()
        );
        assert_eq!(fs::read_to_string(&real).unwrap(), "new");
        assert_eq!(entries(dir.path()), ["link.md", "real.md"]);
    }

    #[cfg(unix)]
    #[test]
    fn dangling_symlink_creates_its_target() {
        use std::os::unix::fs::symlink;
        let dir = tempfile::tempdir().unwrap();
        let link = dir.path().join("link.md");
        symlink("real.md", &link).unwrap();
        write_file(&link, b"new").unwrap();
        assert!(
            fs::symlink_metadata(&link)
                .unwrap()
                .file_type()
                .is_symlink()
        );
        assert_eq!(
            fs::read_to_string(dir.path().join("real.md")).unwrap(),
            "new"
        );
    }

    #[cfg(unix)]
    #[test]
    fn dangling_chain_keeps_every_link() {
        use std::os::unix::fs::symlink;
        let dir = tempfile::tempdir().unwrap();
        let (a, b) = (dir.path().join("a.md"), dir.path().join("b.md"));
        symlink("b.md", &a).unwrap();
        symlink("real.md", &b).unwrap();
        let real = dir.path().join("real.md");
        assert_eq!(dangling_link(&a), Some(real.clone()));
        write_file(&a, b"new").unwrap();
        for link in [&a, &b] {
            assert!(fs::symlink_metadata(link).unwrap().is_symlink());
        }
        assert_eq!(fs::read_to_string(&real).unwrap(), "new");
        assert_eq!(dangling_link(&a), None);
        assert_eq!(dangling_link(&dir.path().join("none.md")), None);
    }

    #[cfg(unix)]
    #[test]
    fn permissions_kept() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.md");
        fs::write(&p, "old").unwrap();
        fs::set_permissions(&p, fs::Permissions::from_mode(0o640)).unwrap();
        assert_eq!(write_file(&p, b"new").unwrap(), Method::Atomic);
        assert_eq!(
            fs::metadata(&p).unwrap().permissions().mode() & 0o777,
            0o640
        );
    }

    #[cfg(unix)]
    #[test]
    fn hard_link_kept_shared() {
        use std::os::unix::fs::MetadataExt;
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.md");
        let b = dir.path().join("b.md");
        fs::write(&a, "a long old content").unwrap();
        fs::hard_link(&a, &b).unwrap();
        assert_eq!(write_file(&a, b"new").unwrap(), Method::InPlace);
        assert_eq!(fs::read_to_string(&b).unwrap(), "new");
        assert_eq!(fs::metadata(&a).unwrap().nlink(), 2);
    }

    #[cfg(unix)]
    #[test]
    fn xattrs_kept() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.md");
        fs::write(&p, "old").unwrap();
        // `user.` prefix: required on Linux, any name works on macOS.
        if xattr::set(&p, "user.pome-test", b"tag").is_err() {
            eprintln!("xattrs not supported here, skipped");
            return;
        }
        assert_eq!(write_file(&p, b"new").unwrap(), Method::Atomic);
        assert_eq!(
            xattr::get(&p, "user.pome-test").unwrap().as_deref(),
            Some(&b"tag"[..])
        );
    }

    #[cfg(unix)]
    #[test]
    fn read_only_folder_falls_back_to_in_place() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("ro");
        fs::create_dir(&sub).unwrap();
        let p = sub.join("a.md");
        fs::write(&p, "old content").unwrap();
        fs::set_permissions(&sub, fs::Permissions::from_mode(0o555)).unwrap();
        let result = write_file(&p, b"new");
        // A new file can't be created there at all.
        let created = write_file(&sub.join("b.md"), b"x");
        fs::set_permissions(&sub, fs::Permissions::from_mode(0o755)).unwrap();
        if fs::metadata(&sub).is_ok() && is_root() {
            return; // root ignores permissions
        }
        assert_eq!(result.unwrap(), Method::InPlace);
        assert_eq!(fs::read_to_string(&p).unwrap(), "new");
        assert!(created.is_err());
        assert_eq!(entries(&sub), ["a.md"]);
    }

    #[cfg(unix)]
    fn is_root() -> bool {
        std::env::var("USER").is_ok_and(|u| u == "root")
    }
}
