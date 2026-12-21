//! JSON with comments (`settings.json`, EDITOR_SPEC §11): `//` and `/* */`
//! comments and trailing commas, like VS Code. `strip` blanks them out
//! (same byte offsets, so `serde_json` errors point at the right line);
//! `set_key` changes one value in place, keeping the user's comments and
//! layout; `remove_key` takes one out the same way.

/// `text` with comments replaced by spaces (newlines kept) and trailing
/// commas before `}` / `]` replaced by a space.
pub fn strip(text: &str) -> String {
    strip_trailing_commas(strip_comments(text).into_bytes())
}

/// `text` with comments replaced by spaces (newlines kept).
fn strip_comments(text: &str) -> String {
    let b = text.as_bytes();
    let mut out = b.to_vec();
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'"' => i = string_end(b, i),
            b'/' if b.get(i + 1) == Some(&b'/') => {
                while i < b.len() && b[i] != b'\n' {
                    out[i] = b' ';
                    i += 1;
                }
            }
            b'/' if b.get(i + 1) == Some(&b'*') => {
                let end = text[i + 2..].find("*/").map_or(b.len(), |e| i + 2 + e + 2);
                for o in &mut out[i..end] {
                    if !matches!(*o, b'\n' | b'\r') {
                        *o = b' ';
                    }
                }
                i = end;
            }
            _ => i += 1,
        }
    }
    // Only ASCII bytes outside strings were replaced by spaces: still UTF-8.
    String::from_utf8(out).unwrap_or_default()
}

fn strip_trailing_commas(mut out: Vec<u8>) -> String {
    let mut i = 0;
    while i < out.len() {
        match out[i] {
            b'"' => i = string_end(&out, i),
            b',' => {
                let next = out[i + 1..].iter().find(|c| !c.is_ascii_whitespace());
                if matches!(next, Some(b'}' | b']')) {
                    out[i] = b' ';
                }
                i += 1;
            }
            _ => i += 1,
        }
    }
    // Only ASCII bytes outside strings were replaced by spaces: still UTF-8.
    String::from_utf8(out).unwrap_or_default()
}

/// Index just past the string starting at `start` (a `"`).
pub(crate) fn string_end(b: &[u8], start: usize) -> usize {
    let mut i = start + 1;
    while i < b.len() {
        match b[i] {
            b'\\' => i += 2,
            b'"' => return i + 1,
            _ => i += 1,
        }
    }
    b.len()
}

fn skip_ws(b: &[u8], mut i: usize) -> usize {
    while i < b.len() && b[i].is_ascii_whitespace() {
        i += 1;
    }
    i
}

/// Index just past the JSON value starting at `i`.
fn value_end(b: &[u8], i: usize) -> usize {
    match b.get(i) {
        Some(b'"') => string_end(b, i),
        Some(b'{' | b'[') => {
            let mut depth = 0usize;
            let mut j = i;
            while j < b.len() {
                match b[j] {
                    b'"' => {
                        j = string_end(b, j);
                        continue;
                    }
                    b'{' | b'[' => depth += 1,
                    b'}' | b']' => {
                        depth -= 1;
                        if depth == 0 {
                            return j + 1;
                        }
                    }
                    _ => {}
                }
                j += 1;
            }
            b.len()
        }
        _ => {
            let mut j = i;
            while j < b.len() && !matches!(b[j], b',' | b'}' | b']') && !b[j].is_ascii_whitespace()
            {
                j += 1;
            }
            j
        }
    }
}

/// A member of an object: where its key starts, its value starts and ends.
struct Member {
    name: String,
    key_start: usize,
    value_start: usize,
    value_end: usize,
}

/// The members of the object at `from` in `b` (`text` with comments blanked)
/// and the index of its opening `{`.
fn members(b: &[u8], stripped: &str, from: usize) -> Result<(usize, Vec<Member>), String> {
    let start = skip_ws(b, from);
    if b.get(start) != Some(&b'{') {
        return Err("settings.json is not a JSON object".into());
    }
    let mut i = skip_ws(b, start + 1);
    let mut out = Vec::new();
    loop {
        match b.get(i) {
            Some(b'}') => return Ok((start, out)),
            Some(b'"') => {
                let key_end = string_end(b, i);
                let name: String = serde_json::from_str(&stripped[i..key_end])
                    .map_err(|e| format!("settings.json: {e}"))?;
                let colon = skip_ws(b, key_end);
                if b.get(colon) != Some(&b':') {
                    return Err("settings.json: expected `:`".into());
                }
                let v = skip_ws(b, colon + 1);
                let v_end = value_end(b, v);
                out.push(Member {
                    name,
                    key_start: i,
                    value_start: v,
                    value_end: v_end,
                });
                i = skip_ws(b, v_end);
                if b.get(i) == Some(&b',') {
                    i = skip_ws(b, i + 1);
                }
            }
            _ => return Err("settings.json has a syntax error".into()),
        }
    }
}

