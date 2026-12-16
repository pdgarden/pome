//! The pre-0.3 theme settings (step P2): a mode `theme` (`auto` / `light` /
//! `dark`) plus a palette per appearance (`theme.light` / `theme.dark`:
//! `github` / `solarized`) became one list of color themes
//! (`settings::THEMES`, EDITOR_SPEC §11). An old file is translated when the
//! settings are read and rewritten once at startup, keeping its comments.

use crate::jsonc;
use serde_json::Value;

/// An old file, translated.
#[derive(Debug, Clone, PartialEq)]
pub struct Migration {
    /// The new text of `settings.json`.
    pub text: String,
    /// The theme it now names; `None` when only the template's commented-out
    /// lines changed.
    pub theme: Option<String>,
    /// `auto` with a Solarized palette: `system` (GitHub only) can't say it,
    /// so the entry of the OS appearance at migration time was picked.
    pub from_os: bool,
}

const PALETTE_KEYS: [&str; 2] = ["theme.light", "theme.dark"];

/// The translation of `text`, or `None` if it holds nothing old (or isn't a
/// JSON object: the parse reports that). `os_dark` is asked only for `auto`
/// with a Solarized palette.
pub fn migrate(text: &str, os_dark: &dyn Fn() -> bool) -> Option<Migration> {
    let root: Value = serde_json::from_str(&jsonc::strip(text)).ok()?;
    let root = root.as_object()?;
    let theme = root.get("theme");
    let legacy_mode = theme
        .and_then(Value::as_str)
        .filter(|m| matches!(*m, "auto" | "light" | "dark"));
    let has_palettes = PALETTE_KEYS.iter().any(|k| root.contains_key(*k));
    let mut out = text.to_string();
    let mut new_theme = None;
    let mut from_os = false;
    if legacy_mode.is_some() || has_palettes {
        let palette = |key: &str| match root.get(key).and_then(Value::as_str) {
            Some("solarized") => "solarized",
            _ => "github",
        };
        let (light, dark) = (palette("theme.light"), palette("theme.dark"));
        // A new (or wrong) `theme` next to old palettes: kept, the palettes go.
        let mode = match (legacy_mode, theme) {
            (Some(m), _) => Some(m),
            (None, None) => Some("auto"),
            (None, Some(_)) => None,
        };
        let value = match mode {
            Some("light") => Some(format!("{light}-light")),
            Some("dark") => Some(format!("{dark}-dark")),
            Some(_) if light == "github" && dark == "github" => Some("system".to_string()),
            Some(_) => {
                from_os = true;
                Some(if os_dark() {
                    format!("{dark}-dark")
                } else {
                    format!("{light}-light")
                })
            }
            None => None,
        };
        for key in PALETTE_KEYS {
            out = jsonc::remove_key(&out, key).ok()?;
        }
        if let Some(v) = &value {
            // No `theme` and `system`: the default needs no line.
            if theme.is_some() || v != "system" {
                out = jsonc::set_key(&out, "theme", &format!("\"{v}\"")).ok()?;
            }
        }
        new_theme = value;
    }
    let out = template_comments(&out);
    (out != text).then_some(Migration {
        text: out,
        theme: new_theme,
        from_os,
    })
}

/// The commented-out defaults of an old template (`settings::template`):
/// the palette lines go, `"theme": "auto"` becomes `"theme": "system"`.
fn template_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for line in text.split_inclusive('\n') {
        let t = line.trim_start();
        if t.starts_with("// \"theme.light\":") || t.starts_with("// \"theme.dark\":") {
            continue;
        }
        if t.trim_end() == "// \"theme\": \"auto\"," {
            out.push_str(&line.replacen("\"auto\"", "\"system\"", 1));
            continue;
        }
        out.push_str(line);
    }
    out
}

