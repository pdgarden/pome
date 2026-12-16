//! Paths (spec §5.3, §6.3, §13): every path the frontend sends is relative to
//! the root, `/`-separated; Rust normalizes it and checks it stays inside the
//! root, symlinks included.

use std::path::{Component, Path, PathBuf};

pub const OUTSIDE: &str = "That path is outside the workspace";

/// `abs` relative to `root`, `/`-separated (`""` for the root itself), or
/// `None` outside it or for a non-UTF-8 name.
pub fn to_rel(root: &Path, abs: &Path) -> Option<String> {
    let rel = abs.strip_prefix(root).ok()?;
    let parts: Option<Vec<&str>> = rel
        .components()
        .map(|c| match c {
            Component::Normal(s) => s.to_str(),
            _ => None,
        })
        .collect();
    Some(parts?.join("/"))
}

/// Lexical normalization of a root-relative path: a leading `/` or `./` means
/// the root, `.` and empty segments are dropped, `..` removes the previous
/// segment. Going above the root is an error.
pub fn normalize_rel(rel: &str) -> Result<String, String> {
    let mut out: Vec<&str> = Vec::new();
    for seg in rel.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                if out.pop().is_none() {
                    return Err(OUTSIDE.to_owned());
                }
            }
            s => out.push(s),
        }
    }
    Ok(out.join("/"))
}

/// The absolute path of `rel` under the canonical `root`: normalized
/// lexically, then the longest existing prefix is canonicalized (resolving
/// symlinks) and must still be inside the root. The missing tail is appended.
pub fn resolve_inside(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let norm = normalize_rel(rel)?;
    let joined = if norm.is_empty() {
        root.to_path_buf()
    } else {
        root.join(&norm)
    };
    let mut existing = joined.as_path();
    let mut missing = Vec::new();
    loop {
        if let Ok(canonical) = existing.canonicalize() {
            if !canonical.starts_with(root) {
                return Err(OUTSIDE.to_owned());
            }
            let mut out = canonical;
            for seg in missing.iter().rev() {
                out.push(seg);
            }
            return Ok(out);
        }
        let (Some(name), Some(parent)) = (existing.file_name(), existing.parent()) else {
            return Err(OUTSIDE.to_owned());
        };
        missing.push(name.to_owned());
        existing = parent;
    }
}

/// Splits a Path-mode query (§5.3) at its last `/`: (directory, filter), the
/// directory as typed (normalize it with [`normalize_rel`]). A query that is
/// `.` / `..`, or ends with one of them, is all directory.
pub fn split_path_query(query: &str) -> (String, String) {
    if query == "." || query == ".." {
        return (query.to_owned(), String::new());
    }
    match query.rfind('/') {
        Some(i) => {
            let (dir, filter) = (&query[..i], &query[i + 1..]);
            if filter == "." || filter == ".." {
                (query.to_owned(), String::new())
            } else {
                (dir.to_owned(), filter.to_owned())
            }
        }
        None => (String::new(), query.to_owned()),
    }
}

/// The parent of a relative path (`""` for a top-level entry).
pub fn parent_of(rel: &str) -> &str {
    rel.rfind('/').map_or("", |i| &rel[..i])
}

/// The last segment of a relative path.
pub fn name_of(rel: &str) -> &str {
    rel.rsplit('/').next().unwrap_or(rel)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn parsed(q: &str) -> Result<(String, String), String> {
        let (dir, filter) = split_path_query(q);
        Ok((normalize_rel(&dir)?, filter))
    }

    #[test]
    fn rel_paths_use_slashes() {
        let root = Path::new("/r");
        assert_eq!(to_rel(root, Path::new("/r/a/b.md")).as_deref(), Some("a/b.md"));
        assert_eq!(to_rel(root, Path::new("/r")).as_deref(), Some(""));
        assert_eq!(to_rel(root, Path::new("/other/a.md")), None);
    }

    #[test]
    fn split_queries() {
        let ok = |d: &str, f: &str| Ok((d.to_owned(), f.to_owned()));
        assert_eq!(parsed(""), ok("", ""));
        assert_eq!(parsed("a"), ok("", "a"));
        assert_eq!(parsed("a/"), ok("a", ""));
        assert_eq!(parsed("a/b"), ok("a", "b"));
        assert_eq!(parsed("./a/b"), ok("a", "b"));
        assert_eq!(parsed("/a"), ok("", "a"));
        assert_eq!(parsed("."), ok("", ""));
        assert_eq!(parsed("a/../b"), ok("", "b"));
        assert_eq!(parsed("a/b/.."), ok("a", ""));
        assert_eq!(parsed(".."), Err(OUTSIDE.to_owned()));
        assert_eq!(parsed("../x"), Err(OUTSIDE.to_owned()));
    }

    #[test]
    fn resolve_rejects_escapes() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        fs::create_dir(root.join("a")).unwrap();
        assert_eq!(resolve_inside(&root, "a/new/x.md").unwrap(), root.join("a/new/x.md"));
        assert_eq!(resolve_inside(&root, "").unwrap(), root);
        assert!(resolve_inside(&root, "../x").is_err());
        assert!(resolve_inside(&root, "a/../../x").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn resolve_rejects_symlinks_outside() {
        let outside = tempfile::tempdir().unwrap();
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        std::os::unix::fs::symlink(outside.path(), root.join("link")).unwrap();
        assert_eq!(resolve_inside(&root, "link/x.md"), Err(OUTSIDE.to_owned()));
        fs::create_dir(root.join("in")).unwrap();
        std::os::unix::fs::symlink(root.join("in"), root.join("inlink")).unwrap();
        assert_eq!(resolve_inside(&root, "inlink/x.md").unwrap(), root.join("in/x.md"));
    }
}
