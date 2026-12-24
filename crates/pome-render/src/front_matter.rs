//! Front matter (EDITOR_SPEC §7, §8.1 step 2): a leading YAML (`---`) or TOML
//! (`+++`) block is cut off before comrak sees the text, and parsed on its own.
//! The number of lines it occupied is kept so source positions stay right.

use crate::front_matter_comments::comments;
use crate::{FrontMatter, FrontMatterFormat};
use serde_json::{Map, Value};

/// Splits `text` into its front matter (if any) and the markdown body.
pub(crate) fn split(text: &str) -> (Option<FrontMatter>, &str) {
    let text_no_bom = text.strip_prefix('\u{feff}').unwrap_or(text);
    let (first, mut rest) = next_line(text_no_bom);
    let format = match first.trim_end() {
        "---" => FrontMatterFormat::Yaml,
        "+++" => FrontMatterFormat::Toml,
        _ => return (None, text),
    };

    let body_start = rest;
    let mut lines = 1u32;
    while !rest.is_empty() {
        let (line, after) = next_line(rest);
        lines += 1;
        let closing = match format {
            FrontMatterFormat::Yaml => matches!(line.trim_end(), "---" | "..."),
            FrontMatterFormat::Toml => line.trim_end() == "+++",
        };
        if closing {
            let raw_len = body_start.len() - rest.len();
            let raw = &body_start[..raw_len];
            let (data, error) = parse(format, raw);
            let fm = FrontMatter {
                format,
                raw: raw.to_owned(),
                line_count: lines,
                data,
                error,
            };
            return (Some(fm), after);
        }
        rest = after;
    }
    // No closing delimiter: not front matter, the whole text is markdown.
    (None, text)
}

/// Returns the first line (without its terminator) and the text after it.
fn next_line(s: &str) -> (&str, &str) {
    match s.find('\n') {
        Some(i) => (s[..i].strip_suffix('\r').unwrap_or(&s[..i]), &s[i + 1..]),
        None => (s, ""),
    }
}

pub(crate) fn parse(format: FrontMatterFormat, raw: &str) -> (Option<Value>, Option<String>) {
    let parsed = match format {
        FrontMatterFormat::Yaml => {
            if raw.trim().is_empty() {
                Ok(Value::Object(Map::new()))
            } else {
                yaml_serde::from_str::<yaml_serde::Value>(raw)
                    .map(yaml_to_json)
                    .map_err(|e| e.to_string())
            }
        }
        FrontMatterFormat::Toml => toml::from_str::<toml::Table>(raw)
            .map(|t| toml_to_json(toml::Value::Table(t)))
            .map_err(|e| e.to_string().trim_end().to_owned()),
    };
    match parsed {
        Ok(v @ Value::Object(_)) => (Some(v), None),
        Ok(Value::Null) => (Some(Value::Object(Map::new())), None),
        Ok(_) => (
            None,
            Some("front matter is not a key / value map".to_owned()),
        ),
        Err(e) => (None, Some(e)),
    }
}

