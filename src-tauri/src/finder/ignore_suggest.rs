//! `.pomeignore` suggestions (FINDER_SPEC §5.2): `pome --suggest-ignore`
//! prints the folders holding the most listed files, each as the line that
//! hides it. One walk with the finder's rules; no app, no index kept.

use super::filter::{Filter, Rules};
use super::index::{Added, Index, MAX_LISTED, walk};
use super::paths::parent_of;
use std::collections::HashMap;
use std::path::Path;

/// When a folder is suggested (§5.2 rules 1, 2 and 4); the defaults are the
/// spec's, each one an option of the command.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Thresholds {
    /// A folder is big from this many listed files…
    pub min_files: u32,
    /// …and this share of the root's, in percent.
    pub min_percent: u32,
    /// A big subfolder holding this share of a big folder's files, in
    /// percent, is suggested in its place.
    pub narrow: u32,
    /// Folders suggested at most.
    pub limit: usize,
}

impl Default for Thresholds {
    fn default() -> Self {
        Thresholds {
            min_files: 20,
            min_percent: 5,
            narrow: 75,
            limit: 10,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Suggestion {
    /// Relative to the root, without slashes around it.
    pub path: String,
    pub count: u32,
    /// The suggestion it is nested in.
    pub inside: Option<String>,
}

/// The suggestions (§5.2 rules 1–4) from the listed files below each folder
/// (`counts`, any depth), `total` in the root, which is never suggested.
pub fn suggest<'a>(
    counts: impl IntoIterator<Item = (&'a str, u32)>,
    total: u32,
    t: &Thresholds,
) -> Vec<Suggestion> {
    let counts: HashMap<&str, u32> = counts.into_iter().filter(|(d, _)| !d.is_empty()).collect();
    let big = |n: u32| {
        n >= t.min_files && u64::from(n) * 100 >= u64::from(t.min_percent) * u64::from(total)
    };
    let mut children: HashMap<&str, Vec<&str>> = HashMap::new();
    for (&d, &n) in &counts {
        if big(n) {
            children.entry(parent_of(d)).or_default().push(d);
        }
    }
    for list in children.values_mut() {
        list.sort_by(|a, b| counts[b].cmp(&counts[a]).then(a.cmp(b)));
    }
    let walk = Walk {
        counts: &counts,
        children: &children,
        narrow: t.narrow,
    };
    // Depth-first, every candidate: (path, parent's position, depth).
    let mut found: Vec<(&str, Option<usize>, usize)> = Vec::new();
    walk.visit("", None, 0, &mut found);
    // The biggest; a parent holds at least its child's files and comes first.
    let mut order: Vec<usize> = (0..found.len()).collect();
    order.sort_by_key(|&i| (std::cmp::Reverse(counts[found[i].0]), found[i].2, i));
    let mut chosen: Vec<usize> = order.into_iter().take(t.limit).collect();
    chosen.sort_unstable();
    chosen
        .into_iter()
        .map(|i| {
            let (path, parent, _) = found[i];
            Suggestion {
                path: path.to_owned(),
                count: counts[path],
                inside: parent.map(|p| found[p].0.to_owned()),
            }
        })
        .collect()
}

struct Walk<'a, 'b> {
    counts: &'b HashMap<&'a str, u32>,
    /// Big subfolders, biggest first.
    children: &'b HashMap<&'a str, Vec<&'a str>>,
    narrow: u32,
}

impl<'a> Walk<'a, '_> {
    fn visit(
        &self,
        dir: &str,
        parent: Option<usize>,
        depth: usize,
        found: &mut Vec<(&'a str, Option<usize>, usize)>,
    ) {
        let mut level = Vec::new();
        self.level(dir, &mut level);
        // By their own count, once narrowed.
        level.sort_by(|a, b| self.counts[b].cmp(&self.counts[a]).then(a.cmp(b)));
        for x in level {
            found.push((x, parent, depth));
            self.visit(x, Some(found.len() - 1), depth + 1, found);
        }
    }

    /// The candidates below `dir`, narrowed. A line break can't be written in
    /// a pattern: such a folder, and all below it, never are.
    fn level(&self, dir: &str, out: &mut Vec<&'a str>) {
        for &c in self.children.get(dir).into_iter().flatten() {
            let x = self.narrow(c);
            if !x.contains(['\n', '\r']) {
                out.push(x);
            }
        }
    }

    /// The big subfolder that holds most of `dir`'s files (rule 2).
    fn narrow(&self, mut dir: &'a str) -> &'a str {
        loop {
            let n = u64::from(self.counts[dir]);
            let next = self
                .children
                .get(dir)
                .and_then(|l| l.first())
                .filter(|c| u64::from(self.counts[*c]) * 100 >= u64::from(self.narrow) * n);
            match next {
                Some(c) => dir = c,
                None => return dir,
            }
        }
    }
}

/// The `.gitignore` line hiding exactly folder `path` (§5.2): anchored, the
/// characters patterns give a meaning to escaped.
pub fn pattern(path: &str) -> String {
    let mut s = String::with_capacity(path.len() + 4);
    s.push('/');
    for c in path.chars() {
        if matches!(
            c,
            '\\' | '*' | '?' | '[' | ']' | '{' | '}' | '!' | '#' | ' '
        ) {
            s.push('\\');
        }
        s.push(c);
    }
    s.push('/');
    s
}

#[derive(Debug)]
pub struct Report {
    /// Listed files in the root.
    pub total: u32,
    /// The walk stopped at the listed files' cap: counts are partial.
    pub truncated: bool,
    pub suggestions: Vec<Suggestion>,
}

/// One walk of `root` (canonical) with `rules`, then the suggestions.
pub fn report(root: &Path, rules: Rules, t: &Thresholds) -> Report {
    let filter = Filter::new(rules);
    let mut index = Index::default();
    walk(&filter, root, "", |p, listed| {
        index.add(&p, listed) != Added::Full || !listed
    });
    let total = index.listed() as u32;
    Report {
        total,
        truncated: index.listed_full(),
        suggestions: suggest(index.listed_dirs(), total, t),
    }
}

impl Report {
    /// What goes to stdout: one aligned line per folder (pattern, files,
    /// share), or the patterns alone.
    pub fn stdout(&self, paths_only: bool) -> String {
        let patterns: Vec<String> = self.suggestions.iter().map(|s| pattern(&s.path)).collect();
        if paths_only {
            return patterns.iter().map(|p| format!("{p}\n")).collect();
        }
        let width = patterns
            .iter()
            .map(|p| p.chars().count())
            .max()
            .unwrap_or(0);
        let digits = self
            .suggestions
            .iter()
            .map(|s| s.count.to_string().len())
            .max()
            .unwrap_or(0);
        self.suggestions
            .iter()
            .zip(&patterns)
            .map(|(s, p)| {
                let files = if s.count == 1 { "file " } else { "files" };
                format!(
                    "{p:<width$}  {:>digits$} {files}  {:>3}%\n",
                    s.count,
                    self.share(s.count)
                )
            })
            .collect()
    }

    /// What goes to stderr: the summary line, and a warning when the walk
    /// stopped at its cap.
    pub fn stderr(&self, root: &Path, t: &Thresholds) -> String {
        let n = self.suggestions.len();
        let found = match n {
            0 => "no big folders".to_owned(),
            1 => "1 big folder".to_owned(),
            _ => format!("{n} big folders"),
        };
        let mut s = format!(
            "{} listed files in {}; {found} (at least {} files and {} %)\n",
            self.total,
            root.display(),
            t.min_files,
            t.min_percent
        );
        if self.truncated {
            s.push_str(&format!(
                "pome: the walk stopped at {MAX_LISTED} listed files, so the counts are \
                 partial: hide the biggest folders, then run it again\n"
            ));
        }
        s
    }

    fn share(&self, count: u32) -> u64 {
        (u64::from(count) * 100 + u64::from(self.total) / 2) / u64::from(self.total.max(1))
    }
}

#[cfg(test)]
mod tests {
    use super::super::paths::ancestors;
    use super::super::testutil::root;
    use super::*;
    use ignore::gitignore::GitignoreBuilder;

    /// Counts of a tree given as (folder, files directly in it), summed up.
    fn tree(direct: &[(&str, u32)]) -> (Vec<(String, u32)>, u32) {
        let mut below: HashMap<String, u32> = HashMap::new();
        let mut total = 0;
        for &(d, n) in direct {
            total += n;
            let mut dirs: Vec<&str> = ancestors(d).collect();
            if !d.is_empty() {
                dirs.push(d);
            }
            for a in dirs {
                *below.entry(a.to_owned()).or_default() += n;
            }
        }
        (below.into_iter().collect(), total)
    }

    fn run_with(direct: &[(&str, u32)], t: &Thresholds) -> Vec<(String, Option<String>)> {
        let (counts, total) = tree(direct);
        suggest(counts.iter().map(|(d, n)| (d.as_str(), *n)), total, t)
            .into_iter()
            .map(|s| (s.path, s.inside))
            .collect()
    }

    fn run(direct: &[(&str, u32)]) -> Vec<(String, Option<String>)> {
        run_with(direct, &Thresholds::default())
    }

    fn paths(v: &[(String, Option<String>)]) -> Vec<&str> {
        v.iter().map(|(p, _)| p.as_str()).collect()
    }

    #[test]
    fn threshold_of_20_files_and_5_percent() {
        // 20 files: big; 19: not (a small root, 5 % below 20).
        assert_eq!(paths(&run(&[("a", 20), ("b", 19), ("", 1)])), ["a"]);
        // 1 000 files: 5 % is 50.
        assert_eq!(paths(&run(&[("a", 50), ("b", 49), ("", 901)])), ["a"]);
        // Nothing big: nothing.
        assert!(run(&[("a", 5), ("", 100)]).is_empty());
    }

    #[test]
    fn one_dominant_child_is_suggested_in_its_place() {
        // crates/ → crates/r/tests/corpus/, each step ≥ 75 %.
        let got = run(&[
            ("crates/r/tests/corpus", 40),
            ("crates/r/tests", 2),
            ("crates/r/src", 3),
            ("crates", 1),
            ("", 10),
        ]);
        assert_eq!(got, [("crates/r/tests/corpus".to_owned(), None)]);
    }

    #[test]
    fn two_halves_are_nested_not_narrowed() {
        let got = run(&[("dev/a", 30), ("dev/b", 30), ("", 40)]);
        let dev = Some("dev".to_owned());
        assert_eq!(
            got,
            [
                ("dev".to_owned(), None),
                ("dev/a".to_owned(), dev.clone()),
                ("dev/b".to_owned(), dev)
            ]
        );
    }

    #[test]
    fn biggest_first_a_child_after_its_parent() {
        let got = run(&[
            ("big/x", 25),
            ("big", 35),
            ("mid", 50),
            ("small", 21),
            ("", 0),
        ]);
        assert_eq!(paths(&got), ["big", "big/x", "mid", "small"]);
    }

    #[test]
    fn siblings_by_their_count_once_narrowed() {
        // a/ (60) narrows to a/x/y (45, 75 %), b/ to b/x (50): b/x first.
        let got = run(&[("a/x/y", 45), ("a", 15), ("b/x", 50), ("", 30)]);
        assert_eq!(paths(&got), ["b/x", "a/x/y"]);
    }

    #[test]
    fn at_most_ten_the_biggest() {
        let names: Vec<String> = (0..12).map(|i| format!("d{i:02}")).collect();
        let direct: Vec<(&str, u32)> = names
            .iter()
            .enumerate()
            .map(|(i, n)| (n.as_str(), 100 + i as u32))
            .collect();
        let got = run(&direct);
        assert_eq!(got.len(), 10);
        assert!(!paths(&got).contains(&"d00") && !paths(&got).contains(&"d01"));
        assert_eq!(paths(&got)[0], "d11");
    }

    #[test]
    fn each_threshold_is_an_option() {
        let direct = [("dev/plan", 44), ("dev/notes", 10), ("dev", 11), ("", 35)];
        assert_eq!(paths(&run(&direct)), ["dev", "dev/plan"]);
        let t = |f: fn(&mut Thresholds)| {
            let mut t = Thresholds::default();
            f(&mut t);
            t
        };
        // Smaller folders are big.
        let got = run_with(&direct, &t(|t| t.min_files = 10));
        assert_eq!(paths(&got), ["dev", "dev/plan", "dev/notes"]);
        // A bigger share needed: dev/plan (44 %) no longer is.
        let got = run_with(&direct, &t(|t| t.min_percent = 50));
        assert_eq!(paths(&got), ["dev"]);
        // Narrowing earlier: dev/ (65) → dev/plan (44, 68 %).
        let got = run_with(&direct, &t(|t| t.narrow = 60));
        assert_eq!(paths(&got), ["dev/plan"]);
        let got = run_with(&direct, &t(|t| t.limit = 1));
        assert_eq!(paths(&got), ["dev"]);
    }

    #[test]
    fn a_name_with_a_line_break_is_never_suggested() {
        let got = run(&[("a\nb/x", 30), ("a\nb/y", 30), ("c", 30), ("", 10)]);
        assert_eq!(paths(&got), ["c"]);
    }

    #[test]
    fn a_pattern_hides_exactly_its_folder() {
        let root = Path::new("/r");
        let names = [
            "plain",
            "a*b",
            "q?",
            "[x]",
            "{a,b}",
            "!bang",
            "#hash",
            "with space",
            "trailing ",
            "back\\slash",
            "été/日本",
            "nested/deep er/x",
        ];
        for name in names {
            let line = pattern(name);
            let mut b = GitignoreBuilder::new(root);
            b.add_line(None, &line).unwrap();
            let g = b.build().unwrap();
            let hit =
                |p: &str, dir: bool| g.matched_path_or_any_parents(root.join(p), dir).is_ignore();
            assert!(hit(name, true), "{line} hides {name}");
            assert!(
                hit(&format!("{name}/f.md"), false),
                "{line} hides what {name} holds"
            );
            for other in [
                "plain2", "x/plain", "ab", "a", "q", "x", "bang", "hash", "with", "trailing",
                "other",
            ] {
                if other != name {
                    assert!(!hit(other, true), "{line} hides {other}");
                    assert!(
                        !hit(&format!("{other}/f.md"), false),
                        "{line} hides {other}/f.md"
                    );
                }
            }
            assert!(!hit(&format!("sub/{name}"), true), "{line} is anchored");
        }
    }

    #[test]
    fn end_to_end_on_a_folder() {
        let mut files: Vec<String> = Vec::new();
        for i in 0..30 {
            files.push(format!("notes/old/{i}.md"));
        }
        for i in 0..25 {
            files.push(format!("docs/a/{i}.md"));
            files.push(format!("docs/b b/{i}.md"));
            files.push(format!("docs/b b/{i}.txt"));
        }
        for i in 0..5 {
            files.push(format!("{i}.md"));
        }
        let refs: Vec<&str> = files.iter().map(String::as_str).collect();
        let (_d, r) = root(&refs);
        let t = Thresholds::default();
        let got = report(&r, Rules::default(), &t);
        assert_eq!((got.total, got.truncated), (85, false));
        assert_eq!(
            got.stdout(false),
            "/docs/       50 files   59%\n\
             /docs/a/     25 files   29%\n\
             /docs/b\\ b/  25 files   29%\n\
             /notes/old/  30 files   35%\n"
        );
        assert_eq!(
            got.stdout(true),
            "/docs/\n/docs/a/\n/docs/b\\ b/\n/notes/old/\n"
        );
        assert_eq!(
            got.stderr(Path::new("/x"), &t),
            "85 listed files in /x; 4 big folders (at least 20 files and 5 %)\n"
        );
        // A path line written to `.pomeignore` hides that folder from a new run.
        std::fs::write(r.join(".pomeignore"), "/docs/a/\n").unwrap();
        let got = report(&r, Rules::default(), &t);
        assert_eq!(got.total, 60);
        // docs/ now holds docs/b b/ alone: narrowed to it.
        assert_eq!(got.stdout(true), "/notes/old/\n/docs/b\\ b/\n");
        // Extra types count.
        let txt = Rules::new(false, false, &["txt".to_owned()]);
        assert_eq!(report(&r, txt, &t).total, 85);
        // Nothing big.
        let got = report(
            &r,
            Rules::default(),
            &Thresholds {
                min_files: 1000,
                ..t
            },
        );
        assert_eq!(got.stdout(false), "");
        assert!(got.stderr(&r, &t).contains("no big folders"));
    }
}
