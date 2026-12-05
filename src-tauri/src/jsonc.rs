//! JSON with comments (`settings.json`, EDITOR_SPEC §11): `//` and `/* */`
//! comments and trailing commas, like VS Code. `strip` blanks them out
//! (same byte offsets, so `serde_json` errors point at the right line);
//! `set_key` changes one top-level value in place, keeping the user's
//! comments and layout.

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

/// `text` with the top-level `key` set to `value` (JSON text): its value is
/// replaced where it is, or the member is added at the end of the object.
/// Fails if `text` isn't a JSON object.
pub fn set_key(text: &str, key: &str, value: &str) -> Result<String, String> {
    let stripped = strip_comments(text);
    let b = stripped.as_bytes();
    let start = skip_ws(b, 0);
    if b.get(start) != Some(&b'{') {
        return Err("settings.json is not a JSON object".into());
    }
    let mut i = skip_ws(b, start + 1);
    let mut last_value_end = None;
    loop {
        match b.get(i) {
            Some(b'}') => break,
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
                if name == key {
                    return Ok(format!("{}{value}{}", &text[..v], &text[v_end..]));
                }
                last_value_end = Some(v_end);
                i = skip_ws(b, v_end);
                if b.get(i) == Some(&b',') {
                    i = skip_ws(b, i + 1);
                }
            }
            _ => return Err("settings.json has a syntax error".into()),
        }
    }
    let member = format!("\"{}\": {value}", key.replace('"', "\\\""));
    Ok(match last_value_end {
        None => format!(
            "{}\n  {member}\n{}",
            &text[..=start],
            text[start + 1..].trim_start()
        ),
        Some(end) => {
            // After the last member, before its comma / comments.
            let comma = skip_ws(b, end);
            if b.get(comma) == Some(&b',') {
                format!("{},\n  {member},{}", &text[..end], &text[comma + 1..])
            } else {
                format!("{},\n  {member}{}", &text[..end], &text[end..])
            }
        }
    })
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
    fn set_fails_on_non_object() {
        assert!(set_key("[1]", "a", "1").is_err());
        assert!(set_key("{ \"a\" 1 }", "a", "1").is_err());
    }
}