/// What is left of the dotted `key` inside `m`, if `m` is an object on its path.
fn nested<'a>(b: &[u8], m: &Member, key: &'a str) -> Option<&'a str> {
    let rest = key.strip_prefix(m.name.as_str())?.strip_prefix('.')?;
    (b.get(m.value_start) == Some(&b'{')).then_some(rest)
}

/// The members holding the dotted `key`, in order: written flat
/// (`"preview.toc": …`) or nested (`"preview": { "toc": … }`).
fn find_members(
    b: &[u8],
    stripped: &str,
    list: Vec<Member>,
    key: &str,
    out: &mut Vec<Member>,
) -> Result<(), String> {
    for m in list {
        if m.name == key {
            out.push(m);
        } else if let Some(rest) = nested(b, &m, key) {
            let (_, inner) = members(b, stripped, m.value_start)?;
            find_members(b, stripped, inner, rest, out)?;
        }
    }
    Ok(())
}

/// Every place the dotted `key` is written, in order: the 1-based line of
/// the key and its value (JSON text, comments and trailing commas blanked).
pub fn occurrences(text: &str, key: &str) -> Result<Vec<(usize, String)>, String> {
    let stripped = strip_comments(text);
    let b = stripped.as_bytes();
    let (_, list) = members(b, &stripped, 0)?;
    let mut found = Vec::new();
    find_members(b, &stripped, list, key, &mut found)?;
    Ok(found
        .iter()
        .map(|m| {
            let line = b[..m.key_start].iter().filter(|c| **c == b'\n').count() + 1;
            (line, strip(&text[m.value_start..m.value_end]))
        })
        .collect())
}

/// `text` with the dotted `key` set to `value` (JSON text): its value is
/// replaced where it is, in a nested object too (everywhere if it is written
/// twice), or the member is added at the end of the root object. A blank file
/// (or only comments) gets the object. Fails if `text` isn't a JSON object.
pub fn set_key(text: &str, key: &str, value: &str) -> Result<String, String> {
    let stripped = strip_comments(text);
    let b = stripped.as_bytes();
    let member = format!("\"{}\": {value}", key.replace('"', "\\\""));
    if stripped.trim().is_empty() {
        let head = text.trim_end();
        let sep = if head.is_empty() { "" } else { "\n" };
        return Ok(format!("{head}{sep}{{\n  {member}\n}}\n"));
    }
    let (start, list) = members(b, &stripped, 0)?;
    let last_end = list.last().map(|m| m.value_end);
    let mut found = Vec::new();
    find_members(b, &stripped, list, key, &mut found)?;
    if !found.is_empty() {
        let mut out = text.to_string();
        for m in found.iter().rev() {
            out.replace_range(m.value_start..m.value_end, value);
        }
        return Ok(out);
    }
    let Some(end) = last_end else {
        let rest = &text[start + 1..];
        // A line break right after `{`: what follows keeps its indentation.
        let line = rest.split_inclusive('\n').next().unwrap_or_default();
        return Ok(if line.ends_with('\n') && line.trim().is_empty() {
            format!("{}\n  {member}{rest}", &text[..=start])
        } else {
            format!("{}\n  {member}\n{}", &text[..=start], rest.trim_start())
        });
    };
    let comma = skip_ws(b, end);
    let (from, trailing) = if b.get(comma) == Some(&b',') {
        (comma + 1, ",")
    } else {
        (end, "")
    };
    // A comment ending the last member's line stays with it.
    let line_end = text[from..].find('\n').map_or(text.len(), |i| from + i);
    let alone = b[from..line_end].iter().all(u8::is_ascii_whitespace)
        && !text[from..line_end].contains("/*");
    let at = if alone {
        from + text[from..line_end].trim_end().len()
    } else {
        from
    };
    let before = if trailing.is_empty() {
        format!("{},{}", &text[..end], &text[end..at])
    } else {
        text[..at].to_string()
    };
    Ok(format!("{before}\n  {member}{trailing}{}", &text[at..]))
}

