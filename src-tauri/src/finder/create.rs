//! Creating files and folders from the finder's query (FINDER_SPEC §6). The
//! query becomes a [`Plan`], which the popup shows as its last row; `create`
//! plans again before it touches the disk. Links are resolved in the plan, so
//! a path leaving the root is refused before any folder is created.

use super::filter::Rules;
use super::paths::{OUTSIDE, as_on_disk, join, name_of, normalize, parent_of, to_abs};
use serde::Serialize;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

/// What a query would create.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    /// Relative to the root, `/`-separated.
    pub path: String,
    pub is_dir: bool,
}

impl Plan {
    /// The path as shown: a folder ends with `/`.
    fn shown(&self) -> String {
        let slash = if self.is_dir { "/" } else { "" };
        format!("{}{slash}", self.path)
    }
}

fn rejected(c: char) -> bool {
    c == '\0'
        || (cfg!(windows)
            && (c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '\\' | '|' | '?' | '*')))
}

/// The path a query stands for, before the file type is added.
struct Typed {
    path: String,
    is_dir: bool,
}

fn typed(root: &Path, query: &str) -> Result<Typed, String> {
    let q = query.trim();
    let body = q
        .strip_prefix("./")
        .or_else(|| q.strip_prefix('/'))
        .unwrap_or(q);
    if body.is_empty() {
        return Err("Type a name to create".into());
    }
    let (body, slash) = match body.strip_suffix('/') {
        Some(b) => (b, true),
        None => (body, false),
    };
    if body.split('/').any(|s| s.trim().is_empty()) {
        return Err("A folder or file name is empty".into());
    }
    if let Some(c) = body.chars().find(|c| rejected(*c)) {
        return Err(format!("A name can’t contain {c:?}"));
    }
    let path = normalize(body)?;
    // The folders as the disk spells them, the name as typed.
    let folder = as_on_disk(root, parent_of(&path));
    Ok(Typed {
        path: join(&folder, name_of(&path)),
        is_dir: slash || matches!(name_of(body), "." | ".."),
    })
}

/// Something is there, a broken link included.
fn exists(abs: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(abs) {
        Ok(_) => Ok(true),
        // `a.md/x`: `check_folders` says it better.
        Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => Ok(false),
        Err(e) => Err(e.to_string()),
    }
}

/// `dir` (relative) is a folder inside the root once its links are followed,
/// as far as it exists. `root` is canonical.
fn check_folders(root: &Path, dir: &str) -> Result<(), String> {
    if !root.is_dir() {
        return Err("The root folder no longer exists".into());
    }
    let mut at = String::new();
    for name in dir.split('/').filter(|s| !s.is_empty()) {
        at = join(&at, name);
        let abs = to_abs(root, &at);
        if !exists(&abs)? {
            return Ok(());
        }
        let real = abs.canonicalize().map_err(|e| format!("{at}/: {e}"))?;
        if !real.starts_with(root) {
            return Err(OUTSIDE.into());
        }
        if !real.is_dir() {
            return Err(format!("{at} is a file, not a folder"));
        }
    }
    Ok(())
}

/// What creating `query` (without its line suffix) does, or why it can't.
fn plan(root: &Path, rules: &Rules, query: &str) -> Result<Plan, String> {
    let Typed { mut path, is_dir } = typed(root, query)?;
    check_folders(root, parent_of(&path))?;
    if !is_dir && !rules.is_text(name_of(&path)) {
        path.push_str(".md");
    }
    let plan = Plan { path, is_dir };
    if exists(&to_abs(root, &plan.path))? {
        return Err(format!("{} already exists", plan.shown()));
    }
    Ok(plan)
}

/// The create row: only for a query naming nothing that exists.
pub fn offer(root: &Path, rules: &Rules, query: &str) -> Option<Plan> {
    let plan = plan(root, rules, query).ok()?;
    // `notes` beside `notes/`, `logo.png`: the row would be in the way.
    let named = to_abs(root, &typed(root, query).ok()?.path);
    (!exists(&named).ok()?).then_some(plan)
}

/// The folders made so far, removed again if what follows fails.
#[derive(Default)]
struct Made(Vec<PathBuf>);