/// The OS appearance now (macOS: `AppleInterfaceStyle` is `Dark` while dark,
/// automatic switching included).
pub fn os_dark() -> bool {
    #[cfg(target_os = "macos")]
    {
        use objc2_foundation::{NSUserDefaults, ns_string};
        let style =
            NSUserDefaults::standardUserDefaults().stringForKey(ns_string!("AppleInterfaceStyle"));
        style.is_some_and(|s| s.to_string().eq_ignore_ascii_case("dark"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        // Phase 10: the desktop's setting; light until then.
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings;

    fn run(text: &str, dark: bool) -> Option<Migration> {
        migrate(text, &move || dark)
    }

    fn theme_of(text: &str, dark: bool) -> (String, bool) {
        let m = run(text, dark).expect("migrated");
        let p = settings::parse(&m.text);
        assert!(p.warnings.is_empty(), "{:?}", p.warnings);
        (p.text("theme"), m.from_os)
    }

    #[test]
    fn each_old_combination() {
        let cases: &[(&str, bool, &str, bool)] = &[
            (r#"{"theme": "auto"}"#, false, "system", false),
            (
                r#"{"theme": "auto", "theme.light": "github"}"#,
                true,
                "system",
                false,
            ),
            (r#"{"theme.dark": "github"}"#, true, "system", false),
            (r#"{"theme": "light"}"#, true, "github-light", false),
            (r#"{"theme": "dark"}"#, false, "github-dark", false),
            (
                r#"{"theme": "light", "theme.light": "solarized"}"#,
                true,
                "solarized-light",
                false,
            ),
            (
                r#"{"theme": "dark", "theme.dark": "solarized"}"#,
                false,
                "solarized-dark",
                false,
            ),
            (
                r#"{"theme": "dark", "theme.light": "solarized"}"#,
                false,
                "github-dark",
                false,
            ),
            (
                r#"{"theme": "dark", "theme.dark": "pink"}"#,
                false,
                "github-dark",
                false,
            ),
            // `auto` with Solarized: the OS side now.
            (
                r#"{"theme": "auto", "theme.dark": "solarized"}"#,
                true,
                "solarized-dark",
                true,
            ),
            (
                r#"{"theme": "auto", "theme.dark": "solarized"}"#,
                false,
                "github-light",
                true,
            ),
            (
                r#"{"theme.light": "solarized"}"#,
                false,
                "solarized-light",
                true,
            ),
            // A new theme next to a leftover palette: kept.
            (
                r#"{"theme": "github-dark", "theme.dark": "solarized"}"#,
                false,
                "github-dark",
                false,
            ),
        ];
        for (text, dark, want, os) in cases {
            assert_eq!(theme_of(text, *dark), (want.to_string(), *os), "{text}");
        }
    }

    #[test]
    fn nothing_old_is_left_alone() {
        assert_eq!(run("", false), None);
        assert_eq!(run("{}", false), None);
        assert_eq!(run(r#"{"theme": "solarized-dark"}"#, false), None);
        assert_eq!(run(r#"{"theme": "blue"}"#, false), None);
        assert_eq!(run("{ broken", false), None);
        assert_eq!(run(&settings::template(), false), None);
    }

    #[test]
    fn os_asked_only_when_needed() {
        let asked = std::cell::Cell::new(false);
        let ask = || {
            asked.set(true);
            true
        };
        migrate(r#"{"theme": "dark", "theme.dark": "solarized"}"#, &ask);
        assert!(!asked.get());
        migrate(r#"{"theme": "auto", "theme.dark": "solarized"}"#, &ask);
        assert!(asked.get());
    }

    #[test]
    fn comments_kept_no_dangling_comma() {
        let text = "// mine\n{\n  \"$schema\": \"./settings.schema.json\",\n  // dark please\n  \"theme\": \"dark\", // forced\n  \"theme.dark\": \"solarized\",\n  \"editor.fontSize\": 16, /* big */\n  \"theme.light\": \"github\" // last\n}\n";
        let m = run(text, false).unwrap();
        assert_eq!(
            m.text,
            "// mine\n{\n  \"$schema\": \"./settings.schema.json\",\n  // dark please\n  \"theme\": \"solarized-dark\", // forced\n  \"editor.fontSize\": 16 /* big */\n}\n"
        );
        assert_eq!(m.theme.as_deref(), Some("solarized-dark"));
        // `auto` alone, no other key.
        let m = run("{\n  \"theme\": \"auto\"\n}\n", false).unwrap();
        assert_eq!(m.text, "{\n  \"theme\": \"system\"\n}\n");
        // Only palettes, GitHub: they go, no `theme` line is added.
        let m = run("{\n  \"theme.light\": \"github\",\n  \"x\": 1\n}\n", false).unwrap();
        assert_eq!(m.text, "{\n  \"x\": 1\n}\n");
    }

    #[test]
    fn old_template_comments() {
        let old = "{\n  \"$schema\": \"./settings.schema.json\",\n  // \"theme\": \"auto\",\n  // \"theme.light\": \"github\",\n  // \"theme.dark\": \"github\",\n  // \"defaultView\": \"rich\",\n  \"theme\": \"dark\"\n}\n";
        let m = run(old, false).unwrap();
        assert_eq!(
            m.text,
            "{\n  \"$schema\": \"./settings.schema.json\",\n  // \"theme\": \"system\",\n  // \"defaultView\": \"rich\",\n  \"theme\": \"github-dark\"\n}\n"
        );
        // Comments only: rewritten, no theme named.
        let m = run("{\n  // \"theme.dark\": \"github\",\n}\n", false).unwrap();
        assert_eq!((m.text.as_str(), m.theme), ("{\n}\n", None));
    }
}
