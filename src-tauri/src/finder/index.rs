//! The index of one root (FINDER_SPEC §5.1): every file the rules let
//! through, flagged as listed type or not, and per folder how many files it
//! holds somewhere below.

use super::filter::{Filter, below};
use super::paths::{ancestors, to_rel};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Files of listed types at most: the walk stops there.
pub const MAX_LISTED: usize = 50_000;
/// Other files at most: the walk goes on without adding more of them.
pub const MAX_OTHERS: usize = 150_000;

#[derive(Debug, Clone)]
pub struct IndexedFile {
    pub path: Arc<str>,
    pub listed: bool,
}

#[derive(Debug, Default, Clone, Copy)]
struct Counts {
    listed: u32,
    all: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Added {
    Yes,
    Known,
    /// The cap of its kind is reached.
    Full,
}

/// A link to a folder: its path in the root, and where it leads.
pub type Link = (String, PathBuf);

#[derive(Debug, Default)]
pub struct Index {
    files: Vec<IndexedFile>,
    pos: HashMap<Arc<str>, u32>,
    /// Folders with at least one file below.
    dirs: HashMap<Box<str>, Counts>,
    listed: usize,
    /// Links to folders: a change in the target is one below the link too.
    pub links: Vec<Link>,
    listed_full: bool,
    others_full: bool,
    /// No complete index yet.
    pub indexing: bool,
    /// Not started: nothing is known until a Fuzzy search asks for it.
    pub waiting: bool,
}

impl Index {
    /// Empty, about to be filled.
    pub fn started() -> Self {
        Index {
            indexing: true,
            ..Index::default()
        }
    }

    /// Empty, until a Fuzzy search starts it.
    pub fn waiting() -> Self {
        Index {
            waiting: true,
            ..Index::default()
        }
    }

    pub fn files(&self) -> &[IndexedFile] {
        &self.files
    }

    pub fn len(&self) -> usize {
        self.files.len()
    }

    pub fn listed(&self) -> usize {
        self.listed
    }

    pub fn truncated(&self) -> bool {
        self.listed_full || self.others_full
    }

    pub fn has_file(&self, path: &str) -> bool {
        self.pos.contains_key(path)
    }

    /// `dir` has a file (of any type) below it.
    pub fn has_dir(&self, dir: &str) -> bool {
        self.dirs.contains_key(dir)
    }

    /// Listed files somewhere below `dir`; `None` when that isn't known: not
    /// indexed yet, or nothing found before the walk stopped at its cap.
    pub fn listed_below(&self, dir: &str) -> Option<u32> {
        if self.indexing || self.waiting {
            return None;
        }
        let n = if dir.is_empty() {
            self.listed as u32
        } else {
            self.dirs.get(dir).map_or(0, |c| c.listed)
        };
        (n > 0 || !self.listed_full).then_some(n)
    }

    /// The walk stopped at the cap of listed files.
    pub fn listed_full(&self) -> bool {
        self.listed_full
    }

    /// Every folder holding listed files, with their number (§5.2).
    pub fn listed_dirs(&self) -> impl Iterator<Item = (&str, u32)> {
        self.dirs
            .iter()
            .filter(|(_, c)| c.listed > 0)
            .map(|(d, c)| (&**d, c.listed))
    }

    pub fn add(&mut self, path: &str, listed: bool) -> Added {
        if self.pos.contains_key(path) {
            return Added::Known;
        }
        if listed && self.listed >= MAX_LISTED {
            self.listed_full = true;
            return Added::Full;
        }
        if !listed && self.files.len() - self.listed >= MAX_OTHERS {
            self.others_full = true;
            return Added::Full;
        }
        self.listed += usize::from(listed);
        for a in ancestors(path) {
            // Looked up first: no allocation for a known folder.
            let c = match self.dirs.get_mut(a) {
                Some(c) => c,
                None => self.dirs.entry(a.into()).or_default(),
            };
            c.all += 1;
            c.listed += u32::from(listed);
        }
        let path: Arc<str> = path.into();
        self.pos.insert(path.clone(), self.files.len() as u32);
        self.files.push(IndexedFile { path, listed });
        Added::Yes
    }

