//! Folder listings (FINDER_SPEC §4.1), read from the disk so they are always
//! current. A folder the rules hide can still be read when its path is typed:
//! everything in it is then shown, marked hidden.

use super::Entry;
use super::filter::{Filter, Rules, below, is_dir};
use super::index::Index;
use super::paths::{join, to_abs};
use super::search::{Query, Scratch};
use std::cmp::Ordering;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;

/// What a folder holds, before the types and counts are looked at.
#[derive(Debug)]
pub struct Folder {
    /// (name, is a folder).
    items: Vec<(String, bool)>,
    /// The rules of §5 hide this folder.
    pub hidden: bool,
}

impl Folder {
    /// Reads `dir` (normalized). Never call it with the index locked: a slow
    /// disk would hold up everyone else.
    pub fn read(filter: &Filter, root: &Path, dir: &str) -> Result<Self, String> {
        let abs = to_abs(root, dir);
        let error = |e: std::io::Error| match e.kind() {
            ErrorKind::NotFound if dir.is_empty() => "The root folder no longer exists".to_owned(),
            ErrorKind::NotFound => format!("No folder {dir}/"),
            ErrorKind::PermissionDenied => format!("Permission denied: {dir}/"),
            // `a.md/`, or a file on the way.
            ErrorKind::NotADirectory => format!("No folder {dir}/"),
            _ => format!("{dir}/: {e}"),
        };
        // The walker hides errors: the folder is opened here first.
        let direct = fs::read_dir(&abs).map_err(error)?;
        let mut items = Vec::new();
        let mut visible = dir.is_empty();
        for entry in filter.walk(root, dir, Some(1)).flatten() {
            if !below(&entry, dir) {
                visible |= entry.path() == abs;
            } else if let Some(name) = entry.file_name().to_str() {
                let file = entry.file_type().is_some_and(|t| t.is_file());
                if file || is_dir(&entry) {
                    items.push((name.to_owned(), !file));
                }
            }
        }
        if !visible {
            items = direct
                .flatten()
                .filter_map(|e| {
                    let meta = fs::metadata(e.path()).ok()?;
                    let name = e.file_name().into_string().ok()?;
                    (meta.is_dir() || meta.is_file()).then(|| (name, meta.is_dir()))
                })
                .collect();
        }
        Ok(Folder {
            items,
            hidden: !visible,
        })
    }

    fn has(&self, name: &str) -> bool {
        self.items.iter().any(|(n, _)| n == name)
    }

    /// The rows for `dir`, unsorted: listed files, and folders with one
    /// somewhere below; everything with `all`. While that isn't known, or in a
    /// hidden folder, every folder is shown, without a count.
    pub fn rows(&self, rules: &Rules, index: &Index, dir: &str, all: bool) -> Vec<Entry> {
        let mut out = Vec::new();
        for (name, is_dir) in &self.items {
            let path = join(dir, name);
            let count = if *is_dir && !self.hidden {
                index.listed_below(&path)
            } else {
                None
            };
            let shown = all
                || if *is_dir {
                    count != Some(0)
                } else {
                    rules.is_listed(name)
                };
            if shown {
                out.push(Entry {
                    text: !is_dir && rules.is_text(name),
                    name: name.clone(),
                    path,
                    is_dir: *is_dir,
                    count,
                    hidden: self.hidden,
                    open: false,
                    spans: Vec::new(),
                });
            }
        }
        out
    }

    /// The file of `dir` named exactly `name` when [`Folder::rows`] doesn't
    /// show it: hidden by the rules, or of a type that isn't listed.
    pub fn exact(&self, rules: &Rules, root: &Path, dir: &str, name: &str) -> Option<Entry> {
        let abs = to_abs(root, dir);
        if name.is_empty() || !abs.join(name).is_file() {
            return None;
        }
        // On a case-insensitive disk `NOTES.md` names `notes.md`.
        let real = if self.has(name) {
            name.to_owned()
        } else {
            let names: Vec<String> = fs::read_dir(&abs)
                .ok()?
                .flatten()
                .filter_map(|e| e.file_name().into_string().ok())
                .collect();
            let lower = name.to_lowercase();
            names
                .iter()
                .find(|n| *n == name)
                .or_else(|| names.iter().find(|n| n.to_lowercase() == lower))
                .cloned()?
        };
        let listed = !self.hidden && self.has(&real) && rules.is_listed(&real);
        Some(Entry {
            hidden: !listed,
            ..Entry::file(join(dir, &real), rules)
        })
    }
}

/// Folders first, then the alphabet without case.
fn by_kind_then_name(a: &Entry, b: &Entry) -> Ordering {
    b.is_dir
        .cmp(&a.is_dir)
        .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        .then_with(|| a.name.cmp(&b.name))
}

