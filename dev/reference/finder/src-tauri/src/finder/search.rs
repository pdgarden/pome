//! Fuzzy mode (spec §5.2): `nucleo-matcher` over every indexed path, the top
//! `limit` with their match positions.

use super::Entry;
use super::index::Index;
use super::paths::name_of;
use nucleo_matcher::pattern::{CaseMatching, Normalization, Pattern};
use nucleo_matcher::{Config, Matcher, Utf32Str};
use std::cmp::Ordering;
use std::collections::HashMap;

/// The matcher configured for paths (file-name matches rank above folders).
pub fn path_matcher() -> Matcher {
    Matcher::new(Config::DEFAULT.match_paths())
}

/// The best `limit` files for `query`. `recent` maps a path to its rank in
/// the recent list (0 = most recent), the first tie-breaker (§5.2).
pub fn search(
    index: &Index,
    matcher: &mut Matcher,
    query: &str,
    show_all: bool,
    limit: usize,
    recent: &HashMap<String, usize>,
) -> Vec<Entry> {
    let pattern = Pattern::parse(query, CaseMatching::Smart, Normalization::Smart);
    let files = index.files();
    let mut buf = Vec::new();
    let mut hits: Vec<(u32, usize)> = Vec::new();
    for (i, f) in files.iter().enumerate() {
        if !show_all && !f.is_markdown {
            continue;
        }
        let Some(score) = pattern.score(Utf32Str::new(&f.path, &mut buf), matcher) else {
            continue;
        };
        // §5.2: matches on the file name rank above matches on folders. The
        // path config alone doesn't ensure it (`notes/tau/editorial.md`
        // would beat `tauri-editor.md` for `tauedit`): a query the file
        // name matches on its own adds that score.
        let name = name_of(&f.path);
        let bonus = if name.len() < f.path.len() {
            pattern.score(Utf32Str::new(name, &mut buf), matcher).unwrap_or(0)
        } else {
            score
        };
        hits.push((score + bonus, i));
    }
    let cmp = |a: &(u32, usize), b: &(u32, usize)| -> Ordering {
        let (pa, pb) = (&files[a.1].path, &files[b.1].path);
        let rank = |p: &String| recent.get(p).copied().unwrap_or(usize::MAX);
        b.0.cmp(&a.0)
            .then_with(|| rank(pa).cmp(&rank(pb)))
            .then_with(|| pa.len().cmp(&pb.len()))
            .then_with(|| pa.cmp(pb))
    };
    if limit == 0 {
        return Vec::new();
    }
    if hits.len() > limit {
        hits.select_nth_unstable_by(limit - 1, cmp);
        hits.truncate(limit);
    }
    hits.sort_unstable_by(cmp);
    hits.into_iter()
        .map(|(_, i)| {
            let f = &files[i];
            let mut indices = Vec::new();
            pattern.indices(Utf32Str::new(&f.path, &mut buf), matcher, &mut indices);
            indices.sort_unstable();
            indices.dedup();
            Entry {
                path: f.path.clone(),
                name: name_of(&f.path).to_owned(),
                is_dir: false,
                is_markdown: f.is_markdown,
                match_indices: indices,
                md_count: None,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn index(paths: &[&str]) -> Index {
        let mut i = Index::default();
        for p in paths {
            i.add_file((*p).to_owned());
        }
        i
    }

    fn paths(v: &[Entry]) -> Vec<&str> {
        v.iter().map(|e| e.path.as_str()).collect()
    }

    const FILES: &[&str] = &[
        "README.md",
        "notes/projects/tauri-editor.md",
        "notes/projects/team.md",
        "notes/tau/editorial.md",
        "tauri/edit/x.md",
        "archive/tauedit-old.png",
        "Docs/Guide.md",
        "docs/guide-draft.md",
    ];

    #[test]
    fn tauedit_ranks_the_editor_note_first() {
        let i = index(FILES);
        let got = search(&i, &mut path_matcher(), "tauedit", false, 50, &HashMap::new());
        assert_eq!(got[0].path, "notes/projects/tauri-editor.md", "{:?}", paths(&got));
        // Char indices into the path, sorted.
        let m = &got[0].match_indices;
        assert!(m.windows(2).all(|w| w[0] < w[1]));
        assert_eq!(m.len(), 7);
    }

    #[test]
    fn smart_case_and_show_all() {
        let i = index(FILES);
        let mut m = path_matcher();
        let lower = search(&i, &mut m, "guide", false, 50, &HashMap::new());
        assert_eq!(lower.len(), 2);
        let upper = search(&i, &mut m, "Guide", false, 50, &HashMap::new());
        assert_eq!(paths(&upper), ["Docs/Guide.md"]);
        assert!(search(&i, &mut m, "png", false, 50, &HashMap::new()).is_empty());
        let all = search(&i, &mut m, "tauedit", true, 50, &HashMap::new());
        assert!(paths(&all).contains(&"archive/tauedit-old.png"));
        assert!(!all.iter().find(|e| e.path.ends_with(".png")).unwrap().is_markdown);
    }

    #[test]
    fn spaces_split_the_query_and_limit_applies() {
        let i = index(FILES);
        let mut m = path_matcher();
        let got = search(&i, &mut m, "notes team", false, 50, &HashMap::new());
        assert_eq!(got[0].path, "notes/projects/team.md");
        assert!(got.iter().all(|e| e.path.starts_with("notes/")));
        let got = search(&i, &mut m, "md", false, 2, &HashMap::new());
        assert_eq!(got.len(), 2);
    }

    #[test]
    fn ties_prefer_recent_then_shorter() {
        let i = index(&["b/x.md", "a/x.md", "long/x.md"]);
        let mut m = path_matcher();
        let got = search(&i, &mut m, "x.md", false, 50, &HashMap::new());
        assert_eq!(paths(&got), ["a/x.md", "b/x.md", "long/x.md"]);
        let recent = HashMap::from([("long/x.md".to_owned(), 0)]);
        let got = search(&i, &mut m, "x.md", false, 50, &recent);
        assert_eq!(got[0].path, "long/x.md");
    }

    /// `cargo test --release -- --ignored bench_100k --nocapture`
    #[test]
    #[ignore]
    fn bench_100k() {
        let mut i = Index::default();
        for n in 0..100_000 {
            i.add_file(format!("area{}/topic{}/sub{}/note-{n}.md", n % 37, n % 211, n % 7));
        }
        let mut m = path_matcher();
        for q in ["note", "a12t5", "area3/topic17 note-99", "zzzz"] {
            let t0 = std::time::Instant::now();
            let got = search(&i, &mut m, q, false, 50, &HashMap::new());
            let ms = t0.elapsed().as_secs_f64() * 1000.0;
            println!("{q:>24}: {ms:6.1} ms, {} results", got.len());
            assert!(ms < 50.0, "{q}: {ms} ms");
        }
    }
}
