//! Comments of a front matter's top-level keys (EDITOR_SPEC §7), shown after
//! the values. The parsers drop comments, so the raw lines are scanned beside
//! them, and the parser has the last word: the front matter without the
//! comments found must hold the same data, else none is shown.

use crate::front_matter::parse;
use crate::{FrontMatter, FrontMatterFormat};
use serde_json::{Map, Value};
use std::collections::HashMap;

/// The comments (with their `#`) ending the line of a top-level key, by key.
pub(crate) fn comments<'a>(
    fm: &'a FrontMatter,
    map: &Map<String, Value>,
) -> HashMap<&'a str, &'a str> {
    if !fm.raw.contains('#') {
        return HashMap::new();
    }
    let toml = fm.format == FrontMatterFormat::Toml;
    let mut found: HashMap<&str, Option<&str>> = HashMap::new();
    let mut without = String::with_capacity(fm.raw.len());
    let mut in_table = false;
    for line in fm.raw.split_terminator('\n') {
        let line = line.strip_suffix('\r').unwrap_or(line);
        // TOML: past the first `[table]`, keys aren't top-level ones.
        in_table |= toml && line.trim_start().starts_with('[');
        let mut kept = line;
        if !in_table
            && let Some((key, value)) = split_key(line, toml)
            && map.contains_key(key)
        {
            let at = comment_start(value, toml);
            if let Some(at) = at {
                kept = &line[..line.len() - value.len() + at];
            }
            // Two lines for one key: one of them isn't a top-level key.
            found
                .entry(key)
                .and_modify(|c| *c = None)
                .or_insert(at.map(|at| value[at..].trim_end()));
        }
        without.push_str(kept);
        without.push('\n');
    }
    let found: HashMap<_, _> = found
        .into_iter()
        .filter_map(|(key, comment)| Some((key, comment?)))
        .collect();
    if found.is_empty() || parse(fm.format, &without).0 != fm.data {
        return HashMap::new();
    }
    found
}

/// A line's key and what follows its `:` / `=`, when it can be a top-level key:
/// plain, or quoted without escapes. YAML: at the start of the line.
fn split_key(line: &str, toml: bool) -> Option<(&str, &str)> {
    let line = if toml { line.trim_start() } else { line };
    let sep = if toml { '=' } else { ':' };
    if let Some(quote) = line.chars().next().filter(|c| matches!(c, '"' | '\'')) {
        let (key, rest) = line[1..].split_once(quote)?;
        let value = rest.trim_start().strip_prefix(sep)?;
        return (!key.contains('\\')).then_some((key, value));
    }
    let end = line
        .match_indices(sep)
        .map(|(i, _)| i)
        .find(|i| toml || matches!(line.as_bytes().get(i + 1), None | Some(b' ' | b'\t')))?;
    let key = line[..end].trim_end();
    // TOML's `a.b = 1` is the key `b` of `a`.
    (!(toml && key.contains('.'))).then_some((key, &line[end + 1..]))
}

/// Where the comment ending a key's line starts in `value`, or `None`: no
/// comment, or a string, list or map still open at the end of the line.
fn comment_start(value: &str, toml: bool) -> Option<usize> {
    let b = value.as_bytes();
    let mut depth = 0u32;
    // At the start of a value: after it, YAML quotes and brackets are plain text.
    let mut start = true;
    let mut i = 0;
    while let Some(&c) = b.get(i) {
        match c {
            b' ' | b'\t' => {}
            // YAML wants a space before the `#`, TOML doesn't.
            b'#' if toml || (i > 0 && matches!(b[i - 1], b' ' | b'\t')) => {
                return (depth == 0).then_some(i);
            }
            b'"' | b'\'' if toml || start => {
                i = string_end(b, i, toml)?;
                start = false;
                continue;
            }
            b'[' | b'{' if toml || start || depth > 0 => {
                depth += 1;
                start = true;
            }
            b']' | b'}' if depth > 0 => {
                depth -= 1;
                start = false;
            }
            b',' | b':' if depth > 0 => start = true,
            // A YAML anchor or tag: the value comes after it.
            b'&' | b'!' if !toml && start => {
                while b.get(i + 1).is_some_and(|c| !matches!(c, b' ' | b'\t')) {
                    i += 1;
                }
            }
            _ => start = false,
        }
        i += 1;
    }
    None
}