impl Made {
    fn folders(&mut self, root: &Path, dir: &str) -> std::io::Result<()> {
        let mut at = String::new();
        for name in dir.split('/').filter(|s| !s.is_empty()) {
            at = join(&at, name);
            let abs = to_abs(root, &at);
            match fs::create_dir(&abs) {
                Ok(()) => self.0.push(abs),
                Err(_) if abs.is_dir() => {}
                Err(e) => return Err(e),
            }
        }
        Ok(())
    }

    fn undo(self) {
        for dir in self.0.iter().rev() {
            let _ = fs::remove_dir(dir); // only an empty one goes
        }
    }
}

/// Creates what `query` names, with its missing folders. A file is empty, and
/// never replaces one, even one that appeared since the plan.
pub fn create(root: &Path, rules: &Rules, query: &str) -> Result<Plan, String> {
    let plan = plan(root, rules, query)?;
    let mut made = Made::default();
    let result = make(root, &plan, &mut made);
    if result.is_err() {
        made.undo();
    }
    result.map(|()| plan)
}

fn make(root: &Path, plan: &Plan, made: &mut Made) -> Result<(), String> {
    let failed = |e: std::io::Error| match e.kind() {
        ErrorKind::AlreadyExists => format!("{} already exists", plan.shown()),
        _ => format!("Couldn’t create {}: {e}", plan.shown()),
    };
    let parent = parent_of(&plan.path);
    made.folders(root, parent).map_err(failed)?;
    // A folder may have become a link since the plan.
    check_folders(root, parent)?;
    let abs = to_abs(root, &plan.path);
    if plan.is_dir {
        return fs::create_dir(&abs).map_err(failed);
    }
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&abs)
        .map(|_| ())
        .map_err(failed)
}

#[cfg(test)]
mod tests {
    use super::super::testutil::root;
    use super::*;

    fn at(root: &Path, q: &str) -> Result<String, String> {
        plan(root, &Rules::default(), q).map(|p| p.shown())
    }

    fn make(root: &Path, q: &str) -> Result<String, String> {
        create(root, &Rules::default(), q).map(|p| p.shown())
    }

    #[test]
    fn from_query_to_path() {
        let (_d, r) = root(&["notes/a.md"]);
        for (q, path) in [
            ("todo", "todo.md"),
            (" todo ", "todo.md"),
            ("todo.txt", "todo.txt"),
            ("todo.MD", "todo.MD"),
            ("page.mdx", "page.mdx"),
            ("img.png", "img.png.md"),
            ("v1.2", "v1.2.md"),
            ("tauri ed", "tauri ed.md"),
            ("/a/b", "a/b.md"),
            ("./a/b", "a/b.md"),
            ("a/../b", "b.md"),
            ("a/b/", "a/b/"),
            ("notes/new", "notes/new.md"),
            ("notes", "notes.md"),
            ("caf\u{e9}", "caf\u{e9}.md"),
        ] {
            assert_eq!(at(&r, q).as_deref(), Ok(path), "{q}");
        }
        let extra = Rules::new(false, false, &["rs".into(), "png".into()]);
        let path = |q: &str| plan(&r, &extra, q).unwrap().path;
        assert_eq!(
            (path("a.rs"), path("a.png")),
            ("a.rs".into(), "a.png.md".into())
        );
    }

    #[test]
    fn refusals() {
        let (_d, r) = root(&["notes/a.md", "top.md"]);
        for q in ["../x", "a/../../x", "../", ".."] {
            assert_eq!(at(&r, q), Err(OUTSIDE.into()), "{q}");
        }
        for q in ["a//b", "//a", "a//", "a/ /b"] {
            assert!(at(&r, q).unwrap_err().contains("empty"), "{q}");
        }
        for q in ["", "  ", "/", "./"] {
            assert!(at(&r, q).unwrap_err().contains("Type a name"), "{q}");
        }
        for (q, shown) in [
            ("notes/a", "notes/a.md"),
            ("notes/a.md", "notes/a.md"),
            ("notes/", "notes/"),
            ("top.md/", "top.md/"),
            ("notes/.", "notes/"),
        ] {
            assert_eq!(at(&r, q), Err(format!("{shown} already exists")), "{q}");
        }
        assert!(at(&r, "top.md/x").unwrap_err().contains("is a file"));
        assert!(at(&r, "a\0b").unwrap_err().contains("can’t contain"));
    }