/// `text` without the dotted `key` (unchanged if absent), wherever it is
/// written, flat or nested, keeping the other members' comments: a member
/// alone on its line takes the line with it (its trailing `//` comment
/// included); the last member takes the comma before it, so none dangles. A
/// nested object left with nothing in it, not even a comment, goes too.
/// Fails if `text` isn't a JSON object.
pub fn remove_key(text: &str, key: &str) -> Result<String, String> {
    let mut out = text.to_string();
    while let Some(next) = remove_first(&out, 0, key)? {
        out = next;
    }
    Ok(out)
}

/// `remove_key` for the first `key` of the object at `from`; `None` if absent.
fn remove_first(text: &str, from: usize, key: &str) -> Result<Option<String>, String> {
    let stripped = strip_comments(text);
    let b = stripped.as_bytes();
    let (_, list) = members(b, &stripped, from)?;
    for (k, m) in list.iter().enumerate() {
        if m.name == key {
            return Ok(Some(cut(text, b, &list, k)));
        }
        let Some(rest) = nested(b, m, key) else {
            continue;
        };
        let Some(out) = remove_first(text, m.value_start, rest)? else {
            continue;
        };
        // What was cut is inside the object: it still starts there.
        let inner = out[m.value_start..].strip_prefix('{');
        if !inner.is_some_and(|i| i.trim_start().starts_with('}')) {
            return Ok(Some(out));
        }
        let stripped = strip_comments(&out);
        let b = stripped.as_bytes();
        let (_, list) = members(b, &stripped, from)?;
        return Ok(Some(cut(&out, b, &list, k)));
    }
    Ok(None)
}