/// The end (past the closing quote) of the string opening at `b[at]`, or `None`
/// when it isn't closed.
fn string_end(b: &[u8], at: usize, toml: bool) -> Option<usize> {
    let q = b[at];
    let triple = [q; 3];
    let long = toml && b[at..].starts_with(&triple);
    let mut i = at + if long { 3 } else { 1 };
    while let Some(&c) = b.get(i) {
        if c == b'\\' && q == b'"' {
            i += 2;
        } else if c != q {
            i += 1;
        } else if long {
            if b[i..].starts_with(&triple) {
                // Up to two quotes may come right before the closing ones.
                let extra = b[i + 3..].iter().take(2).take_while(|c| **c == q).count();
                return Some(i + 3 + extra);
            }
            i += 1;
        } else if !toml && q == b'\'' && b.get(i + 1) == Some(&q) {
            // YAML's `''` in a single-quoted string.
            i += 2;
        } else {
            return Some(i + 1);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::front_matter::{split, to_html};
    use proptest::prelude::*;

    /// The comments found, in key order: `key=# comment`.
    fn found(delim: &str, raw: &str) -> Vec<String> {
        let text = format!("{delim}\n{raw}\n{delim}\n");
        let fm = split(&text).0.unwrap();
        let Some(Value::Object(map)) = &fm.data else {
            panic!("not a map: {:?}", fm.error);
        };
        let found = comments(&fm, map);
        map.keys()
            .filter_map(|k| Some(format!("{k}={}", found.get(k.as_str())?)))
            .collect()
    }
    fn yaml(raw: &str) -> Vec<String> {
        found("---", raw)
    }
    fn toml(raw: &str) -> Vec<String> {
        found("+++", raw)
    }
    const NONE: [&str; 0] = [];

    #[test]
    fn yaml_comments() {
        assert_eq!(
            yaml("status: draft # to review  \ncolor: #fff\nn: 1\t# tab"),
            ["status=# to review", "color=#fff", "n=# tab"]
        );
        // Not comments: no space before, inside a string.
        assert_eq!(yaml("a: x#y\nb: \"a # b\"\nc: 'it''s # b'"), NONE);
        assert_eq!(yaml(r#"a: "x \" # y" # c"#), ["a=# c"]);
        assert_eq!(yaml("a: 'x '' # y' # c"), ["a=# c"]);
        // Quotes inside a plain value are text; the first ` #` starts the comment.
        assert_eq!(yaml("a: it's # one # two"), ["a=# one # two"]);
        assert_eq!(yaml("a: x \"y # z\""), ["a=# z\""]);
        assert_eq!(yaml("a: [x, 'y # z', {k: \"#\"}] # c"), ["a=# c"]);
        assert_eq!(yaml("a: &id 'x # y' # c\nb: !t \"x # y\""), ["a=# c"]);
        assert_eq!(yaml("\"a b\": 1 # c\n'd': 2 # e"), ["a b=# c", "d=# e"]);
        assert_eq!(yaml("url: http://x.y/#z # c"), ["url=# c"]);
    }

    #[test]
    fn yaml_multi_line_values() {
        // The key's own line, never the lines of a nested value.
        assert_eq!(
            yaml("a: # who\n  b: 1 # in\nc: | # header\n  d: x # text\ne: >\n  # text\nf: 1 # f"),
            ["a=# who", "c=# header", "f=# f"]
        );
        // Still open at the end of the line.
        assert_eq!(yaml("a: [1, # one\n  2] # two\nb: 2 # b"), ["b=# b"]);
        assert_eq!(yaml("a: \"x # y\n  z # t\"\nb: 2 # b"), ["b=# b"]);
        assert_eq!(yaml("# a: 1 # x\na: 1"), NONE);
    }

    #[test]
    fn toml_comments() {
        assert_eq!(
            toml(
                r##"a = 1 # one
  b = 'x\' # two
c = "x \" # y"# three
"d e" = [1, '#'] # four"##
            ),
            ["a=# one", "b=# two", "c=# three", "d e=# four"]
        );
        assert_eq!(toml("a = 'x # y'\nb = \"#\""), NONE);
        assert_eq!(
            toml(
                r##"a = """x # y""""" # one
b = '''it's # y''' # two
c = '' # three"##
            ),
            ["a=# one", "b=# two", "c=# three"]
        );
        assert_eq!(toml("a = [ # x\n 1 ]\nb = 1 # b"), ["b=# b"]);
        // Tables and dotted keys.
        assert_eq!(toml("a = 1\n[t]\na = 2 # in t\nt = 3 # in t"), NONE);
        assert_eq!(toml("a.b = 1 # c"), NONE);
    }

    #[test]
    fn a_line_of_a_string_is_not_a_key() {
        let string = "a = \"\"\"\nb = 1 # x\n\"\"\"";
        assert_eq!(toml(&format!("{string}\nb = 2")), NONE);
        assert_eq!(toml(&format!("b = 2 # real\n{string}")), NONE);
        // Found first, and the only comment: the parser disagrees.
        assert_eq!(toml(&format!("{string}\n\"\\u0062\" = 2")), NONE);
    }

    #[test]
    fn comments_in_the_table() {
        let text = "---\r\na: x # <b> & \"c\"\r\ncolor: #fff\r\nt: [1] # l\r\n---\r\n";
        let h = to_html(&split(text).0.unwrap(), "M:");
        for cell in [
            r#"x <span class="front-matter-comment"># &lt;b&gt; &amp; &quot;c&quot;</span>"#,
            r#"<span class="front-matter-comment">#fff</span>"#,
            r#"<code>[1]</code> <span class="front-matter-comment"># l</span>"#,
        ] {
            assert!(h.contains(&format!("<td>{cell}</td>")), "{cell} not in {h}");
        }
    }

    proptest! {
        /// Never panics, and a comment is always the end of a source line.
        #[test]
        fn comments_come_from_the_source(
            raw in prop::collection::vec(
                prop::sample::select(vec![
                    "a", "b", ": ", " = ", "#", " # ", "\"", "'", "\"\"\"", "'''", "\\", "[", "]",
                    "{", "}", ",", "\n", "\r\n", "\r", "  ", "\t", "| ", "> ", "&", "!", "é", "1", "- ",
                ]),
                0..40,
            ),
            delim in prop::sample::select(vec!["---", "+++"]),
        ) {
            let text = format!("{delim}\n{}\n{delim}\n", raw.concat());
            if let Some(fm) = split(&text).0 {
                to_html(&fm, "M:");
                if let Some(Value::Object(map)) = &fm.data {
                    for c in comments(&fm, map).values() {
                        prop_assert!(c.starts_with('#'));
                        prop_assert!(fm.raw.split('\n').any(|l| l.trim_end().ends_with(c)));
                    }
                }
            }
        }
    }
}