/// The entries whose name matches `filter`, the best first; all of them, in
/// order, when it is empty.
pub fn sort_and_filter(entries: Vec<Entry>, filter: &str, m: &mut Scratch) -> Vec<Entry> {
    let query = Query::new(filter);
    let mut scored: Vec<(u32, Entry)> = entries
        .into_iter()
        .filter_map(|e| Some((query.score_name(&e.name, m)?, e)))
        .collect();
    scored.sort_by(|(sa, a), (sb, b)| sb.cmp(sa).then_with(|| by_kind_then_name(a, b)));
    scored
        .into_iter()
        .map(|(_, mut e)| {
            e.spans = query.spans(&e.name, m);
            e
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::super::index::testutil::indexed;
    use super::super::testutil::root;
    use super::*;

    fn names(v: &[Entry]) -> Vec<String> {
        v.iter()
            .map(|e| format!("{}{}", e.name, if e.is_dir { "/" } else { "" }))
            .collect()
    }

    fn list(r: &Path, i: &Index, dir: &str, filter: &str, all: bool) -> Vec<Entry> {
        let f = Filter::default();
        let folder = Folder::read(&f, r, dir).unwrap();
        sort_and_filter(
            folder.rows(&f.rules, i, dir, all),
            filter,
            &mut Scratch::default(),
        )
    }

    #[test]
    fn folders_first_counts_and_types() {
        let (_d, r) = root(&[
            "b.md",
            "A.md",
            "zeta/x.md",
            "Alpha/deep/y.md",
            "images/a.png",
            "photo.png",
            "ignored/z.md",
            "node_modules/p/README.md",
        ]);
        fs::write(r.join(".ignore"), "ignored/\n").unwrap();
        let mut i = indexed(&r, &Filter::default());
        let got = list(&r, &i, "", "", false);
        assert_eq!(names(&got), ["Alpha/", "zeta/", "A.md", "b.md"]);
        assert_eq!((got[0].count, got[2].count), (Some(1), None));
        let got = list(&r, &i, "", "", true);
        assert_eq!(
            names(&got),
            ["Alpha/", "images/", "zeta/", "A.md", "b.md", "photo.png"]
        );
        assert_eq!(got[1].count, Some(0));
        assert!(got[3].text && !got[5].text);
        let got = list(&r, &i, "Alpha", "", false);
        assert_eq!(got[0].path, "Alpha/deep");
        // The filter matches names, with positions in the name.
        let got = list(&r, &i, "", "et", false);
        assert_eq!(names(&got), ["zeta/"]);
        assert_eq!(got[0].spans, [[1, 3]]);
        // Still indexing: every folder, no counts.
        i.indexing = true;
        let got = list(&r, &i, "", "", false);
        assert_eq!(names(&got), ["Alpha/", "images/", "zeta/", "A.md", "b.md"]);
        assert!(got.iter().all(|e| e.count.is_none()));
    }

    #[test]
    fn a_hidden_folder_shows_everything_below() {
        let (_d, r) = root(&[
            "a.md",
            "tmp/plan.md",
            "tmp/.cache/x.md",
            "tmp/empty/x.png",
            "tmp/pic.png",
        ]);
        fs::write(r.join(".gitignore"), "tmp/\n").unwrap();
        let i = indexed(&r, &Filter::default());
        assert_eq!(names(&list(&r, &i, "", "", true)), ["a.md"]);
        let got = list(&r, &i, "tmp", "", false);
        assert_eq!(names(&got), [".cache/", "empty/", "plan.md"]);
        assert!(got.iter().all(|e| e.hidden && e.count.is_none()));
        assert_eq!(names(&list(&r, &i, "tmp/.cache", "", false)), ["x.md"]);
    }

    #[test]
    fn exact_names() {
        let (_d, r) = root(&[
            "notes/a.md",
            "notes/ideas.txt",
            "notes/gen.md",
            "notes/.x.md",
        ]);
        fs::write(r.join(".gitignore"), "gen.md\n").unwrap();
        let f = Filter::default();
        let folder = Folder::read(&f, &r, "notes").unwrap();
        let exact = |n: &str| folder.exact(&f.rules, &r, "notes", n);
        for n in ["ideas.txt", "gen.md", ".x.md"] {
            let e = exact(n).unwrap();
            assert_eq!((e.path, e.hidden), (format!("notes/{n}"), true));
        }
        assert!(!exact("a.md").unwrap().hidden);
        assert!(exact("none.md").is_none() && exact("").is_none());
        // Only on a case-insensitive disk (macOS): the real name, not hidden.
        if let Some(e) = exact("A.md") {
            assert_eq!((e.name.as_str(), e.hidden), ("a.md", false));
        }
    }

    #[test]
    fn errors_say_why() {
        let (_d, r) = root(&["a.md", "locked/x.md"]);
        let read = |d: &str| Folder::read(&Filter::default(), &r, d).map(|_| ());
        assert_eq!(read("x"), Err("No folder x/".to_owned()));
        assert_eq!(read("a.md"), Err("No folder a.md/".to_owned()));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let locked = r.join("locked");
            fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).unwrap();
            // Root (some CI containers) reads it anyway.
            if fs::read_dir(&locked).is_err() {
                assert_eq!(read("locked"), Err("Permission denied: locked/".to_owned()));
            }
            fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();
        }
        let gone = r.join("gone");
        assert_eq!(
            Folder::read(&Filter::default(), &gone, "").map(|_| ()),
            Err("The root folder no longer exists".to_owned())
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_linked_folder_is_browsed() {
        use std::os::unix::fs::symlink;
        let (_o, outside) = root(&["sub/ext.md"]);
        let (_d, r) = root(&["a.md"]);
        symlink(&outside, r.join("out")).unwrap();
        symlink(&r, r.join("loop")).unwrap();
        let i = indexed(&r, &Filter::default());
        assert_eq!(names(&list(&r, &i, "", "", true)), ["out/", "a.md"]);
        assert_eq!(names(&list(&r, &i, "out/sub", "", false)), ["ext.md"]);
        assert!(!list(&r, &i, "out/sub", "", false)[0].hidden);
    }
}
