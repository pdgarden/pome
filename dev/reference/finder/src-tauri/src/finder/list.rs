//! Path mode's folder listings (spec §5.3), read from the file system (not
//! the index) so they are always current; visibility per §3.2–3.3.

use super::Entry;
use super::filter::{is_markdown, walk_builder};
use super::index::Index;
use super::paths::resolve_inside;
use nucleo_matcher::Matcher;
use nucleo_matcher::Utf32Str;
use nucleo_matcher::pattern::{CaseMatching, Normalization, Pattern};
use std::cmp::Ordering;
use std::fs;
use std::io::ErrorKind;

/// The visible entries of `dir` (normalized, relative), fuzzy-filtered on
/// their names by `filter`, sorted per §5.3.
pub fn list_dir(
    root: &std::path::Path,
    index: &Index,
    matcher: &mut Matcher,
    dir: &str,
    filter: &str,
    show_all: bool,
) -> Result<Vec<Entry>, String> {
    let abs = resolve_inside(root, dir)?;
    let shown = if dir.is_empty() { "/".to_owned() } else { format!("{dir}/") };
    let meta = fs::metadata(&abs).map_err(|e| match e.kind() {
        ErrorKind::NotFound => format!("No folder {shown}"),
        _ => format!("{shown}: {e}"),
    })?;
    if !meta.is_dir() {
        return Err(format!("{} is a file, not a folder", dir));
    }
    // The walker hides a read error; check it first (§15 permission denied).
    fs::read_dir(&abs).map_err(|e| match e.kind() {
        ErrorKind::PermissionDenied => format!("Permission denied: {shown}"),
        _ => format!("{shown}: {e}"),
    })?;
    let mut out = Vec::new();
    let mut builder = walk_builder(&abs);
    builder.max_depth(Some(1));
    for entry in builder.build() {
        let Ok(entry) = entry else { continue };
        if entry.depth() == 0 {
            continue;
        }
        let Some(ft) = entry.file_type() else { continue };
        if ft.is_symlink() {
            continue;
        }
        let Some(name) = entry.file_name().to_str() else {
            continue;
        };
        let path = if dir.is_empty() {
            name.to_owned()
        } else {
            format!("{dir}/{name}")
        };
        let is_dir = ft.is_dir();
        let md = !is_dir && is_markdown(name);
        if !show_all {
            // While indexing, folders can't be judged yet: all are shown.
            let hidden_dir = is_dir && !index.indexing && !index.has_markdown_below(&path);
            if hidden_dir || (!is_dir && !md) {
                continue;
            }
        }
        let md_count = (is_dir && !index.indexing).then(|| index.markdown_below(&path));
        out.push(Entry {
            path,
            name: name.to_owned(),
            is_dir,
            is_markdown: md,
            match_indices: Vec::new(),
            md_count,
        });
    }
    Ok(sort_and_filter(out, filter, matcher))
}

/// Folders first, then case-insensitive alphabetical order.
fn by_kind_then_name(a: &Entry, b: &Entry) -> Ordering {
    b.is_dir
        .cmp(&a.is_dir)
        .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        .then_with(|| a.name.cmp(&b.name))
}

/// Empty filter: [`by_kind_then_name`]. Otherwise only matching entries, by
/// score, then [`by_kind_then_name`] (§5.3).
pub fn sort_and_filter(mut entries: Vec<Entry>, filter: &str, matcher: &mut Matcher) -> Vec<Entry> {
    if filter.is_empty() {
        entries.sort_by(by_kind_then_name);
        return entries;
    }
    let pattern = Pattern::parse(filter, CaseMatching::Smart, Normalization::Smart);
    let mut buf = Vec::new();
    let mut scored: Vec<(u32, Entry)> = entries
        .into_iter()
        .filter_map(|mut e| {
            let mut idx = Vec::new();
            let score = pattern.indices(Utf32Str::new(&e.name, &mut buf), matcher, &mut idx)?;
            idx.sort_unstable();
            idx.dedup();
            e.match_indices = idx;
            Some((score, e))
        })
        .collect();
    scored.sort_by(|(sa, a), (sb, b)| sb.cmp(sa).then_with(|| by_kind_then_name(a, b)));
    scored.into_iter().map(|(_, e)| e).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::finder::index::{SharedIndex, build, read};
    use crate::finder::search::path_matcher;
    use crate::finder::testutil::touch;

    fn names(v: &[Entry]) -> Vec<String> {
        v.iter()
            .map(|e| format!("{}{}", e.name, if e.is_dir { "/" } else { "" }))
            .collect()
    }

    #[test]
    fn hides_folders_without_markdown_and_sorts() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        for f in [
            "b.md",
            "A.md",
            "zeta/x.md",
            "Alpha/deep/y.md",
            "images/a.png",
            "notes.txt",
            "photo.png",
            "ignored/z.md",
            "node_modules/p/README.md",
        ] {
            touch(&r, f);
        }
        std::fs::write(r.join(".ignore"), "ignored/\n").unwrap();
        let index = SharedIndex::default();
        build(&r, &index);
        let i = read(&index);
        let mut m = path_matcher();
        let got = list_dir(&r, &i, &mut m, "", "", false).unwrap();
        assert_eq!(names(&got), ["Alpha/", "zeta/", "A.md", "b.md", "notes.txt"]);
        let got = list_dir(&r, &i, &mut m, "", "", true).unwrap();
        assert_eq!(
            names(&got),
            ["Alpha/", "images/", "zeta/", "A.md", "b.md", "notes.txt", "photo.png"]
        );
        let got = list_dir(&r, &i, &mut m, "Alpha", "", false).unwrap();
        assert_eq!(got[0].path, "Alpha/deep");
        assert_eq!(got[0].md_count, Some(1));
        let got = list_dir(&r, &i, &mut m, "", "", true).unwrap();
        assert_eq!(got[1].name, "images");
        assert_eq!(got[1].md_count, Some(0));
        assert_eq!(got[3].md_count, None);
        assert_eq!(i.markdown_below(""), 5); // notes.txt counts (§3.1)
        // Filter: fuzzy on names, non-matching hidden, indices into the name.
        let got = list_dir(&r, &i, &mut m, "", "ze", false).unwrap();
        assert_eq!(names(&got), ["zeta/"]);
        assert_eq!(got[0].match_indices, [0, 1]);
        assert!(list_dir(&r, &i, &mut m, "missing", "", false).is_err());
        assert!(list_dir(&r, &i, &mut m, "..", "", false).is_err());
    }
}
