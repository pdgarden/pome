//! Fuzzy matching (FINDER_SPEC §4.2) with `nucleo-matcher`: every indexed
//! path against the query, the best ones with what matched.

use super::index::{Index, IndexedFile};
use super::paths::name_of;
use nucleo_matcher::chars::normalize;
use nucleo_matcher::pattern::{Atom, AtomKind, CaseMatching, Normalization};
use nucleo_matcher::{Config, Matcher, Utf32Str};
use std::cmp::Ordering;
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

/// Files one thread scans before another one helps.
const PER_THREAD: usize = 8_000;
const MAX_THREADS: usize = 6;
/// Files a thread takes at a time.
const BLOCK: usize = 1_000;

/// A matched stretch of a text, `[start, end)` in **UTF-16 units**: what the
/// frontend slices strings with.
pub type Span = [u32; 2];

/// The query: its words must all match, in any order. Nothing but spaces has
/// a meaning (`!todo`, `^a` and `'b` are plain text).
pub struct Query {
    words: Vec<Word>,
    /// What each word says of the file name: what follows its last `/`.
    names: Vec<Word>,
}

struct Word {
    atom: Atom,
    /// Without accents, for a word that has some. File names may hold `é` as
    /// `e` and a combining mark (macOS), which the atom can't match.
    bare: Option<Atom>,
    /// The word itself was typed in that form.
    marks: bool,
}

/// A combining accent of Latin, Greek or Cyrillic.
fn is_mark(c: char) -> bool {
    ('\u{300}'..='\u{36f}').contains(&c)
}

impl Word {
    /// The atom to match `hay` with.
    fn atom(&self, hay: Utf32Str) -> &Atom {
        match &self.bare {
            Some(bare) if self.marks || hay.chars().any(is_mark) => bare,
            _ => &self.atom,
        }
    }
}

impl Query {
    pub fn new(text: &str) -> Self {
        let case = if text.chars().any(char::is_uppercase) {
            CaseMatching::Respect
        } else {
            CaseMatching::Ignore
        };
        let atom = |w: &str| Atom::new(w, case, Normalization::Smart, AtomKind::Fuzzy, false);
        let word = |w: &str| Word {
            atom: atom(w),
            bare: (!w.is_ascii()).then(|| {
                let bare: String = w.chars().filter(|c| !is_mark(*c)).map(normalize).collect();
                atom(&bare)
            }),
            marks: w.chars().any(is_mark),
        };
        Query {
            words: text.split_whitespace().map(word).collect(),
            names: text
                .split_whitespace()
                .map(name_of)
                .filter(|n| !n.is_empty())
                .map(word)
                .collect(),
        }
    }

    /// The score of `text`; `None` when a word doesn't match.
    fn score(&self, text: &str, name: Option<&str>, m: &mut Scratch) -> Option<u32> {
        let hay = Utf32Str::new(text, &mut m.chars);
        let mut total = 0;
        for a in &self.words {
            total += u32::from(a.atom(hay).score(hay, &mut m.matcher)?);
        }
        // §4.2: a word the file name matches on its own counts twice, so
        // `tauri-editor.md` beats `tau/editorial.md` for `tauedit`.
        if let Some(name) = name {
            let hay = Utf32Str::new(name, &mut m.chars);
            for a in &self.names {
                total += a.atom(hay).score(hay, &mut m.matcher).map_or(0, u32::from);
            }
        }
        Some(total)
    }

    pub fn score_name(&self, name: &str, m: &mut Scratch) -> Option<u32> {
        self.score(name, None, m)
    }

    /// What matched in `text`.
    pub fn spans(&self, text: &str, m: &mut Scratch) -> Vec<Span> {
        let mut chars = Vec::new();
        let hay = Utf32Str::new(text, &mut m.chars);
        for a in &self.words {
            a.atom(hay).indices(hay, &mut m.matcher, &mut chars);
        }
        chars.sort_unstable();
        chars.dedup();
        to_spans(text, &chars)
    }
}

