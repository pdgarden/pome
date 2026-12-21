//! `keybindings.json` (EDITOR_SPEC §11, §12): the user's shortcuts, VS Code
//! format `[{ "key", "command", "when", "args"? }]` plus pome's `"os"` (an
//! entry for one platform only, so one file can be shared), JSON with comments, in
//! the settings folder. Rust reads and checks the file's shape (each entry
//! with its line, for error messages); the frontend checks keys and command
//! ids (it owns the registry) and merges the entries with the default keymap
//! (`user-keys.ts`). Watched like `settings.json`: every change is sent to
//! the windows as `keybindings-changed`; problems are reported once per load
//! and the bad entries skipped.

use crate::files::save::write_file;
use crate::files::watch::{FileWatcher, LastWrite};
use crate::settings::dangling_message;
use crate::{jsonc, logs};
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use tauri::{AppHandle, Emitter, Manager};

pub const FILE_NAME: &str = "keybindings.json";

/// One entry as written (key and command not checked yet).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub key: String,
    /// `"-id"` removes a default binding; `""` unbinds the key.
    pub command: String,
    pub when: Option<String>,
    /// 1-based line of the entry's `{`.
    pub line: usize,
}

/// The file as the app uses it.
#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Parsed {
    pub entries: Vec<Entry>,
    /// Entries skipped or partly ignored, with their line.
    pub warnings: Vec<String>,
    /// Unreadable / not a JSON array: no user binding at all.
    pub error: Option<String>,
    /// As in `settings::Parsed`.
    pub from_pome: bool,
}

/// A new file: header, format and an example, all commented out.
pub fn template(mac: bool) -> String {
    let m = if mac { "cmd" } else { "ctrl" };
    format!(
        "// pome keyboard shortcuts: JSON with comments, in VS Code's format.\n\
         // Changes apply as soon as the file is saved; later entries win.\n\
         //\n\
         // {{ \"key\": \"{m}+shift+d\", \"command\": \"edit.duplicateLineDown\" }}  bind a key\n\
         // {{ \"key\": \"{m}+alt+k b\", \"command\": \"view.toggleZen\" }}       a chord: two keys\n\
         // {{ \"key\": \"{m}+e\", \"command\": \"-edit.inlineCode\" }}            remove a default binding\n\
         // {{ \"key\": \"{m}+u\", \"command\": \"\" }}                            unbind a key\n\
         // \"when\": \"editorFocus\", \"previewFocus\", \"view == split\", with !, &&, ||.\n\
         // \"os\": \"mac\", \"windows\" or \"linux\": the entry applies there only (one file for all).\n\
         //\n\
         // Modifiers: cmd, ctrl, alt (option), shift, mod (cmd on macOS, ctrl elsewhere).\n\
         // F1 lists every shortcut (yours marked); the palette shows the command ids' titles.\n\
         [\n  // {{ \"key\": \"{m}+shift+d\", \"command\": \"edit.duplicateLineDown\", \"when\": \"editorFocus\" }}\n]\n"
    )
}

/// `"os"` values; the running platform's own.
const OSES: [&str; 3] = ["mac", "windows", "linux"];
const THIS_OS: &str = if cfg!(target_os = "macos") {
    "mac"
} else if cfg!(windows) {
    "windows"
} else {
    "linux"
};

/// Parses the text of `keybindings.json` on this platform; never fails.
pub fn parse(text: &str) -> Parsed {
    parse_for(text, THIS_OS)
}

/// Parses for platform `os` (entries with another `"os"` are skipped).
fn parse_for(text: &str, os: &str) -> Parsed {
    let mut out = Parsed::default();
    if text.trim().is_empty() {
        return out;
    }
    let stripped = jsonc::strip(text);
    let root: Value = match serde_json::from_str(&stripped) {
        Ok(v) => v,
        Err(e) => {
            out.error = Some(format!(
                "syntax error line {}, column {}",
                e.line(),
                e.column()
            ));
            return out;
        }
    };
    let Value::Array(items) = root else {
        out.error = Some("the file must hold a JSON array `[ … ]`".into());
        return out;
    };
    let lines = element_lines(&stripped);
    for (i, item) in items.into_iter().enumerate() {
        let line = lines.get(i).copied().unwrap_or(0);
        let Value::Object(o) = item else {
            out.warnings
                .push(format!("line {line}: an entry must be an object {{ … }}"));
            continue;
        };
        let text_field = |name: &str| o.get(name).map(|v| v.as_str().map(str::to_owned));
        let key = match text_field("key") {
            Some(Some(k)) if !k.trim().is_empty() => k,
            _ => {
                out.warnings
                    .push(format!("line {line}: \"key\" must be a non-empty string"));
                continue;
            }
        };
        let command = match text_field("command") {
            Some(Some(c)) => c,
            _ => {
                out.warnings
                    .push(format!("line {line}: \"command\" must be a string"));
                continue;
            }
        };
        let when = match text_field("when") {
            None => None,
            Some(Some(w)) => Some(w),
            Some(None) => {
                out.warnings
                    .push(format!("line {line}: \"when\" must be a string"));
                continue;
            }
        };
        if o.contains_key("args") {
            out.warnings.push(format!(
                "line {line}: \"args\" ignored (no pome command takes arguments)"
            ));
        }
        match o.get("os") {
            None => {}
            Some(Value::String(v)) if OSES.contains(&v.as_str()) => {
                if v != os {
                    continue;
                }
            }
            Some(_) => {
                out.warnings.push(format!(
                    "line {line}: \"os\" must be \"mac\", \"windows\" or \"linux\""
                ));
                continue;
            }
        }
        for k in o.keys() {
            if !matches!(k.as_str(), "key" | "command" | "when" | "args" | "os") {
                out.warnings
                    .push(format!("line {line}: unknown field \"{k}\" ignored"));
            }
        }
        out.entries.push(Entry {
            key,
            command,
            when,
            line,
        });
    }
    out
}