/// The front matter as the first top-level block of the render (EDITOR_SPEC
/// §7): a collapsed `<details class="front-matter">` with a key / value table
/// (keys in source order, nested values as inline code), or the raw text in
/// `<pre class="front-matter-raw">` when it doesn't parse. A comment ending a
/// top-level key's line follows its value. Preceded by a
/// position marker spanning its source lines, delimiters included.
pub(crate) fn to_html(fm: &FrontMatter, marker: &str) -> String {
    use std::fmt::Write;
    let mut out = String::with_capacity(fm.raw.len() * 2 + 128);
    let _ = write!(out, "<!--{marker}1-{}-->", fm.line_count);
    let Some(Value::Object(map)) = &fm.data else {
        let delim = match fm.format {
            FrontMatterFormat::Yaml => "---",
            FrontMatterFormat::Toml => "+++",
        };
        out.push_str("<pre class=\"front-matter-raw\"><code>");
        escape(&mut out, delim);
        out.push('\n');
        escape(&mut out, &fm.raw);
        escape(&mut out, delim);
        out.push_str("</code></pre>\n");
        return out;
    };
    let summary = match map.get("title") {
        Some(Value::String(s)) if !s.trim().is_empty() => s.as_str(),
        _ => "Front matter",
    };
    out.push_str("<details class=\"front-matter\"><summary>");
    escape(&mut out, summary);
    out.push_str("</summary>");
    if !map.is_empty() {
        let comments = comments(fm, map);
        out.push_str("\n<table>\n<tbody>\n");
        for (k, v) in map {
            out.push_str("<tr><th>");
            escape(&mut out, k);
            out.push_str("</th><td>");
            match v {
                Value::Null => {}
                Value::String(s) => escape(&mut out, s),
                Value::Bool(_) | Value::Number(_) => escape(&mut out, &v.to_string()),
                Value::Array(_) | Value::Object(_) => {
                    out.push_str("<code>");
                    escape(&mut out, &v.to_string());
                    out.push_str("</code>");
                }
            }
            if let Some(comment) = comments.get(k.as_str()) {
                if !v.is_null() {
                    out.push(' ');
                }
                out.push_str("<span class=\"front-matter-comment\">");
                escape(&mut out, comment);
                out.push_str("</span>");
            }
            out.push_str("</td></tr>\n");
        }
        out.push_str("</tbody>\n</table>\n");
    }
    out.push_str("</details>\n");
    out
}

fn escape(out: &mut String, s: &str) {
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(c),
        }
    }
}

fn yaml_to_json(v: yaml_serde::Value) -> Value {
    use yaml_serde::Value as Y;
    match v {
        Y::Null => Value::Null,
        Y::Bool(b) => Value::Bool(b),
        Y::Number(n) => {
            if let Some(i) = n.as_i64() {
                Value::from(i)
            } else if let Some(u) = n.as_u64() {
                Value::from(u)
            } else {
                n.as_f64()
                    .and_then(serde_json::Number::from_f64)
                    .map_or_else(|| Value::String(n.to_string()), Value::Number)
            }
        }
        Y::String(s) => Value::String(s),
        Y::Sequence(seq) => Value::Array(seq.into_iter().map(yaml_to_json).collect()),
        Y::Mapping(map) => Value::Object(
            map.into_iter()
                .map(|(k, v)| (yaml_key(k), yaml_to_json(v)))
                .collect(),
        ),
        Y::Tagged(t) => yaml_to_json(t.value),
    }
}

fn yaml_key(k: yaml_serde::Value) -> String {
    match yaml_to_json(k) {
        Value::String(s) => s,
        Value::Null => "null".to_owned(),
        other => other.to_string(),
    }
}

