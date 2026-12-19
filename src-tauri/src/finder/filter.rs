//! What the finder lists (FINDER_SPEC §5): one set of rules, built from the
//! `finder.*` settings, and one walker applying them. The index, the folder
//! listings and the watcher all go through it, so they can't disagree.

use super::paths::to_abs;
use super::tracked::Tracked;
use crate::settings::Parsed;
use ignore::{DirEntry, Walk, WalkBuilder};
use std::path::Path;
use std::sync::Arc;

/// Markdown: always listed (§2).
const MARKDOWN: &[&str] = &["md", "markdown", "mdown", "mkd"];
/// Text types that open in pome even when they aren't listed (§2).
const TEXT: &[&str] = &["txt", "mdx"];
/// Formats an extra extension can list but that never open as text (§10).
const BINARY: &[&str] = &[
    // Images
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "icns", "tif", "tiff", "heic", "heif",
    "avif", "svg", "psd", // Documents
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "pages", "numbers",
    "key", "epub", // Archives
    "zip", "gz", "tgz", "bz2", "xz", "zst", "7z", "rar", "tar", "jar", "dmg", "iso",
    // Media
    "mp3", "wav", "flac", "m4a", "aac", "ogg", "opus", "mp4", "m4v", "mov", "avi", "mkv", "webm",
];
/// pome's own ignore file: as `.ignore`, but read by pome alone, and it wins
/// over `.ignore` and `.gitignore` (§5).
pub const POME_IGNORE: &str = ".pomeignore";
/// Generated folders `.gitignore` usually keeps out: skipped by name once
/// `.gitignore` is no longer followed.
const GENERATED: &[&str] = &[
    "__pycache__",
    "venv",
    "site-packages",
    "target",
    "dist",
    "build",
];

/// The extension of a name; `None` for `.md` alone (a dot file).
fn extension(name: &str) -> Option<&str> {
    name.rsplit_once('.')
        .filter(|(stem, _)| !stem.is_empty())
        .map(|(_, ext)| ext)
}

fn among(list: &[&str], ext: &str) -> bool {
    list.iter().any(|e| e.eq_ignore_ascii_case(ext))
}

/// The `finder.*` settings (§10).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Rules {
    pub show_gitignored: bool,
    pub tracked_dot_folders: bool,
    pub show_dot_files: bool,
    /// Lower case, no duplicates.
    extra: Vec<String>,
}

impl Rules {
    pub fn new(show_gitignored: bool, tracked_dot_folders: bool, extra: &[String]) -> Self {
        let mut extra: Vec<String> = extra.iter().map(|e| e.to_lowercase()).collect();
        extra.sort();
        extra.dedup();
        Rules {
            show_gitignored,
            tracked_dot_folders,
            show_dot_files: false,
            extra,
        }
    }

    /// The same rules, dot files listed or not (`finder.showDotFiles`).
    pub fn with_dot_files(self, show_dot_files: bool) -> Self {
        Rules {
            show_dot_files,
            ..self
        }
    }

    pub fn from_settings(s: &Parsed) -> Self {
        Self::new(
            s.bool("finder.showGitignored"),
            s.bool("finder.showTrackedDotFolders"),
            &s.texts("finder.extraExtensions"),
        )
        .with_dot_files(s.bool("finder.showDotFiles"))
    }

    fn is_extra(&self, ext: &str) -> bool {
        !self.extra.is_empty() && self.extra.contains(&ext.to_lowercase())
    }

    /// A file listed without "All files" (§2).
    pub fn is_listed(&self, name: &str) -> bool {
        extension(name).is_some_and(|e| among(MARKDOWN, e) || self.is_extra(e))
    }

    /// A file that opens in pome (§2); the others go to the default app.
    pub fn is_text(&self, name: &str) -> bool {
        extension(name).is_some_and(|e| {
            among(MARKDOWN, e) || among(TEXT, e) || (self.is_extra(e) && !among(BINARY, e))
        })
    }

    /// A folder never entered, whatever the ignore files say.
    pub fn is_skipped_dir(&self, name: &str) -> bool {
        name == "node_modules" || (self.show_gitignored && GENERATED.contains(&name))
    }
}

/// The rules at work on one root: `tracked` remembers what git answered.
#[derive(Default)]
pub struct Filter {
    pub rules: Rules,
    pub tracked: Arc<Tracked>,
}