/// 1-based line of each element of the top-level array (comments already
/// blanked out, same offsets as the file).
fn element_lines(text: &str) -> Vec<usize> {
    let b = text.as_bytes();
    let mut depth = 0usize;
    let mut expect = false;
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        let c = b[i];
        if depth == 1 && expect && !c.is_ascii_whitespace() && c != b']' {
            out.push(text[..i].matches('\n').count() + 1);
            expect = false;
        }
        match c {
            b'"' => {
                i = jsonc::string_end(b, i);
                continue;
            }
            b'[' | b'{' => {
                depth += 1;
                if depth == 1 {
                    expect = true;
                }
            }
            b']' | b'}' => depth = depth.saturating_sub(1),
            b',' if depth == 1 => expect = true,
            _ => {}
        }
        i += 1;
    }
    out
}

/// Reads and parses the file; missing = no user binding (an error for a link
/// to a missing file).
pub fn load(path: &Path) -> (Parsed, Option<u64>) {
    match std::fs::read(path) {
        Ok(bytes) => {
            let hash = crate::files::content_hash(&bytes);
            let parsed = match String::from_utf8(bytes) {
                Ok(t) => parse(&t),
                Err(_) => Parsed {
                    error: Some("the file isn't valid UTF-8".into()),
                    ..Parsed::default()
                },
            };
            (parsed, Some(hash))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => (
            Parsed {
                error: dangling_message(path),
                ..Parsed::default()
            },
            None,
        ),
        Err(e) => (
            Parsed {
                error: Some(format!("can't read it: {e}")),
                ..Parsed::default()
            },
            None,
        ),
    }
}

/// `keybindings.json`, parsed, watched, pushed to every window on change.
pub struct KeybindingsService {
    pub path: PathBuf,
    pub written: LastWrite,
    current: Mutex<Parsed>,
    watcher: Mutex<Option<FileWatcher>>,
}

impl KeybindingsService {
    pub fn load(settings_dir: &Path) -> Self {
        let path = settings_dir.join(FILE_NAME);
        let (parsed, _) = load(&path);
        Self {
            path,
            written: LastWrite::default(),
            current: Mutex::new(parsed),
            watcher: Mutex::new(None),
        }
    }

    pub fn current(&self) -> Parsed {
        self.current
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    /// The file changed: reads it again.
    fn reload(&self) -> Parsed {
        let (mut parsed, hash) = load(&self.path);
        parsed.from_pome = self.written.is_own(hash);
        *self.current.lock().unwrap_or_else(PoisonError::into_inner) = parsed.clone();
        parsed
    }

    /// Watches the file (its folder exists: the settings service made it).
    pub fn watch(&self, app: &AppHandle) {
        let known = load(&self.path).1;
        let app2 = app.clone();
        let watcher = FileWatcher::new(&self.path, known, move |_| {
            let parsed = app2.state::<KeybindingsService>().reload();
            logs::info(&format!(
                "keybindings changed ({} entries)",
                parsed.entries.len()
            ));
            let _ = app2.emit("keybindings-changed", parsed);
        });
        match watcher {
            Ok(w) => *self.watcher.lock().unwrap_or_else(PoisonError::into_inner) = Some(w),
            Err(e) => logs::warn(&format!("can't watch keybindings.json: {e}")),
        }
    }
}

/// `Preferences: Open Keyboard Shortcuts (JSON)`: the file's path, created
/// from the template the first time; the window opens it as a tab.
#[tauri::command]
pub fn open_keybindings(service: tauri::State<'_, KeybindingsService>) -> Result<String, String> {
    prepare_file(&service.path)?;
    Ok(service.path.to_string_lossy().into_owned())
}

/// Creates the file from the template if missing.
fn prepare_file(path: &Path) -> Result<(), String> {
    if let Some(m) = dangling_message(path) {
        return Err(m);
    }
    if !path.exists() {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        write_file(path, template(cfg!(target_os = "macos")).as_bytes())
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn symlinked_file_kept_dangling_reported() {
        let dir = tempfile::tempdir().unwrap();
        let (link, real) = (dir.path().join(FILE_NAME), dir.path().join("dots.json"));
        std::os::unix::fs::symlink("dots.json", &link).unwrap();
        assert!(load(&link).0.error.unwrap().contains("doesn't exist"));
        assert!(prepare_file(&link).is_err());
        assert!(link.is_symlink() && !real.exists());
        std::fs::write(&real, "[]").unwrap();
        prepare_file(&link).unwrap();
        // The tab's save.
        let text = r#"[{ "key": "cmd+u", "command": "" }]"#;
        write_file(&link, text.as_bytes()).unwrap();
        assert!(link.is_symlink());
        assert_eq!(std::fs::read_to_string(&real).unwrap(), text);
        assert_eq!(load(&link).0.entries.len(), 1);
    }

    #[test]
    fn entries_with_lines_comments_trailing_commas() {
        let p = parse(
            "// mine\n[\n  { \"key\": \"cmd+s\", \"command\": \"file.saveAs\" }, // x\n\n  {\n    \"key\": \"ctrl+e\",\n    \"command\": \"-edit.inlineCode\",\n    \"when\": \"editorFocus\"\n  },\n  { \"key\": \"cmd+u\", \"command\": \"\" },\n]\n",
        );
        assert_eq!(p.error, None);
        assert_eq!(p.warnings, Vec::<String>::new());
        let got: Vec<_> = p
            .entries
            .iter()
            .map(|e| {
                (
                    e.key.as_str(),
                    e.command.as_str(),
                    e.when.as_deref(),
                    e.line,
                )
            })
            .collect();
        assert_eq!(
            got,
            [
                ("cmd+s", "file.saveAs", None, 3),
                ("ctrl+e", "-edit.inlineCode", Some("editorFocus"), 5),
                ("cmd+u", "", None, 10),
            ]
        );
    }

    #[test]
    fn wrong_types_are_skipped_with_their_line() {
        let p = parse(
            "[\n  { \"key\": 1, \"command\": \"a.b\" },\n  { \"key\": \"x\" },\n  \"str\",\n  { \"key\": \"x\", \"command\": \"a.b\", \"when\": 3 },\n  { \"key\": \"y\", \"command\": \"a.b\", \"args\": {}, \"foo\": 1 }\n]",
        );
        assert_eq!(p.entries.len(), 1);
        assert_eq!(p.entries[0].line, 6);
        assert_eq!(
            p.warnings,
            [
                "line 2: \"key\" must be a non-empty string",
                "line 3: \"command\" must be a string",
                "line 4: an entry must be an object { … }",
                "line 5: \"when\" must be a string",
                "line 6: \"args\" ignored (no pome command takes arguments)",
                "line 6: unknown field \"foo\" ignored",
            ]
        );
    }

    #[test]
    fn os_field_keeps_this_platform_entries() {
        let text = "[\n  { \"key\": \"cmd+d\", \"command\": \"a.b\", \"os\": \"mac\" },\n  { \"key\": \"ctrl+d\", \"command\": \"a.b\", \"os\": \"linux\" },\n  { \"key\": \"mod+e\", \"command\": \"c.d\" },\n  { \"key\": \"x\", \"command\": \"c.d\", \"os\": \"amiga\" }\n]";
        let keys = |os| {
            parse_for(text, os)
                .entries
                .into_iter()
                .map(|e| e.key)
                .collect::<Vec<_>>()
        };
        assert_eq!(keys("mac"), ["cmd+d", "mod+e"]);
        assert_eq!(keys("linux"), ["ctrl+d", "mod+e"]);
        assert_eq!(keys("windows"), ["mod+e"]);
        assert_eq!(
            parse_for(text, "mac").warnings,
            ["line 5: \"os\" must be \"mac\", \"windows\" or \"linux\""]
        );
    }

    #[test]
    fn errors_and_empty() {
        assert_eq!(parse(""), Parsed::default());
        assert_eq!(parse("[]"), Parsed::default());
        assert!(parse("{}").error.unwrap().contains("array"));
        assert!(
            parse("[ { ")
                .error
                .unwrap()
                .starts_with("syntax error line 1")
        );
    }

    #[test]
    fn template_parses_to_nothing() {
        for mac in [true, false] {
            let p = parse(&template(mac));
            assert_eq!(p, Parsed::default());
        }
    }

    #[test]
    fn own_save_told_from_an_outside_change() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join(FILE_NAME);
        std::fs::write(&path, "[1]").unwrap();
        let service = KeybindingsService::load(d.path());
        assert!(!service.current().from_pome);
        service.written.record(crate::files::content_hash(b"[2]"));
        std::fs::write(&path, "[2]").unwrap();
        assert!(service.reload().from_pome);
        std::fs::write(&path, "[3]").unwrap();
        assert!(!service.reload().from_pome);
        assert_eq!(service.current().warnings.len(), 1);
    }

    #[test]
    fn missing_file_is_empty() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(load(&d.path().join(FILE_NAME)), (Parsed::default(), None));
    }
}