fn toml_to_json(v: toml::Value) -> Value {
    use toml::Value as T;
    match v {
        T::String(s) => Value::String(s),
        T::Integer(i) => Value::from(i),
        T::Float(f) => serde_json::Number::from_f64(f)
            .map_or_else(|| Value::String(f.to_string()), Value::Number),
        T::Boolean(b) => Value::Bool(b),
        T::Datetime(d) => Value::String(d.to_string()),
        T::Array(a) => Value::Array(a.into_iter().map(toml_to_json).collect()),
        T::Table(t) => Value::Object(t.into_iter().map(|(k, v)| (k, toml_to_json(v))).collect()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn yaml_block_is_cut_and_parsed() {
        let (fm, body) = split("---\ntitle: Hi\ntags: [a, b]\n---\n# Body\n");
        let fm = fm.unwrap();
        assert_eq!(fm.format, FrontMatterFormat::Yaml);
        assert_eq!(fm.line_count, 4);
        assert_eq!(fm.raw, "title: Hi\ntags: [a, b]\n");
        assert_eq!(fm.data, Some(json!({"title": "Hi", "tags": ["a", "b"]})));
        assert_eq!(fm.error, None);
        assert_eq!(body, "# Body\n");
    }

    #[test]
    fn yaml_keeps_key_order() {
        let (fm, _) = split("---\nz: 1\na: 2\nm: 3\n---\n");
        let data = fm.unwrap().data.unwrap();
        let keys: Vec<_> = data.as_object().unwrap().keys().cloned().collect();
        assert_eq!(keys, ["z", "a", "m"]);
    }

    #[test]
    fn toml_block_with_crlf() {
        let (fm, body) = split("+++\r\ntitle = \"T\"\r\n[a]\r\nb = 1\r\n+++\r\ntext");
        let fm = fm.unwrap();
        assert_eq!(fm.format, FrontMatterFormat::Toml);
        assert_eq!(fm.line_count, 5);
        assert_eq!(fm.data, Some(json!({"title": "T", "a": {"b": 1}})));
        let keys: Vec<_> = fm
            .data
            .unwrap()
            .as_object()
            .unwrap()
            .keys()
            .cloned()
            .collect();
        assert_eq!(keys, ["title", "a"]);
        assert_eq!(body, "text");
    }

    #[test]
    fn invalid_yaml_reports_error() {
        let (fm, body) = split("---\ntitle: [unclosed\n---\nx\n");
        let fm = fm.unwrap();
        assert_eq!(fm.data, None);
        assert!(fm.error.is_some());
        assert_eq!(body, "x\n");
    }

    #[test]
    fn scalar_yaml_is_an_error() {
        let (fm, _) = split("---\njust text\n---\n");
        assert!(fm.unwrap().error.is_some());
    }

    #[test]
    fn empty_block_is_an_empty_map() {
        let (fm, body) = split("---\n---\nbody");
        let fm = fm.unwrap();
        assert_eq!(fm.data, Some(json!({})));
        assert_eq!(fm.line_count, 2);
        assert_eq!(body, "body");
    }

    #[test]
    fn html_table_in_source_order() {
        let (fm, _) = split("---\nz: 1\ntitle: <T>\nn:\ntags: [a, b]\nm: {k: v}\n---\n");
        let h = to_html(&fm.unwrap(), "M:");
        assert!(
            h.starts_with(
                "<!--M:1-7--><details class=\"front-matter\"><summary>&lt;T&gt;</summary>"
            ),
            "{h}"
        );
        let rows: Vec<_> = h.lines().filter(|l| l.starts_with("<tr>")).collect();
        assert_eq!(
            rows,
            [
                "<tr><th>z</th><td>1</td></tr>",
                "<tr><th>title</th><td>&lt;T&gt;</td></tr>",
                "<tr><th>n</th><td></td></tr>",
                "<tr><th>tags</th><td><code>[&quot;a&quot;,&quot;b&quot;]</code></td></tr>",
                "<tr><th>m</th><td><code>{&quot;k&quot;:&quot;v&quot;}</code></td></tr>",
            ]
        );
        assert!(!h.contains(" open"), "collapsed by default: {h}");
    }

    #[test]
    fn html_raw_block_when_invalid() {
        let (fm, _) = split("+++\nbad = = 1\n+++\n");
        let h = to_html(&fm.unwrap(), "M:");
        assert_eq!(
            h,
            "<!--M:1-3--><pre class=\"front-matter-raw\"><code>+++\nbad = = 1\n+++</code></pre>\n"
        );
    }

    #[test]
    fn html_summary_defaults_and_empty_map() {
        let (fm, _) = split("---\n---\n");
        assert_eq!(
            to_html(&fm.unwrap(), "M:"),
            "<!--M:1-2--><details class=\"front-matter\"><summary>Front matter</summary></details>\n"
        );
    }

    #[test]
    fn unclosed_or_absent_block_is_markdown() {
        assert!(split("---\ntitle: x\n").0.is_none());
        assert!(split("# Title\n---\n").0.is_none());
        assert!(split("").0.is_none());
        assert!(split("----\nx\n----\n").0.is_none());
    }
}