/// Sorted `char` indices → merged UTF-16 ranges.
fn to_spans(text: &str, chars: &[u32]) -> Vec<Span> {
    let mut out: Vec<Span> = Vec::new();
    let mut wanted = chars.iter().copied().peekable();
    let mut at = 0;
    for (i, c) in text.chars().enumerate() {
        let Some(&next) = wanted.peek() else { break };
        let end = at + c.len_utf16() as u32;
        if next == i as u32 {
            wanted.next();
            match out.last_mut() {
                Some(last) if last[1] == at => last[1] = end,
                _ => out.push([at, end]),
            }
        }
        at = end;
    }
    out
}

/// A matcher and its buffer, reused between queries.
pub struct Scratch {
    matcher: Matcher,
    chars: Vec<char>,
}

impl Default for Scratch {
    fn default() -> Self {
        Scratch {
            matcher: Matcher::new(Config::DEFAULT.match_paths()),
            chars: Vec::new(),
        }
    }
}

/// The best `limit` files of the index: path, listed type and what matched in
/// the path. `recent` ranks the recently opened ones (0 = the last), which win
/// ties; then the shorter path, then the alphabet.
pub fn search(
    index: &Index,
    pool: &mut Vec<Scratch>,
    query: &Query,
    all: bool,
    limit: usize,
    recent: &HashMap<String, usize>,
) -> Vec<(IndexedFile, Vec<Span>)> {
    let files = index.files();
    let threads = files
        .len()
        .div_ceil(PER_THREAD)
        .min(MAX_THREADS)
        .min(std::thread::available_parallelism().map_or(1, usize::from))
        .max(1);
    pool.resize_with(pool.len().max(threads), Scratch::default);
    let best = |a: &(u32, &IndexedFile), b: &(u32, &IndexedFile)| -> Ordering {
        let (pa, pb) = (&a.1.path, &b.1.path);
        let rank = |p: &str| recent.get(p).copied().unwrap_or(usize::MAX);
        b.0.cmp(&a.0)
            .then_with(|| rank(pa).cmp(&rank(pb)))
            .then_with(|| pa.len().cmp(&pb.len()))
            .then_with(|| pa.cmp(pb))
    };
    let keep = |hits: &mut Vec<(u32, &IndexedFile)>| {
        if hits.len() > limit {
            hits.select_nth_unstable_by(limit, best);
            hits.truncate(limit);
        }
    };
    // Threads take the next block until none is left: the walk leaves long
    // runs of listed files, which fixed shares would give to one thread.
    let next = AtomicUsize::new(0);
    let scan = |m: &mut Scratch| {
        let mut hits = Vec::new();
        while let Some(block) = files.chunks(BLOCK).nth(next.fetch_add(1, Relaxed)) {
            for f in block {
                if (all || f.listed)
                    && let Some(s) = query.score(&f.path, Some(name_of(&f.path)), m)
                {
                    hits.push((s, f));
                }
            }
        }
        hits
    };
    let mut hits: Vec<(u32, &IndexedFile)> = Vec::new();
    std::thread::scope(|s| {
        let scan = &scan;
        let mut scratches = pool.iter_mut().take(threads);
        let first = scratches.next();
        let others: Vec<_> = scratches.map(|m| s.spawn(move || scan(m))).collect();
        if let Some(m) = first {
            hits.extend(scan(m));
        }
        for job in others {
            hits.extend(job.join().unwrap_or_default());
        }
    });
    keep(&mut hits);
    hits.sort_unstable_by(best);
    let m = &mut pool[0];
    hits.into_iter()
        .map(|(_, f)| (f.clone(), query.spans(&f.path, m)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const FILES: &[&str] = &[
        "README.md",
        "notes/projects/tauri-editor.md",
        "notes/projects/team.md",
        "notes/tau/editorial.md",
        "tauri/edit/x.md",
        "archive/tauedit-old.png",
        "Docs/Guide.md",
        "docs/guide-draft.md",
        "!todo.md",
    ];

    fn run(files: &[&str], q: &str, all: bool, recent: &[&str]) -> Vec<String> {
        let mut i = Index::default();
        for f in files {
            i.add(f, f.ends_with(".md"));
        }
        let recent = recent
            .iter()
            .enumerate()
            .map(|(n, p)| ((*p).to_owned(), n))
            .collect();
        search(&i, &mut Vec::new(), &Query::new(q), all, 50, &recent)
            .into_iter()
            .map(|(f, _)| f.path.to_string())
            .collect()
    }

    #[test]
    fn file_name_matches_rank_first() {
        let got = run(FILES, "tauedit", false, &[]);
        assert_eq!(got[0], "notes/projects/tauri-editor.md", "{got:?}");
        assert!(got.contains(&"notes/tau/editorial.md".to_owned()));
        let got = run(&["plan/notes.md", "docs/plan.md"], "plan", false, &[]);
        assert_eq!(got, ["docs/plan.md", "plan/notes.md"]);
    }

    #[test]
    fn a_part_of_a_path() {
        let got = run(FILES, "proj/tauri", false, &[]);
        assert_eq!(got, ["notes/projects/tauri-editor.md"]);
        assert_eq!(run(FILES, "projects/", false, &[]).len(), 2);
        // What follows the `/` still ranks the file names first.
        let files = ["notes/plan/a.md", "notes/old/my-plan.md"];
        assert_eq!(run(&files, "notes/plan", false, &[])[0], files[1]);
    }

    #[test]
    fn case_types_and_words() {
        assert_eq!(run(FILES, "guide", false, &[]).len(), 2);
        assert_eq!(run(FILES, "Guide", false, &[]), ["Docs/Guide.md"]);
        // One uppercase letter makes the whole query case-sensitive.
        assert_eq!(run(FILES, "docs Guide", false, &[]).len(), 0);
        assert!(run(FILES, "png", false, &[]).is_empty());
        assert_eq!(run(FILES, "png", true, &[]), ["archive/tauedit-old.png"]);
        // Every word must match, in any order.
        assert_eq!(
            run(FILES, "team notes", false, &[])[0],
            "notes/projects/team.md"
        );
        assert!(run(FILES, "team readme", false, &[]).is_empty());
    }

    #[test]
    fn only_spaces_have_a_meaning() {
        assert_eq!(run(FILES, "!todo", false, &[]), ["!todo.md"]);
        assert!(run(FILES, "^README", false, &[]).is_empty());
        assert!(run(FILES, "md$", false, &[]).is_empty());
        assert_eq!(run(&["a\\b.md", "ab.md"], "a\\b", false, &[]), ["a\\b.md"]);
    }

    #[test]
    fn ties_prefer_recent_then_shorter_then_alphabetical() {
        let files = ["b/x.md", "a/x.md", "long/x.md"];
        assert_eq!(
            run(&files, "x.md", false, &[]),
            ["a/x.md", "b/x.md", "long/x.md"]
        );
        assert_eq!(run(&files, "x.md", false, &["long/x.md"])[0], "long/x.md");
    }

    #[test]
    fn many_files_on_several_threads() {
        let names: Vec<String> = (0..30_000)
            .map(|n| format!("d{}/n-{n}.md", n % 9))
            .collect();
        let names: Vec<&str> = names.iter().map(String::as_str).collect();
        let got = run(&names, "n-29999", false, &[]);
        assert_eq!(got, ["d2/n-29999.md"]);
        assert_eq!(run(&names, "md", false, &[]).len(), 50);
    }

    #[test]
    fn spans_are_utf16() {
        let spans = |q: &str, t: &str| Query::new(q).spans(t, &mut Scratch::default());
        assert_eq!(spans("gu", "docs/guide.md"), [[5, 7]]);
        // `É` is one unit; unaccented letters match accented ones.
        assert_eq!(spans("ete", "Été.md"), [[0, 3]]);
        assert_eq!(spans("md", "Été.md"), [[4, 6]]);
        // The emoji is two units.
        assert_eq!(spans("md", "🎉.md"), [[3, 5]]);
        assert_eq!(spans("🎉", "a🎉b.md"), [[1, 3]]);
        assert_eq!(spans("ab", "a🎉b.md"), [[0, 1], [3, 4]]);
    }
}