impl Filter {
    pub fn new(rules: Rules) -> Self {
        Filter {
            rules,
            tracked: Arc::default(),
        }
    }

    /// Walks what the rules let through below `dir` (relative), at most
    /// `depth` levels down. The walk always starts at `root` and goes straight
    /// to `dir`, so the ignore files on the way, symlink loops and hidden
    /// parents count as in a full walk: a `dir` the rules hide yields nothing.
    /// Use [`below`] on the entries.
    pub fn walk(&self, root: &Path, dir: &str, depth: Option<usize>) -> Walk {
        let target = to_abs(root, dir);
        let level = if dir.is_empty() {
            0
        } else {
            dir.split('/').count()
        };
        let git = !self.rules.show_gitignored;
        let tracked = self
            .rules
            .tracked_dot_folders
            .then(|| Arc::clone(&self.tracked));
        let rules = self.rules.clone();
        // With tracked dot folders or dot files, the filter below decides.
        let hidden = tracked.is_none() && !rules.show_dot_files;
        WalkBuilder::new(root)
            .hidden(hidden)
            .git_ignore(git)
            .git_global(git)
            .git_exclude(git)
            .ignore(true)
            .add_custom_ignore_filename(POME_IGNORE)
            // `.gitignore` also outside a git repository (a plain folder).
            .require_git(false)
            .parents(true)
            .follow_links(true)
            .max_depth(depth.map(|d| level + d))
            .sort_by_file_name(|a, b| a.cmp(b))
            .filter_entry(move |e| {
                if e.depth() == 0 {
                    return true;
                }
                // On the way to `target`, or below it.
                let path = e.path();
                if e.depth() <= level && !target.starts_with(path) {
                    return false;
                }
                let is_dir = is_dir(e);
                // Non-UTF-8 names are dropped by the callers.
                let Some(name) = e.file_name().to_str() else {
                    return true;
                };
                if is_dir && rules.is_skipped_dir(name) {
                    return false;
                }
                if hidden || !name.starts_with('.') {
                    return true;
                }
                if is_dir {
                    tracked.as_ref().is_some_and(|t| t.is_tracked_dot_dir(path))
                } else {
                    rules.show_dot_files
                }
            })
            .build()
    }
}

/// The entry is a folder, or a link to one.
pub fn is_dir(e: &DirEntry) -> bool {
    e.file_type().is_some_and(|t| t.is_dir())
}

/// The entry is inside `dir`, not `dir` itself or a folder leading to it.
pub fn below(e: &DirEntry, dir: &str) -> bool {
    let level = if dir.is_empty() {
        0
    } else {
        dir.split('/').count()
    };
    e.depth() > level
}

#[cfg(test)]
mod tests {
    use super::*;

    fn extra(list: &[&str]) -> Rules {
        let list: Vec<String> = list.iter().map(|s| (*s).to_owned()).collect();
        Rules::new(false, false, &list)
    }

    #[test]
    fn listed_and_text_types() {
        let r = Rules::default();
        for p in ["a.md", "A.MD", "x.markdown", "x.mdown", "x.mkd", "a.b.md"] {
            assert!(r.is_listed(p) && r.is_text(p), "{p}");
        }
        for p in ["a.png", "md", ".md", "a.md.png", "x.rs"] {
            assert!(!r.is_listed(p) && !r.is_text(p), "{p}");
        }
        // Opened as text, not listed.
        for p in ["notes.txt", "x.mdx"] {
            assert!(!r.is_listed(p) && r.is_text(p), "{p}");
        }
    }

    #[test]
    fn extra_extensions() {
        let r = extra(&["TXT", "txt", "rs", "png"]);
        assert_eq!(r, extra(&["png", "rs", "txt"]));
        assert!(r.is_listed("a.Txt") && r.is_listed("main.rs") && r.is_listed("a.PNG"));
        assert!(r.is_text("main.rs"));
        assert!(!r.is_text("a.PNG"), "an image opens in the default app");
        assert!(!r.is_listed("x.mdx"));
    }

    #[test]
    fn generated_folders_are_skipped_without_gitignore() {
        let on = Rules::new(true, false, &[]);
        for d in GENERATED {
            assert!(on.is_skipped_dir(d) && !Rules::default().is_skipped_dir(d));
        }
        assert!(on.is_skipped_dir("node_modules"));
        assert!(Rules::default().is_skipped_dir("node_modules"));
        assert!(!on.is_skipped_dir("builds"));
    }
}
