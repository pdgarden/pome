//! Creating files and folders (spec §6): the query is normalized (§6.2) into
//! a plan the frontend shows as the create row, then validated again here
//! before anything touches the disk (§6.3).

use super::filter::is_markdown;
use super::paths::{normalize_rel, resolve_inside};
use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::ErrorKind;
use std::path::Path;

/// What `Cmd+Enter` would create for a query.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CreatePlan {
    /// Normalized relative path (as typed when `error` is set).
    pub path: String,
    pub is_dir: bool,
    /// Already there: no create row; `Enter` opens it instead.
    pub exists: bool,
    /// Why it can't be created.
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Created {
    File { path: String },
    Dir { path: String },
}

fn invalid_char(c: char) -> bool {
    c == '\0' || (cfg!(windows) && matches!(c, '<' | '>' | ':' | '"' | '\\' | '|' | '?' | '*'))
}

/// §6.2: trim; `./` or `/` → the root; a trailing `/` → a folder; otherwise
/// `.md` appended unless the name has a markdown extension. `None` for a
/// blank query.
pub fn plan_create(root: &Path, query: &str) -> Option<CreatePlan> {
    let q = query.trim();
    if q.is_empty() {
        return None;
    }
    let s = q
        .strip_prefix("./")
        .or_else(|| q.strip_prefix('/'))
        .unwrap_or(q);
    let is_dir = s.ends_with('/');
    let body = s.trim_end_matches('/');
    let fail = |msg: String| {
        Some(CreatePlan {
            path: body.to_owned(),
            is_dir,
            exists: false,
            error: Some(msg),
        })
    };
    if body.is_empty() {
        // The root itself.
        return Some(CreatePlan {
            path: String::new(),
            is_dir: true,
            exists: true,
            error: None,
        });
    }
    if body.split('/').any(str::is_empty) {
        return fail("A path segment is empty".into());
    }
    if let Some(c) = body.chars().find(|c| invalid_char(*c)) {
        return fail(format!("{c:?} isn't allowed in a file name"));
    }
    let norm = match normalize_rel(body) {
        Ok(n) if n.is_empty() => return fail("That isn't a file name".into()),
        Ok(n) => n,
        Err(e) => return fail(e),
    };
    let path = if is_dir || is_markdown(&norm) {
        norm
    } else {
        format!("{norm}.md")
    };
    match resolve_inside(root, &path) {
        Ok(abs) => {
            // The file system decides "exact match": case-insensitive on
            // macOS / Windows (§15).
            let exists = if is_dir {
                abs.is_dir()
            } else {
                fs::symlink_metadata(&abs).is_ok()
            };
            Some(CreatePlan {
                path,
                is_dir,
                exists,
                error: None,
            })
        }
        Err(e) => Some(CreatePlan {
            path,
            is_dir,
            exists: false,
            error: Some(e),
        }),
    }
}

fn check_inside(root: &Path, p: &Path) -> Result<(), String> {
    let c = p.canonicalize().map_err(|e| e.to_string())?;
    if c.starts_with(root) {
        Ok(())
    } else {
        Err(super::paths::OUTSIDE.to_owned())
    }
}

/// Creates what the query names (§6.2–6.3): missing parents too; a file is
/// created empty and never overwrites anything (`create_new`).
pub fn create(root: &Path, query: &str) -> Result<Created, String> {
    let plan = plan_create(root, query).ok_or("Type a path to create")?;
    if let Some(e) = plan.error {
        return Err(e);
    }
    let shown = if plan.is_dir {
        format!("{}/", plan.path)
    } else {
        plan.path.clone()
    };
    if plan.exists {
        return Err(format!("{shown} already exists"));
    }
    let abs = resolve_inside(root, &plan.path)?;
    if plan.is_dir {
        fs::create_dir_all(&abs).map_err(|e| format!("Couldn't create {shown}: {e}"))?;
        check_inside(root, &abs)?;
        return Ok(Created::Dir { path: plan.path });
    }
    let parent = abs.parent().ok_or("No parent folder")?;
    fs::create_dir_all(parent).map_err(|e| format!("Couldn't create the folders of {shown}: {e}"))?;
    check_inside(root, parent)?;
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&abs)
        .map_err(|e| match e.kind() {
            ErrorKind::AlreadyExists => format!("{shown} already exists"),
            _ => format!("Couldn't create {shown}: {e}"),
        })?;
    Ok(Created::File { path: plan.path })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::finder::testutil::touch;

    fn root() -> (tempfile::TempDir, std::path::PathBuf) {
        let d = tempfile::tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        (d, r)
    }

    fn plan(root: &Path, q: &str) -> (String, bool, bool, bool) {
        let p = plan_create(root, q).unwrap();
        (p.path, p.is_dir, p.exists, p.error.is_some())
    }

    #[test]
    fn normalization() {
        let (_d, r) = root();
        touch(&r, "notes/existing.md");
        let s = |x: &str| x.to_owned();
        assert_eq!(plan_create(&r, "   "), None);
        assert_eq!(plan(&r, " todo "), (s("todo.md"), false, false, false));
        assert_eq!(plan(&r, "todo.txt"), (s("todo.txt"), false, false, false));
        assert_eq!(plan(&r, "img.png"), (s("img.png.md"), false, false, false));
        assert_eq!(plan(&r, "./a/b"), (s("a/b.md"), false, false, false));
        assert_eq!(plan(&r, "/a/b"), (s("a/b.md"), false, false, false));
        assert_eq!(plan(&r, "tauri ed"), (s("tauri ed.md"), false, false, false));
        assert_eq!(plan(&r, "drafts/2027/"), (s("drafts/2027"), true, false, false));
        assert_eq!(plan(&r, "notes/existing"), (s("notes/existing.md"), false, true, false));
        assert_eq!(plan(&r, "notes/"), (s("notes"), true, true, false));
        assert_eq!(plan(&r, "/"), (s(""), true, true, false));
        assert!(plan(&r, "../outside").3);
        assert!(plan(&r, "a//b").3);
        assert!(plan(&r, "a/..").3);
    }

    #[test]
    fn creates_files_and_folders() {
        let (_d, r) = root();
        assert_eq!(
            create(&r, "notes/new-idea"),
            Ok(Created::File { path: "notes/new-idea.md".into() })
        );
        assert_eq!(std::fs::read(r.join("notes/new-idea.md")).unwrap(), b"");
        assert_eq!(create(&r, "todo.txt"), Ok(Created::File { path: "todo.txt".into() }));
        assert_eq!(
            create(&r, "drafts/2027/"),
            Ok(Created::Dir { path: "drafts/2027".into() })
        );
        assert!(r.join("drafts/2027").is_dir());
        // Existing file refused, nothing overwritten.
        std::fs::write(r.join("notes/new-idea.md"), "keep").unwrap();
        assert!(create(&r, "notes/new-idea").unwrap_err().contains("already exists"));
        assert_eq!(std::fs::read_to_string(r.join("notes/new-idea.md")).unwrap(), "keep");
        // Escapes refused, nothing created.
        assert!(create(&r, "../outside").is_err());
        assert!(!r.parent().unwrap().join("outside.md").exists());
    }

    #[cfg(unix)]
    #[test]
    fn refuses_through_a_symlink_outside() {
        let outside = tempfile::tempdir().unwrap();
        let (_d, r) = root();
        std::os::unix::fs::symlink(outside.path(), r.join("link")).unwrap();
        assert!(create(&r, "link/x").is_err());
        assert!(!outside.path().join("x.md").exists());
    }
}