/// `text` without the member `k` of `list`; `b` = `text`, comments blanked.
fn cut(text: &str, b: &[u8], list: &[Member], k: usize) -> String {
    let m = &list[k];
    let (mut from, mut to) = (m.key_start, m.value_end);
    let after = skip_ws(b, to);
    let last = b.get(after) != Some(&b',');
    if !last {
        to = after + 1;
        // With its following blanks on the line (`, "b": 2, "c"` → `, "c"`).
        let tb = text.as_bytes();
        while matches!(tb.get(to), Some(b' ' | b'\t')) {
            to += 1;
        }
    }
    // Alone on its line: only blanks before it, only blanks or a line
    // comment after it (not the start of a block comment).
    let line_start = text[..from].rfind('\n').map_or(0, |i| i + 1);
    let line_end = text[to..].find('\n').map_or(text.len(), |i| to + i);
    let alone = b[line_start..from].iter().all(u8::is_ascii_whitespace)
        && b[to..line_end].iter().all(u8::is_ascii_whitespace)
        && !text[to..line_end].contains("/*");
    if alone && line_start > 0 {
        from = line_start;
        to = (line_end + 1).min(text.len());
    }
    // The last member: drop the comma after the one before it.
    let comma = if last && k > 0 {
        let c = skip_ws(b, list[k - 1].value_end);
        (b.get(c) == Some(&b',')).then_some(c)
    } else {
        None
    };
    let mut out = String::with_capacity(text.len());
    match comma {
        Some(c) => {
            out.push_str(&text[..c]);
            out.push_str(&text[c + 1..from]);
        }
        None => out.push_str(&text[..from]),
    }
    out.push_str(&text[to..]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(text: &str) -> serde_json::Value {
        serde_json::from_str(&strip(text)).unwrap()
    }

    #[test]
    fn comments_and_trailing_commas() {
        let v = parse(
            "// head\n{\n  \"a\": 1, // one\n  /* block\n  */ \"b\": \"//not a comment\",\n  \"c\": [1, 2,],\n}\n",
        );
        assert_eq!(v["a"], 1);
        assert_eq!(v["b"], "//not a comment");
        assert_eq!(v["c"], serde_json::json!([1, 2]));
    }

    #[test]
    fn offsets_are_kept() {
        let text = "{ /* x */ \"a\": tru }";
        assert_eq!(strip(text).len(), text.len());
        let err =
            serde_json::from_str::<serde_json::Value>(&strip("{\n// c\n\"a\": tru, \"b\": 1\n}"))
                .unwrap_err();
        assert_eq!(err.line(), 3);
    }

    #[test]
    fn escaped_quotes_in_strings() {
        assert_eq!(parse(r#"{"a": "x\"//y"}"#)["a"], "x\"//y");
    }

    #[test]
    fn set_existing_key_keeps_comments() {
        let text = "{\n  // theme\n  \"theme\": \"auto\", // mine\n  \"x\": 1\n}\n";
        let out = set_key(text, "theme", "\"dark\"").unwrap();
        assert_eq!(
            out,
            "{\n  // theme\n  \"theme\": \"dark\", // mine\n  \"x\": 1\n}\n"
        );
    }

    #[test]
    fn set_ignores_nested_keys() {
        let text = r#"{"a": {"theme": 1}}"#;
        let out = set_key(text, "theme", "\"dark\"").unwrap();
        assert_eq!(
            parse(&out),
            serde_json::json!({"a": {"theme": 1}, "theme": "dark"})
        );
    }

    #[test]
    fn set_new_key_appends() {
        let out = set_key("{\n  \"a\": 1 // c\n}\n", "theme", "\"dark\"").unwrap();
        assert_eq!(parse(&out), serde_json::json!({"a": 1, "theme": "dark"}));
        let out = set_key("{\n  \"a\": 1,\n  // \"b\": 2,\n}\n", "theme", "\"dark\"").unwrap();
        assert_eq!(parse(&out), serde_json::json!({"a": 1, "theme": "dark"}));
        let out = set_key("{}", "theme", "\"dark\"").unwrap();
        assert_eq!(parse(&out), serde_json::json!({"theme": "dark"}));
        let out = set_key("// c\n{\n}\n", "theme", "1").unwrap();
        assert_eq!(parse(&out), serde_json::json!({"theme": 1}));
    }

    #[test]
    fn set_nested_key_in_place() {
        let text = "{\n  \"preview\": {\n    // mine\n    \"toc\": true, // t\n    \"minimap\": false\n  }\n}\n";
        assert_eq!(
            set_key(text, "preview.toc", "false").unwrap(),
            text.replace("true", "false")
        );
        // Absent from the nested object: added flat at the root.
        let out = set_key(text, "preview.justify", "true").unwrap();
        assert_eq!(parse(&out)["preview.justify"], true);
        assert_eq!(parse(&out)["preview"], parse(text)["preview"]);
        // A dotted key inside a nested object, and one written twice.
        assert_eq!(
            set_key(
                r#"{"a": {"b.c": 1}, "a.b": {"c": 2}, "a.b.c": 3}"#,
                "a.b.c",
                "9"
            )
            .unwrap(),
            r#"{"a": {"b.c": 9}, "a.b": {"c": 9}, "a.b.c": 9}"#
        );
        // `prefix` alone isn't a path.
        assert_eq!(
            parse(&set_key(r#"{"a": 1}"#, "a.b", "2").unwrap()),
            serde_json::json!({"a": 1, "a.b": 2})
        );
    }

    #[test]
    fn set_adds_keeping_comments() {
        let add = |text: &str| set_key(text, "k", "1").unwrap();
        assert_eq!(add(""), "{\n  \"k\": 1\n}\n");
        assert_eq!(add("// c\n"), "// c\n{\n  \"k\": 1\n}\n");
        assert_eq!(add("{}\n"), "{\n  \"k\": 1\n}\n");
        assert_eq!(
            add("{\n  // \"b\": 2\n}\n"),
            "{\n  \"k\": 1\n  // \"b\": 2\n}\n"
        );
        assert_eq!(
            add("{\n  \"a\": 1 // one\n}\n"),
            "{\n  \"a\": 1, // one\n  \"k\": 1\n}\n"
        );
        assert_eq!(
            add("{\n  \"a\": 1, // one\n  // two\n}\n"),
            "{\n  \"a\": 1, // one\n  \"k\": 1,\n  // two\n}\n"
        );
        assert_eq!(
            add("{\r\n  \"a\": 1\r\n}"),
            "{\r\n  \"a\": 1,\n  \"k\": 1\r\n}"
        );
        assert_eq!(add(r#"{"a": 1}"#), "{\"a\": 1,\n  \"k\": 1}");
        let block = "{\n  \"a\": 1 /* x\n */\n}";
        assert_eq!(parse(&add(block)), serde_json::json!({"a": 1, "k": 1}));
    }

    #[test]
    fn remove_keeps_comments_and_commas() {
        let text = "{\n  // mine\n  \"a\": 1, // one\n  \"b\": 2,\n  \"c\": 3 // last\n}\n";
        assert_eq!(
            remove_key(text, "a").unwrap(),
            "{\n  // mine\n  \"b\": 2,\n  \"c\": 3 // last\n}\n"
        );
        assert_eq!(
            remove_key(text, "b").unwrap(),
            "{\n  // mine\n  \"a\": 1, // one\n  \"c\": 3 // last\n}\n"
        );
        // The last member: the comma before it goes too.
        assert_eq!(
            remove_key(text, "c").unwrap(),
            "{\n  // mine\n  \"a\": 1, // one\n  \"b\": 2\n}\n"
        );
        assert_eq!(remove_key(text, "x").unwrap(), text);
        // Several on one line.
        assert_eq!(
            remove_key(r#"{"a": 1, "b": 2, "c": 3}"#, "b").unwrap(),
            r#"{"a": 1, "c": 3}"#
        );
        assert_eq!(
            remove_key(r#"{"a": 1, "b": 2}"#, "b").unwrap(),
            r#"{"a": 1 }"#
        );
        assert_eq!(remove_key(r#"{"a": [1, {"b": 2}]}"#, "a").unwrap(), "{}");
        // A block comment starting after it stays whole.
        let t = "{\n  \"a\": 1, /* x\n */ \"b\": 2\n}";
        assert_eq!(
            parse(&remove_key(t, "a").unwrap()),
            serde_json::json!({"b": 2})
        );
        assert!(remove_key("[1]", "a").is_err());
    }

    #[test]
    fn remove_nested_and_repeated_keys() {
        let text = "{\n  \"theme\": \"system\",\n  \"preview\": {\n    // mine\n    \"toc\": false, // t\n    \"minimap\": false\n  }\n}\n";
        assert_eq!(
            remove_key(text, "preview.toc").unwrap(),
            text.replace("    \"toc\": false, // t\n", "")
        );
        assert_eq!(
            remove_key(text, "preview.minimap").unwrap(),
            text.replace("false, // t\n    \"minimap\": false\n", "false // t\n")
        );
        // The comment keeps its object; with nothing in it, the object goes.
        let one = |inner: &str| format!("{{\n  \"a\": 1,\n  \"b\": {{{inner}}}\n}}\n");
        assert_eq!(
            remove_key(&one("\n    // mine\n    \"c\": 2\n  "), "b.c").unwrap(),
            one("\n    // mine\n  ")
        );
        for inner in [" \"c\": 2 ", "\n    \"c\": 2 // two\n  "] {
            assert_eq!(
                remove_key(&one(inner), "b.c").unwrap(),
                "{\n  \"a\": 1\n}\n"
            );
        }
        assert_eq!(
            remove_key(r#"{"a": {"b": {"c": 1}}, "d": 2}"#, "a.b.c").unwrap(),
            r#"{"d": 2}"#
        );
        // Written several times: all of them.
        assert_eq!(
            remove_key(
                r#"{"a.b": 1, "a": {"b": 2, "c": 3}, "a.b": 4, "d": 5}"#,
                "a.b"
            )
            .unwrap(),
            r#"{"a": {"c": 3}, "d": 5}"#
        );
        // An object that was already empty isn't the key's.
        assert_eq!(remove_key(r#"{"a": {}}"#, "a.b").unwrap(), r#"{"a": {}}"#);
    }

    #[test]
    fn occurrences_with_their_lines() {
        let text = "// c\n{\n  \"a\": {\n    \"b\":\n      [1, /* x */ 2,]\n  },\n  \"a.b\": 3\n}";
        let found = occurrences(text, "a.b").unwrap();
        assert_eq!(found.iter().map(|f| f.0).collect::<Vec<_>>(), [4, 7]);
        assert_eq!(parse(&found[0].1), serde_json::json!([1, 2]));
        assert_eq!(found[1].1, "3");
        assert!(occurrences(text, "b").unwrap().is_empty());
    }

    #[test]
    fn set_fails_on_non_object() {
        assert!(set_key("[1]", "a", "1").is_err());
        assert!(set_key("{ \"a\" 1 }", "a", "1").is_err());
    }
}
