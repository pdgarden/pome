//! Finder paths (FINDER_SPEC §4.1, §12): relative to the root, `/`-separated
//! on every OS. The check here is **lexical** (no `..` above the root):
//! reading follows symlinks. Creating will need the
//! resolved check too (§6).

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

/// The absolute path of a normalized relative path.
pub fn to_abs(root: &Path, rel: &str) -> PathBuf {
    if rel.is_empty() {
        root.to_path_buf()
    } else {
        root.join(rel)
    }
}

/// A root-relative path made canonical: a leading `/` or `./` means the root,
/// `.` and empty segments are dropped, `..` removes the previous segment.
/// Going above the root is an error.
pub fn normalize(rel: &str) -> Result<String, String> {
    let mut out: Vec<&str> = Vec::new();
    for seg in rel.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                if out.pop().is_none() {
                    return Err(OUTSIDE.to_owned());
                }
            }
            // `C:` or `a\..\..` would leave the root once joined.
            s if cfg!(windows) && s.contains(['\\', ':']) => return Err(OUTSIDE.to_owned()),
            s => out.push(s),
        }
    }
    Ok(out.join("/"))
}

/// `rel` as its folders are spelled on disk: where case or the form of accents
/// doesn't count, `Notes/` opens `notes/`. Unchanged where it doesn't exist.
pub fn as_on_disk(root: &Path, rel: &str) -> String {
    let mut out = String::new();
    for seg in rel.split('/').filter(|s| !s.is_empty()) {
        let abs = to_abs(root, &join(&out, seg));
        // A link resolves to its target's name: it stays as typed.
        let real = if abs.is_symlink() {
            None
        } else {
            abs.canonicalize().ok()
        };
        let name = real
            .as_deref()
            .and_then(|p| p.file_name()?.to_str())
            .unwrap_or(seg);
        out = join(&out, name);
    }
    out
}

/// Splits a Path-mode query at its last `/` (§4.1): (folder, filter), the
/// folder as typed. A query that is, or ends with, `.` / `..` is all folder.
pub fn split_query(query: &str) -> (&str, &str) {
    let (dir, filter) = query.rsplit_once('/').unwrap_or(("", query));
    if filter == "." || filter == ".." {
        (query, "")
    } else {
        (dir, filter)
    }
}

/// The parent of a relative path (`""` for a top-level entry).
pub fn parent_of(rel: &str) -> &str {
    rel.rsplit_once('/').map_or("", |(dir, _)| dir)
}

/// The last segment of a relative path.
pub fn name_of(rel: &str) -> &str {
    rel.rsplit_once('/').map_or(rel, |(_, name)| name)
}

/// `name` inside `dir`.
pub fn join(dir: &str, name: &str) -> String {
    if dir.is_empty() {
        name.to_owned()
    } else {
        format!("{dir}/{name}")
    }
}

/// The folders above a relative path: `a/b/c.md` → `a`, `a/b`.
pub fn ancestors(path: &str) -> impl Iterator<Item = &str> {
    path.match_indices('/').map(move |(i, _)| &path[..i])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parsed(q: &str) -> Result<(String, String), String> {
        let (dir, filter) = split_query(q);
        Ok((normalize(dir)?, filter.to_owned()))
    }

    #[test]
    fn rel_paths_use_slashes() {
        let root = Path::new("/r");
        assert_eq!(
            to_rel(root, Path::new("/r/a/b.md")).as_deref(),
            Some("a/b.md")
        );
        assert_eq!(to_rel(root, Path::new("/r")).as_deref(), Some(""));
        assert_eq!(to_rel(root, Path::new("/other/a.md")), None);
        assert_eq!(ancestors("a/b/c.md").collect::<Vec<_>>(), ["a", "a/b"]);
        assert_eq!(ancestors("c.md").count(), 0);
    }

    #[test]
    fn split_queries() {
        let ok = |d: &str, f: &str| Ok((d.to_owned(), f.to_owned()));
        assert_eq!(parsed("/"), ok("", ""));
        assert_eq!(parsed("a/"), ok("a", ""));
        assert_eq!(parsed("notes/proj/ta"), ok("notes/proj", "ta"));
        assert_eq!(parsed("./a/b"), ok("a", "b"));
        assert_eq!(parsed("/a"), ok("", "a"));
        assert_eq!(parsed("."), ok("", ""));
        assert_eq!(parsed("a/../b"), ok("", "b"));
        assert_eq!(parsed("a/b/.."), ok("a", ""));
        assert_eq!(parsed(".."), Err(OUTSIDE.to_owned()));
        assert_eq!(parsed("../x"), Err(OUTSIDE.to_owned()));
        assert_eq!(parsed("a/../../x"), Err(OUTSIDE.to_owned()));
    }
}
