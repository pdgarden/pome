//! What the finder lists (spec §2, §3.2): the markdown extensions, and the
//! walker configuration shared by the index, the folder listings and the
//! watcher, so the three always agree on what is visible.

use super::tracked::is_tracked_dot_dir;
use ignore::WalkBuilder;
use std::path::Path;

/// Markdown extensions (§2), compared case-insensitively.
pub const MARKDOWN_EXTS: &[&str] = &["md", "markdown", "mdx", "txt"];

/// A markdown file, by the extension of the last segment of `path`
/// (a `/`-separated relative path or a bare name). `.md` alone is a hidden
/// file without an extension, not a markdown file.
pub fn is_markdown(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => {
            MARKDOWN_EXTS.iter().any(|e| e.eq_ignore_ascii_case(ext))
        }
        _ => false,
    }
}

/// Generated folders never entered (acceptance criterion 7). `.gitignore` is
/// not honoured (§3.2), so this list keeps the bulky, non-hidden ones out;
/// dot-prefixed ones (`.venv`, `.git`, …) are already skipped as hidden.
pub const SKIPPED_DIRS: &[&str] = &[
    "node_modules",
    "__pycache__",
    "venv",
    "site-packages",
    "target",
    "dist",
    "build",
];

/// A folder name from [`SKIPPED_DIRS`].
pub fn is_skipped_dir(name: &str) -> bool {
    SKIPPED_DIRS.contains(&name)
}

/// A dot-prefixed or skipped entry that stays out: everything dot-prefixed
/// except folders git tracks something below (§3.2).
fn is_hidden_entry(abs: &Path, name: &str, is_dir: bool) -> bool {
    if is_dir && is_skipped_dir(name) {
        return true;
    }
    name.starts_with('.') && !(is_dir && is_tracked_dot_dir(abs))
}

/// `rel` (under `root`) has a hidden or skipped segment. Every segment but
/// the last is a folder; a dot-prefixed last segment is visible only if it is
/// a tracked folder.
pub fn is_hidden(root: &Path, rel: &str) -> bool {
    let mut abs = root.to_path_buf();
    rel.split('/').filter(|s| !s.is_empty()).any(|s| {
        abs.push(s);
        is_skipped_dir(s) || (s.starts_with('.') && !is_tracked_dot_dir(&abs))
    })
}

/// The walker for `path` (§3.2): `.ignore` files respected (also in parent
/// folders), `.gitignore`, global git excludes and `.git/info/exclude`
/// deliberately not (gitignored notes, e.g. a `tmp/` scratch folder, should be
/// findable), dot-prefixed entries skipped except git-tracked folders,
/// symlinks not followed, [`SKIPPED_DIRS`] skipped.
pub fn walk_builder(path: &Path) -> WalkBuilder {
    let mut b = WalkBuilder::new(path);
    b.hidden(false)
        .git_ignore(false)
        .git_global(false)
        .git_exclude(false)
        .ignore(true)
        .require_git(false)
        .parents(true)
        .follow_links(false)
        .filter_entry(|e| {
            if e.depth() == 0 {
                return true;
            }
            let is_dir = e.file_type().is_some_and(|t| t.is_dir());
            // Non-UTF-8 names: kept, as before (the index skips them later).
            e.file_name()
                .to_str()
                .is_none_or(|n| !is_hidden_entry(e.path(), n, is_dir))
        });
    b
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::finder::testutil::touch;
    use crate::finder::tracked::testutil::git_track;

    #[test]
    fn markdown_extensions() {
        for p in ["a.md", "A.MD", "d/x.markdown", "x.mdx", "notes.txt", "a.b.md"] {
            assert!(is_markdown(p), "{p}");
        }
        for p in ["a.png", "md", ".md", "d.md/x", "x.mdown", "a.md.png"] {
            assert!(!is_markdown(p), "{p}");
        }
    }

    #[test]
    fn hidden_paths() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        touch(&r, ".github/workflows/ci.md");
        touch(&r, ".gitlab-ci.yml");
        git_track(&r, &[".github", ".gitlab-ci.yml"]);
        assert!(is_hidden(&r, ".git/HEAD"));
        assert!(is_hidden(&r, "a/.cache/x.md"));
        assert!(is_hidden(&r, ".venv/lib/x.md"));
        assert!(is_hidden(&r, ".gitlab-ci.yml")); // tracked, but a dot file
        assert!(is_hidden(&r, "web/node_modules/pkg/README.md"));
        assert!(is_hidden(&r, "pkg/__pycache__/x.txt"));
        assert!(is_hidden(&r, "venv/lib/site-packages/p/README.md"));
        assert!(is_hidden(&r, "src-tauri/target/doc/x.md"));
        assert!(!is_hidden(&r, ".github/workflows/ci.md"));
        assert!(!is_hidden(&r, ".github/new.md")); // untracked, in a tracked folder
        assert!(!is_hidden(&r, "tmp/plan/a.md"));
        assert!(!is_hidden(&r, "builds/a.md"));
        assert!(!is_hidden(&r, "notes/a.md"));
    }
}
