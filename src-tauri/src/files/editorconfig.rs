//! `.editorconfig` (EDITOR_SPEC §5.4): the properties that apply to a file,
//! from its folder up to a `root = true` file (nearest wins), through the
//! `ec4rs` crate (spec-compliant globs and precedence).
//!
//! Indentation and the on-save options go to the editor, which ranks them
//! above its own detection and the settings; line endings and charset only
//! matter for a file that doesn't exist yet (`apply_to_new`).

use crate::document::{Document, Eol};
use ec4rs::property::{
    Charset, EndOfLine, FinalNewline, IndentSize, IndentStyle, TabWidth, TrimTrailingWs,
};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorConfig {
    /// `indent_style = tab` → `false`, `space` → `true`.
    pub insert_spaces: Option<bool>,
    /// `indent_size` (or `tab_width` when it says `tab`).
    pub indent_size: Option<u32>,
    pub tab_width: Option<u32>,
    pub trim_trailing_whitespace: Option<bool>,
    pub insert_final_newline: Option<bool>,
    /// `lf` / `crlf` (`cr` is ignored).
    #[serde(skip)]
    pub end_of_line: Option<Eol>,
    /// `encoding_rs` name and BOM.
    #[serde(skip)]
    pub charset: Option<(&'static str, bool)>,
}

/// Sizes outside 1–16 are ignored (`ec4rs` accepts 0).
fn size(n: usize) -> Option<u32> {
    (1..=16).contains(&n).then_some(n as u32)
}

/// The properties for `path`; none when no `.editorconfig` applies or one
/// can't be read (never an error: it is a hint).
pub fn lookup(path: &Path) -> EditorConfig {
    let Ok(props) = ec4rs::properties_of(path) else {
        return EditorConfig::default();
    };
    let tab_width = props
        .get::<TabWidth>()
        .ok()
        .and_then(|TabWidth::Value(n)| size(n));
    let indent_size = match props.get::<IndentSize>() {
        Ok(IndentSize::Value(n)) => size(n),
        Ok(IndentSize::UseTabWidth) => tab_width,
        Err(_) => None,
    };
    EditorConfig {
        insert_spaces: props
            .get::<IndentStyle>()
            .ok()
            .map(|s| s == IndentStyle::Spaces),
        indent_size,
        tab_width,
        trim_trailing_whitespace: props
            .get::<TrimTrailingWs>()
            .ok()
            .map(|TrimTrailingWs::Value(b)| b),
        insert_final_newline: props
            .get::<FinalNewline>()
            .ok()
            .map(|FinalNewline::Value(b)| b),
        end_of_line: match props.get::<EndOfLine>() {
            Ok(EndOfLine::Lf) => Some(Eol::Lf),
            Ok(EndOfLine::CrLf) => Some(Eol::Crlf),
            _ => None,
        },
        charset: props.get::<Charset>().ok().map(|c| match c {
            Charset::Utf8 => ("UTF-8", false),
            Charset::Utf8Bom => ("UTF-8", true),
            Charset::Latin1 => ("windows-1252", false),
            Charset::Utf16Le => ("UTF-16LE", true),
            Charset::Utf16Be => ("UTF-16BE", true),
        }),
    }
}

/// Line endings and charset of a file created by its first save.
pub fn apply_to_new(doc: &mut Document, ec: &EditorConfig) {
    if doc.exists {
        return;
    }
    if let Some(eol) = ec.end_of_line {
        doc.eol = eol;
    }
    if let Some((encoding, bom)) = ec.charset {
        doc.encoding = encoding.into();
        doc.bom = bom;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn write(dir: &Path, rel: &str, text: &str) {
        let p = dir.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }

    #[test]
    fn nothing_applies() {
        let d = tempfile::tempdir().unwrap();
        write(
            d.path(),
            ".editorconfig",
            "root = true\n[*.rs]\nindent_size = 4\n",
        );
        assert_eq!(lookup(&d.path().join("a.md")), EditorConfig::default());
    }

    #[test]
    fn sections_and_globs() {
        let d = tempfile::tempdir().unwrap();
        write(
            d.path(),
            ".editorconfig",
            "root = true\n\n[*]\nindent_style = space\nindent_size = 2\nend_of_line = crlf\n\
             trim_trailing_whitespace = true\n\n[*.md]\nindent_size = 4\ninsert_final_newline = false\n\
             trim_trailing_whitespace = false\n\n[docs/**.{md,txt}]\nindent_style = tab\ntab_width = 8\nindent_size = tab\n",
        );
        let a = lookup(&d.path().join("a.md"));
        assert_eq!(a.insert_spaces, Some(true));
        assert_eq!(a.indent_size, Some(4));
        assert_eq!(a.trim_trailing_whitespace, Some(false));
        assert_eq!(a.insert_final_newline, Some(false));
        assert_eq!(a.end_of_line, Some(Eol::Crlf));
        let b = lookup(&d.path().join("docs/x/b.md"));
        assert_eq!(b.insert_spaces, Some(false));
        assert_eq!((b.indent_size, b.tab_width), (Some(8), Some(8)));
        let c = lookup(&d.path().join("c.txt"));
        assert_eq!(
            (c.indent_size, c.trim_trailing_whitespace),
            (Some(2), Some(true))
        );
    }

    #[test]
    fn nearest_wins_and_root_stops() {
        let d = tempfile::tempdir().unwrap();
        // Above the root: never read.
        write(d.path(), ".editorconfig", "[*]\ncharset = latin1\n");
        write(
            d.path(),
            "p/.editorconfig",
            "root = true\n[*]\nindent_size = 2\ncharset = utf-8\n",
        );
        write(d.path(), "p/sub/.editorconfig", "[*.md]\nindent_size = 3\n");
        let e = lookup(&d.path().join("p/sub/f.md"));
        assert_eq!(e.indent_size, Some(3));
        assert_eq!(e.charset, Some(("UTF-8", false)));
        assert_eq!(lookup(&d.path().join("p/f.md")).indent_size, Some(2));
    }

    #[test]
    fn bad_values_are_ignored() {
        let d = tempfile::tempdir().unwrap();
        write(
            d.path(),
            ".editorconfig",
            "root = true\n[*]\nindent_size = 0\nindent_style = wide\nend_of_line = cr\n",
        );
        assert_eq!(lookup(&d.path().join("f.md")), EditorConfig::default());
    }

    #[test]
    fn new_files_take_line_endings_and_charset() {
        let d = tempfile::tempdir().unwrap();
        write(
            d.path(),
            ".editorconfig",
            "root = true\n[*]\nend_of_line = crlf\ncharset = utf-8-bom\n",
        );
        let path = d.path().join("new.md");
        let ec = lookup(&path);
        let mut doc = Document::load(&path, None);
        assert!(!doc.exists);
        apply_to_new(&mut doc, &ec);
        assert_eq!((doc.eol, doc.bom), (Eol::Crlf, true));
        write(d.path(), "old.md", "x\n");
        let mut old = Document::load(&d.path().join("old.md"), None);
        apply_to_new(&mut old, &ec);
        assert_eq!((old.eol, old.bom), (Eol::Lf, false));
    }
}