    #[test]
    fn the_row_is_for_what_does_not_exist() {
        let (_d, r) = root(&["notes/a.md", "logo.png", "ideas.txt", "Makefile"]);
        let offered = |q: &str| offer(&r, &Rules::default(), q).map(|p| p.shown());
        for q in [
            "notes",
            "notes/",
            "notes/a",
            "logo.png",
            "ideas.txt",
            "Makefile",
            "/",
            "../x",
        ] {
            assert_eq!(offered(q), None, "{q}");
        }
        assert_eq!(offered("ideas").as_deref(), Some("ideas.md"));
        assert_eq!(offered("notes/b").as_deref(), Some("notes/b.md"));
        // Asked for explicitly, it is created all the same.
        assert_eq!(make(&r, "notes").as_deref(), Ok("notes.md"));
    }

    #[test]
    fn creates_files_and_folders() {
        let (_d, r) = root(&["notes/a.md"]);
        assert_eq!(
            make(&r, "notes/deep/er/new").as_deref(),
            Ok("notes/deep/er/new.md")
        );
        assert_eq!(fs::read(r.join("notes/deep/er/new.md")).unwrap(), b"");
        assert_eq!(make(&r, "drafts/2027/").as_deref(), Ok("drafts/2027/"));
        assert!(r.join("drafts/2027").is_dir());
        assert_eq!(make(&r, "../outside"), Err(OUTSIDE.into()));
        assert!(!r.parent().unwrap().join("outside.md").exists());
    }

    #[test]
    fn an_existing_file_is_never_touched() {
        let (_d, r) = root(&["notes/a.md"]);
        fs::write(r.join("notes/a.md"), "keep").unwrap();
        assert!(make(&r, "notes/a").is_err());
        // Where case doesn't count, and where it does.
        let other_case = r.join("NOTES/A.MD").exists();
        assert_eq!(make(&r, "Notes/A").is_err(), other_case);
        if other_case {
            assert_eq!(at(&r, "Notes/b").as_deref(), Ok("notes/b.md"));
        }
        // It appeared after the plan.
        let late = Plan {
            path: "notes/a.md".into(),
            is_dir: false,
        };
        let e = super::make(&r, &late, &mut Made::default());
        assert_eq!(e, Err("notes/a.md already exists".into()));
        assert_eq!(fs::read_to_string(r.join("notes/a.md")).unwrap(), "keep");
    }

    #[test]
    fn a_failure_leaves_no_folder() {
        let (_d, r) = root(&["a.md"]);
        let long = "x".repeat(300);
        assert!(make(&r, &format!("new/sub/{long}")).is_err());
        assert!(!r.join("new").exists());
    }

    #[cfg(unix)]
    #[test]
    fn links() {
        use std::os::unix::fs::symlink;
        let (_o, outside) = root(&["sub/ext.md"]);
        let (_d, r) = root(&["notes/a.md"]);
        symlink(&outside, r.join("out")).unwrap();
        symlink(r.join("notes"), r.join("in")).unwrap();
        symlink(outside.join("later.md"), r.join("broken.md")).unwrap();
        // Refused before any folder is created there.
        for q in ["out/x", "out/new/deep/x", "out/new/", "out/sub/x"] {
            assert_eq!(make(&r, q), Err(OUTSIDE.into()), "{q}");
            assert_eq!(offer(&r, &Rules::default(), q), None);
        }
        assert!(!outside.join("new").exists() && !outside.join("x.md").exists());
        assert_eq!(make(&r, "in/b").as_deref(), Ok("in/b.md"));
        assert!(r.join("notes/b.md").is_file());
        // A broken link isn't followed into creating its target.
        assert!(make(&r, "broken").unwrap_err().contains("already exists"));
        assert!(!outside.join("later.md").exists());
    }

    #[test]
    fn a_root_that_is_gone_is_not_made_again() {
        let (d, r) = root(&[]);
        drop(d);
        assert!(make(&r, "a/b").is_err());
        assert!(!r.exists());
    }
}