    /// Removes these files, and every file below these folders.
    pub fn remove(&mut self, paths: &HashSet<String>) -> bool {
        let before = self.files.len();
        let mut doomed: Vec<Arc<str>> = Vec::new();
        for p in paths {
            if let Some((k, _)) = self.pos.get_key_value(p.as_str()) {
                doomed.push(k.clone());
            }
        }
        // One pass over the files, only when a known folder goes.
        if paths.iter().any(|p| self.has_dir(p)) {
            doomed.extend(
                self.files
                    .iter()
                    .filter(|f| ancestors(&f.path).any(|a| paths.contains(a)))
                    .map(|f| f.path.clone()),
            );
        }
        for p in doomed {
            self.remove_file(&p);
        }
        self.files.len() != before
    }

    fn remove_file(&mut self, path: &str) {
        let Some(i) = self.pos.remove(path) else {
            return;
        };
        let f = self.files.swap_remove(i as usize);
        if let Some(moved) = self.files.get(i as usize) {
            self.pos.insert(moved.path.clone(), i);
        }
        self.listed -= usize::from(f.listed);
        for a in ancestors(path) {
            if let Some(c) = self.dirs.get_mut(a) {
                c.all -= 1;
                c.listed -= u32::from(f.listed);
                if c.all == 0 {
                    self.dirs.remove(a);
                }
            }
        }
    }
}

/// Every file the rules let through below `dir`, as (path, listed type), until
/// `out` returns `false`; the links to folders met on the way.
pub fn walk(
    filter: &Filter,
    root: &Path,
    dir: &str,
    mut out: impl FnMut(String, bool) -> bool,
) -> Vec<Link> {
    let mut links = Vec::new();
    for entry in filter.walk(root, dir, None) {
        // Symlink loops, unreadable folders: skipped.
        let Ok(entry) = entry else { continue };
        let Some(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() {
            if entry.depth() > 0
                && entry.path_is_symlink()
                && let Some(rel) = to_rel(root, entry.path())
                && let Ok(target) = entry.path().canonicalize()
            {
                links.push((rel, target));
            }
            continue;
        }
        if !kind.is_file() || !below(&entry, dir) {
            continue;
        }
        let Some(rel) = to_rel(root, entry.path()) else {
            continue;
        };
        let listed = filter
            .rules
            .is_listed(&rel[rel.rfind('/').map_or(0, |i| i + 1)..]);
        if !out(rel, listed) {
            break;
        }
    }
    links
}

#[cfg(test)]
pub mod testutil {
    use super::*;

    /// A complete index of `root`.
    pub fn indexed(root: &Path, filter: &Filter) -> Index {
        let mut i = Index::default();
        let links = walk(filter, root, "", |p, listed| {
            i.add(&p, listed) != Added::Full || !listed
        });
        i.links = links;
        i
    }

    /// The paths, sorted; only those of listed types unless `all`.
    pub fn paths(i: &Index, all: bool) -> Vec<String> {
        let mut v: Vec<String> = i
            .files()
            .iter()
            .filter(|f| all || f.listed)
            .map(|f| f.path.to_string())
            .collect();
        v.sort();
        v
    }
}

#[cfg(test)]
mod tests {
    use super::super::filter::Rules;
    use super::super::testutil::{root, touch};
    use super::super::tracked::testutil::git_track;
    use super::testutil::{indexed, paths};
    use super::*;
    use std::fs;

    fn files(root: &Path, rules: Rules) -> Vec<String> {
        paths(&indexed(root, &Filter::new(rules)), false)
    }

    /// Every rule of §5 at once.
    fn fixture() -> (tempfile::TempDir, PathBuf) {
        let (d, r) = root(&[
            "README.md",
            "docs/B.MD",
            "docs/c.mkd",
            "notes/ideas.txt",
            "notes/page.mdx",
            "images/logo.png",
            "tmp/plan.md",
            "tmp/deep/x.md",
            "sub/gen.md",
            "sub/kept.md",
            "excluded.md",
            "drafts/x.md",
            ".notes.md",
            ".github/pr.md",
            ".github/untracked.md",
            ".venv/lib/README.md",
            "node_modules/pkg/README.md",
            "dist/out.md",
            "target/doc/y.md",
            "venv/z.md",
        ]);
        git_track(&r, &["README.md", ".github/pr.md", ".notes.md"]);
        fs::write(r.join(".gitignore"), "tmp/\ntarget/\n").unwrap();
        fs::write(r.join("sub/.gitignore"), "gen.md\n").unwrap();
        fs::write(r.join(".git/info/exclude"), "excluded.md\n").unwrap();
        fs::write(r.join(".ignore"), "drafts/\n").unwrap();
        (d, r)
    }

    #[test]
    fn default_rules() {
        let (_d, r) = fixture();
        let got = files(&r, Rules::default());
        assert_eq!(
            got,
            [
                "README.md",
                "dist/out.md",
                "docs/B.MD",
                "docs/c.mkd",
                "sub/kept.md",
                "venv/z.md"
            ]
        );
    }

    #[test]
    fn pomeignore_hides_and_wins_over_ignore() {
        let (_d, r) = fixture();
        // Hides, as `.ignore` does, even with gitignored files shown.
        fs::write(r.join(".pomeignore"), "dist/\n").unwrap();
        assert!(!files(&r, Rules::default()).contains(&"dist/out.md".to_owned()));
        assert!(!files(&r, Rules::new(true, false, &[])).contains(&"dist/out.md".to_owned()));
        // Wins over `.ignore`: `drafts/` shown again.
        fs::write(r.join(".pomeignore"), "!drafts/\n").unwrap();
        assert!(files(&r, Rules::default()).contains(&"drafts/x.md".to_owned()));
    }

    #[test]
    fn each_setting_widens_the_list() {
        let (_d, r) = fixture();
        let default = files(&r, Rules::default());
        let added = |rules: Rules| {
            let got = files(&r, rules);
            let new: Vec<String> = got
                .iter()
                .filter(|p| !default.contains(p))
                .cloned()
                .collect();
            let gone: Vec<String> = default
                .iter()
                .filter(|p| !got.contains(p))
                .cloned()
                .collect();
            (new, gone)
        };
        let (new, gone) = added(Rules::new(true, false, &[]));
        assert_eq!(
            new,
            ["excluded.md", "sub/gen.md", "tmp/deep/x.md", "tmp/plan.md"]
        );
        assert_eq!(gone, ["dist/out.md", "venv/z.md"], "generated folders");
        let (new, gone) = added(Rules::new(false, true, &[]));
        assert_eq!(new, [".github/pr.md", ".github/untracked.md"]);
        assert!(gone.is_empty());
        let (new, gone) = added(Rules::default().with_dot_files(true));
        assert_eq!(new, [".notes.md"], "dot files, no dot folder");
        assert!(gone.is_empty());
        let (new, gone) = added(Rules::new(false, true, &[]).with_dot_files(true));
        assert_eq!(new, [".github/pr.md", ".github/untracked.md", ".notes.md"]);
        assert!(gone.is_empty());
        let (new, gone) = added(Rules::new(false, false, &["txt".into(), "mdx".into()]));
        assert_eq!(new, ["notes/ideas.txt", "notes/page.mdx"]);
        assert!(gone.is_empty());
    }

    #[test]
    fn counts_follow_additions_and_removals() {
        let mut i = Index::default();
        assert_eq!(i.add("a/b/x.md", true), Added::Yes);
        assert_eq!(i.add("a/b/x.md", true), Added::Known);
        i.add("a/y.md", true);
        i.add("c/z.png", false);
        assert_eq!(i.listed_below("a"), Some(2));
        assert_eq!(i.listed_below("a/b"), Some(1));
        assert_eq!(i.listed_below("c"), Some(0));
        assert_eq!(i.listed_below(""), Some(2));
        assert!(i.remove(&HashSet::from(["a/b/x.md".to_owned()])));
        assert_eq!(i.listed_below("a/b"), Some(0));
        assert!(!i.has_dir("a/b") && i.has_dir("a"));
        assert!(i.has_file("c/z.png"), "position fixed after the removal");
        assert!(i.remove(&HashSet::from(["a".to_owned()])));
        assert!(!i.remove(&HashSet::from(["a".to_owned(), "nope".to_owned()])));
        assert_eq!((i.len(), i.listed()), (1, 0));
        i.indexing = true;
        assert_eq!(i.listed_below("a"), None);
    }

    #[test]
    fn two_caps() {
        let mut i = Index::default();
        for n in 0..MAX_OTHERS {
            assert_eq!(i.add(&format!("o/{n}.png"), false), Added::Yes);
        }
        assert!(!i.truncated());
        assert_eq!(i.add("o/more.png", false), Added::Full);
        assert!(i.truncated());
        // Others at their cap don't push markdown out.
        for n in 0..MAX_LISTED {
            assert_eq!(i.add(&format!("m/{n}.md"), true), Added::Yes);
        }
        assert_eq!(i.listed_below("elsewhere"), Some(0));
        assert_eq!(i.add("m/more.md", true), Added::Full);
        assert_eq!(i.len(), MAX_LISTED + MAX_OTHERS);
        // The walk stopped: an unseen folder can't be called empty.
        assert_eq!(i.listed_below("elsewhere"), None);
        assert_eq!(i.listed_below("m"), Some(MAX_LISTED as u32));
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_are_followed_and_loops_end() {
        use std::os::unix::fs::symlink;
        let (_o, outside) = root(&["ext.md"]);
        let (_d, r) = root(&["a/x.md"]);
        symlink(&outside, r.join("out")).unwrap();
        symlink(&r, r.join("a/loop")).unwrap();
        symlink(r.join("a/x.md"), r.join("alias.md")).unwrap();
        symlink(r.join("gone"), r.join("broken.md")).unwrap();
        let f = Filter::default();
        let i = indexed(&r, &f);
        assert_eq!(paths(&i, true), ["a/x.md", "alias.md", "out/ext.md"]);
        assert_eq!(i.links, [("out".to_owned(), outside)]);
        // A partial walk sees the same loop.
        let mut below_a = Vec::new();
        walk(&f, &r, "a", |p, _| {
            below_a.push(p);
            true
        });
        assert_eq!(below_a, ["a/x.md"]);
    }

    #[test]
    fn a_partial_walk_agrees_with_the_full_one() {
        let (_d, r) = fixture();
        touch(&r, "sub/inner/gen.md");
        touch(&r, "sub/inner/ok.md");
        for rules in [
            Rules::default(),
            Rules::new(true, false, &[]),
            Rules::new(false, true, &["txt".into()]),
            Rules::default().with_dot_files(true),
        ] {
            let f = Filter::new(rules);
            let full = paths(&indexed(&r, &f), true);
            for dir in [
                "sub",
                "sub/inner",
                "tmp",
                ".github",
                ".git",
                "drafts",
                "node_modules",
            ] {
                let mut part = Vec::new();
                walk(&f, &r, dir, |p, _| {
                    part.push(p);
                    true
                });
                part.sort();
                let prefix = format!("{dir}/");
                let expected: Vec<String> = full
                    .iter()
                    .filter(|p| p.starts_with(&prefix))
                    .cloned()
                    .collect();
                assert_eq!(part, expected, "{dir} {:?}", f.rules);
            }
        }
    }
}
