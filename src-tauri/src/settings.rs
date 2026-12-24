//! Settings (EDITOR_SPEC §11): `settings.json` (JSON with comments) in the
//! OS config folder. **The typed defaults live here, in `DEFS`**: the app is
//! right with no file, the JSON schema is generated from them, and the
//! frontend receives every key resolved (file value or default). The schema
//! is the one description the frontend reads; its validator
//! (`app/src/settings-validate.ts`) must answer as `parse` does: both run
//! the cases of `src-tauri/tests/settings-cases.json`.
//!
//! Keys are flat and dotted, like VS Code (`"editor.fontSize": 14`); nested
//! objects (`"editor": { "fontSize": 14 }`) are accepted too.

use crate::jsonc;
use serde::Serialize;
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};

pub const FILE_NAME: &str = "settings.json";
pub const SCHEMA_FILE_NAME: &str = "settings.schema.json";

#[derive(Debug, Clone, Copy)]
pub enum Kind {
    Bool(bool),
    /// The values, one short label for each, the default.
    Enum(
        &'static [&'static str],
        &'static [&'static str],
        &'static str,
    ),
    Number {
        min: f64,
        max: f64,
        default: f64,
    },
    Text(&'static str),
    /// A list of text columns (rulers), each from 1 to 1000; default `[]`.
    Columns,
    /// A typed trigger: 2–3 characters without spaces, or `""` (off).
    Trigger(&'static str),
    /// A non-empty list of distinct views (`cycleViews`), this default.
    Views(&'static [&'static str]),
    /// A list of file extensions without the dot (`finder.extraExtensions`);
    /// default `[]`.
    Extensions,
}

/// The color themes (EDITOR_SPEC §10), in the order `theme.cycle` steps through.
pub const THEMES: &[&str] = &[
    "system",
    "github-light",
    "github-dark",
    "solarized-light",
    "solarized-dark",
    "catppuccin-latte",
    "catppuccin-mocha",
    "flexoki-light",
    "flexoki-dark",
    "gruvbox-light",
    "gruvbox-dark",
];

const THEME_LABELS: &[&str] = &[
    "GitHub light or dark, following the OS",
    "GitHub light",
    "GitHub dark",
    "Solarized light",
    "Solarized dark",
    "Catppuccin Latte",
    "Catppuccin Mocha",
    "Flexoki light",
    "Flexoki dark",
    "Gruvbox light",
    "Gruvbox dark",
];

/// The four views (EDITOR_SPEC §6).
const VIEWS: &[&str] = &["editor", "rich", "split", "preview"];

const VIEW_LABELS: &[&str] = &[
    "The markdown source",
    "Rendered as you write",
    "Editor and preview side by side",
    "The rendered document only",
];

/// The sections settings are grouped by (id, title), in display order.
pub const SECTIONS: &[(&str, &str)] = &[
    (GENERAL, "General"),
    ("editor", "Editor"),
    ("files", "Files"),
    ("preview", "Preview"),
    ("sync", "Scroll sync"),
    ("rich", "Rich view"),
    ("zen", "Zen mode"),
    ("finder", "Finder"),
    ("debug", "Debug"),
];

/// Section of the keys without a prefix, and of `app.*`.
const GENERAL: &str = "general";

#[derive(Debug, Clone, Copy)]
pub struct Def {
    pub key: &'static str,
    pub kind: Kind,
    pub description: &'static str,
}

impl Def {
    /// Its section in `SECTIONS`: the key's prefix.
    pub fn section(&self) -> &'static str {
        match self.key.split_once('.') {
            None | Some(("app", _)) => GENERAL,
            Some((prefix, _)) => prefix,
        }
    }
}

const MONOSPACE: &str =
    r#"ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace"#;

/// Every setting, its type, default and documentation.
pub const DEFS: &[Def] = &[
    Def {
        key: "theme",
        kind: Kind::Enum(THEMES, THEME_LABELS, "system"),
        description: "Color theme of the window, the editor and the preview. `system`: GitHub \
                      light or dark, following the OS appearance.",
    },
    Def {
        key: "defaultView",
        kind: Kind::Enum(
            &["auto", "editor", "rich", "split", "preview"],
            &[
                "Split in a wide window, else Rich",
                "The markdown source",
                "Rendered as you write",
                "Editor and preview side by side",
                "The rendered document only",
            ],
            "rich",
        ),
        description: "View of a file opened for the first time (`--view` and the view remembered \
                      for the file win). `auto`: Split if the window is at least 1100 px wide, \
                      else Rich. Rich needs `rich.enabled` (else Editor).",
    },
    Def {
        key: "cycleViews",
        kind: Kind::Views(&["rich", "preview"]),
        description: "Views that View: Cycle Views (`Mod+;`) goes through, in order, e.g. \
                      `[\"rich\", \"split\", \"preview\"]`. From a view not in the list it goes \
                      to the first one. Rich needs `rich.enabled` (else Editor).",
    },
    Def {
        key: "tabBar",
        kind: Kind::Enum(
            &["auto", "always", "never"],
            &[
                "Hidden while the window has a single tab",
                "Always shown",
                "Never shown",
            ],
            "auto",
        ),
        description: "Tab bar at the top of the window. `auto`: hidden while the window has a \
                      single tab.",
    },
    Def {
        key: "editor.fontFamily",
        kind: Kind::Text(MONOSPACE),
        description: "Editor font (CSS `font-family`). Any font works, proportional ones \
                      included, but tables and list indentation only line up with a monospace \
                      font. \"Duospace\" fonts (iA Writer Duo / Quattro) are a good middle ground.",
    },
    Def {
        key: "editor.fontSize",
        kind: Kind::Number {
            min: 6.0,
            max: 72.0,
            default: 14.0,
        },
        description: "Editor font size, in px.",
    },
    Def {
        key: "editor.lineHeight",
        kind: Kind::Number {
            min: 1.0,
            max: 3.0,
            default: 1.6,
        },
        description: "Editor line height, relative to the font size.",
    },
    Def {
        key: "editor.softWrap",
        kind: Kind::Bool(true),
        description: "Wrap long lines at the window width, or at `editor.wrapColumn` if that is \
                      narrower. `Alt+Z` toggles it.",
    },
    Def {
        key: "editor.wrapColumn",
        kind: Kind::Number {
            min: 0.0,
            max: 1000.0,
            default: 100.0,
        },
        description: "With soft wrap, lines wrap at this column when the window is wider. `0`: \
                      at the window width only. Also the width of the text column in Zen mode.",
    },
    Def {
        key: "editor.headingSizes",
        kind: Kind::Bool(false),
        description: "Show headings slightly larger in the editor. Off: every line in the same \
                      font size.",
    },
    Def {
        key: "editor.lineNumbers",
        kind: Kind::Bool(true),
        description: "Show line numbers in the editor's gutter.",
    },
    Def {
        key: "editor.outline",
        kind: Kind::Bool(false),
        description: "Show the outline on the left of the Editor and Rich: the document's \
                      headings, the current section marked. Hidden in Zen and in a window \
                      narrower than 800 px.",
    },
    Def {
        key: "editor.outlineWidth",
        kind: Kind::Number {
            min: 180.0,
            max: 400.0,
            default: 240.0,
        },
        description: "Width of the outline, in px; also set by dragging its right edge. \
                      Narrower when the window is too small for it.",
    },
    Def {
        key: "editor.rulers",
        kind: Kind::Columns,
        description: "Vertical rulers at these columns, e.g. `[80, 100]`.",
    },
    Def {
        key: "editor.indentGuides",
        kind: Kind::Bool(true),
        description: "Show thin vertical lines at each indentation level.",
    },
    Def {
        key: "editor.renderWhitespace",
        kind: Kind::Enum(
            &["none", "boundary", "trailing", "all"],
            &[
                "Never",
                "Except single spaces between words",
                "Only at the end of lines",
                "Everywhere",
            ],
            "trailing",
        ),
        description: "Show spaces and tabs as faint marks: never, except single spaces between \
                      words (`boundary`), only at the end of lines (`trailing`: the two spaces of \
                      a hard line break), or everywhere.",
    },
    Def {
        key: "editor.insertSpaces",
        kind: Kind::Bool(true),
        description: "Indent with spaces (else tabs), unless the file's own indentation is \
                      detected (`editor.detectIndentation`) or an `.editorconfig` says otherwise.",
    },
    Def {
        key: "editor.tabSize",
        kind: Kind::Number {
            min: 1.0,
            max: 16.0,
            default: 2.0,
        },
        description: "Width of a tab and of one indentation step, in columns (same precedence as \
                      `editor.insertSpaces`).",
    },
    Def {
        key: "editor.detectIndentation",
        kind: Kind::Bool(true),
        description: "Use the indentation found in the file (tabs or spaces, and the step) over \
                      `editor.insertSpaces` / `editor.tabSize`. An `.editorconfig` wins over both.",
    },
    Def {
        key: "editor.scrollPastEnd",
        kind: Kind::Bool(true),
        description: "Let the editor scroll half a screen past the last line.",
    },
    Def {
        key: "editor.cursorBlinking",
        kind: Kind::Enum(
            &["blink", "smooth", "solid"],
            &["Blinks", "Fades in and out", "Doesn't blink"],
            "blink",
        ),
        description: "Cursor animation. With the OS's reduced motion on, the cursor is solid.",
    },
    Def {
        key: "editor.cursorWidth",
        kind: Kind::Number {
            min: 1.0,
            max: 10.0,
            default: 2.0,
        },
        description: "Cursor width, in px.",
    },
    Def {
        key: "editor.imagesFolder",
        kind: Kind::Text("images"),
        description: "Folder where pasted and dropped images are saved, relative to the \
                      document (created when needed). An absolute path, or one leading out of \
                      the document's folder with `..`, is used as written.",
    },
    Def {
        key: "editor.suggest",
        kind: Kind::Bool(true),
        description: "Suggestions while typing: heading anchors after `](#`, relative paths \
                      after `](`, footnote ids after `[^`, languages after a code fence. \
                      `Ctrl+Space` asks for them at any time.",
    },
    Def {
        key: "editor.insertTrigger",
        kind: Kind::Trigger(";;"),
        description: "Characters that open the insert picker (link, table, code block, \
                      alert, footnote…) when typed outside code, math and front matter: 2 or 3 \
                      characters, `\"\"` turns it off. The palette's \"Insert…\" works either way.",
    },
    Def {
        key: "editor.emojiSuggest",
        kind: Kind::Bool(true),
        description: "Typing `:` and two letters of an emoji's name (`:tad`) lists the matching \
                      emoji; the chosen one is written as its shortcode (`:tada:`). Off with \
                      `editor.suggest` too.",
    },
    Def {
        key: "files.ensureFinalNewline",
        kind: Kind::Bool(true),
        description: "On save, end the file with a newline.",
    },
    Def {
        key: "files.trimTrailingWhitespace",
        kind: Kind::Bool(false),
        description: "On save, trim trailing whitespace. Two or more spaces after text are kept \
                      (a markdown hard line break).",
    },
    Def {
        key: "files.autoSave",
        kind: Kind::Enum(
            &["off", "onFocusChange", "afterDelay"],
            &[
                "Never",
                "When the window loses focus",
                "A delay after the last change",
            ],
            "off",
        ),
        description: "Save automatically: never, when the window loses focus, or \
                      `files.autoSaveDelay` after the last change.",
    },
    Def {
        key: "files.autoSaveDelay",
        kind: Kind::Number {
            min: 200.0,
            max: 60000.0,
            default: 1000.0,
        },
        description: "With `files.autoSave` `afterDelay`: milliseconds after the last change \
                      before saving.",
    },
    Def {
        key: "preview.toc",
        kind: Kind::Bool(true),
        description: "Show the table of contents in the preview: a sidebar when the preview is at \
                      least 1300 px wide, else at the top of the document (Preview view only). \
                      `t` in the preview toggles it.",
    },
    Def {
        key: "preview.justify",
        kind: Kind::Bool(true),
        description: "Justify paragraphs, list items, quotes and definitions in the preview.",
    },
    Def {
        key: "preview.language",
        kind: Kind::Text("en"),
        description: "Language of the documents (BCP 47 tag, e.g. `en`, `fr`, `de-CH`), used for \
                      automatic hyphenation in the preview.",
    },
    Def {
        key: "preview.codeMode",
        kind: Kind::Enum(
            &["scroll", "wrap", "wide"],
            &[
                "Long lines scroll inside the block",
                "Long lines wrap",
                "The block grows to the free width",
            ],
            "scroll",
        ),
        description: "Code blocks in the preview: long lines scroll inside the block, wrap, or \
                      the block grows to the free width. `w` in the preview cycles it.",
    },
    Def {
        key: "preview.lineNumbers",
        kind: Kind::Bool(false),
        description: "Show line numbers in the preview's code blocks. `l` in the preview \
                      toggles it.",
    },
    Def {
        key: "preview.tablesWide",
        kind: Kind::Bool(false),
        description: "Tables in the preview grow to the free width when they don't fit the \
                      text. `e` in the preview toggles it.",
    },
    Def {
        key: "preview.minimap",
        kind: Kind::Bool(true),
        description: "Show the minimap on the right of the preview when it is at least 1000 px \
                      wide. `m` in the preview toggles it.",
    },
    Def {
        key: "preview.cursorMarker",
        kind: Kind::Bool(true),
        description: "In Split view, a faint bar in the preview beside the block (list item, \
                      table row…) holding the editor cursor.",
    },
    Def {
        key: "preview.singleKeyShortcuts",
        kind: Kind::Bool(true),
        description: "Single-key shortcuts in the preview (`j`, `t`, `/`…), active only while the \
                      preview has keyboard focus. Turn off for screen-reader browse mode: the \
                      commands stay in the preview toolbar and help.",
    },
    Def {
        key: "preview.remoteImages",
        kind: Kind::Enum(
            &["allow", "block"],
            &["Load them", "Placeholders, and a banner to load them"],
            "allow",
        ),
        description: "Images, video and audio from the web in a document (badges, screenshots): \
                      `allow` loads them, `block` shows placeholders and a way to load them. \
                      They are the only network requests pome makes.",
    },
    Def {
        key: "sync.scroll",
        kind: Kind::Bool(true),
        description: "In Split view, scroll the editor and the preview together, and bring the \
                      cursor's block into view in the preview. Also toggled from the status bar.",
    },
    Def {
        key: "zen.columnHint",
        kind: Kind::Bool(true),
        description: "In Zen mode, a very faint background outside the text column, so its \
                      edges show.",
    },
    Def {
        key: "rich.enabled",
        kind: Kind::Bool(true),
        description: "The Rich view (`Mod+1`): the document rendered as you write, the markdown \
                      markers shown only where the cursor is. Off: no Rich view, files \
                      remembered in Rich open in Editor.",
    },
    Def {
        key: "rich.slashMenu",
        kind: Kind::Bool(true),
        description: "In Rich, `/` at the start of an empty line, list item or quote line opens \
                      the insert picker (headings, lists, table, code, callout…). `;;` works \
                      in every view.",
    },
    Def {
        key: "rich.revealAll",
        kind: Kind::Bool(false),
        description: "In Rich, show every markdown marker (`**`, `#`, `>`, link targets…), not \
                      only where the cursor is. Images, math, diagrams and tables stay drawn.",
    },
    Def {
        key: "finder.defaultMode",
        kind: Kind::Enum(
            &["browse", "search"],
            &[
                "The folders, from the window's root",
                "Recent files, then every matching file",
            ],
            "browse",
        ),
        description: "What the finder (`Mod+P`) opens on: `browse`, the folders from the \
                      window's root, or `search`, the recent files, then every file whose \
                      path matches. `Mod+U` in the finder switches.",
    },
    Def {
        key: "finder.showGitignored",
        kind: Kind::Bool(false),
        description: "The finder also lists files ignored by git. Files matched by a `.ignore` \
                      file stay hidden, and so do `node_modules`, `target`, `dist`, `build`, \
                      `venv`, `site-packages` and `__pycache__`.",
    },
    Def {
        key: "finder.showTrackedDotFolders",
        kind: Kind::Bool(false),
        description: "The finder also lists dot folders holding a file tracked by git \
                      (`.github`, `.claude`…). Needs `git`.",
    },
    Def {
        key: "finder.showDotFiles",
        kind: Kind::Bool(false),
        description: "The finder also lists dot files (`.notes.md`). Dot folders stay hidden \
                      unless `finder.showTrackedDotFolders` shows them.",
    },
    Def {
        key: "finder.extraExtensions",
        kind: Kind::Extensions,
        description: "More file extensions the finder lists besides markdown, without the dot, \
                      e.g. `[\"txt\", \"mdx\"]`.",
    },
    Def {
        key: "app.restoreFolderTabs",
        kind: Kind::Bool(true),
        description: "`pome folder` (and `pome` alone, for the current folder) reopens the \
                      tabs its window had when it last closed, each with its view and cursor.",
    },
    Def {
        key: "app.keepRunning",
        kind: Kind::Bool(cfg!(target_os = "macos")),
        description: "Keep pome running when its last window closes (the macOS norm): the next \
                      `pome file.md` opens at once, the Dock icon and the menu bar open a new \
                      window. Quit (`Cmd+Q`) ends it.",
    },
    Def {
        key: "debug.perf",
        kind: Kind::Bool(false),
        description: "Write startup phases and render timings to the log (Open Log Folder).",
    },
];

pub fn def(key: &str) -> Option<&'static Def> {
    DEFS.iter().find(|d| d.key == key)
}

impl Kind {
    pub fn default_value(&self) -> Value {
        match *self {
            Kind::Bool(b) => json!(b),
            Kind::Enum(_, _, d) | Kind::Text(d) | Kind::Trigger(d) => json!(d),
            Kind::Number { default, .. } => json!(default),
            Kind::Columns | Kind::Extensions => json!([]),
            Kind::Views(d) => json!(d),
        }
    }

    fn accepts(&self, v: &Value) -> bool {
        match *self {
            Kind::Bool(_) => v.is_boolean(),
            Kind::Enum(values, ..) => v.as_str().is_some_and(|s| values.contains(&s)),
            Kind::Number { min, max, .. } => v.as_f64().is_some_and(|n| n >= min && n <= max),
            Kind::Text(_) => v.as_str().is_some_and(|s| !s.trim().is_empty()),
            Kind::Trigger(_) => v.as_str().is_some_and(|s| {
                let n = s.chars().count();
                n == 0 || ((2..=3).contains(&n) && !s.chars().any(char::is_whitespace))
            }),
            Kind::Columns => v.as_array().is_some_and(|a| {
                a.iter().all(|c| {
                    c.as_f64()
                        .is_some_and(|n| n.fract() == 0.0 && (1.0..=1000.0).contains(&n))
                })
            }),
            Kind::Extensions => v
                .as_array()
                .is_some_and(|a| a.iter().all(|x| x.as_str().is_some_and(is_extension))),
            Kind::Views(_) => v.as_array().is_some_and(|a| {
                !a.is_empty()
                    && a.iter().enumerate().all(|(i, x)| {
                        x.as_str().is_some_and(|s| VIEWS.contains(&s)) && !a[..i].contains(x)
                    })
            }),
        }
    }

    fn expected(&self) -> String {
        match *self {
            Kind::Bool(_) => "true or false".into(),
            Kind::Enum(values, ..) => format!("one of {}", quoted_list(values)),
            Kind::Number { min, max, .. } => format!("a number from {min} to {max}"),
            Kind::Text(_) => "a non-empty string".into(),
            Kind::Trigger(_) => "2 or 3 characters without spaces, or \"\" (off)".into(),
            Kind::Columns => "a list of columns from 1 to 1000, e.g. [80, 100]".into(),
            Kind::Extensions => {
                "a list of file extensions without the dot, e.g. [\"txt\", \"mdx\"]".into()
            }
            Kind::Views(_) => format!(
                "a non-empty list of distinct views among {}",
                quoted_list(VIEWS)
            ),
        }
    }
}

/// A file extension as written in the settings: no dot, no separator.
fn is_extension(s: &str) -> bool {
    !s.is_empty()
        && !s
            .chars()
            .any(|c| matches!(c, '.' | '/' | '\\') || c.is_whitespace())
}

fn quoted_list(values: &[&str]) -> String {
    values
        .iter()
        .map(|v| format!("\"{v}\""))
        .collect::<Vec<_>>()
        .join(", ")
}

/// Every key with its default.
pub fn defaults() -> Map<String, Value> {
    DEFS.iter()
        .map(|d| (d.key.to_owned(), d.kind.default_value()))
        .collect()
}

/// The settings as the app uses them, plus what was wrong with the file.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Parsed {
    /// Every key of `DEFS`, from the file or its default.
    pub values: Map<String, Value>,
    /// Unknown keys, wrong types (the default is used instead).
    pub warnings: Vec<String>,
    /// The file couldn't be read or parsed: all defaults.
    pub error: Option<String>,
    /// The file holds what pome last wrote (`LastWrite`): its problems show
    /// where the user types, not in a toast (§11). `false` at launch.
    pub from_pome: bool,
}

impl Parsed {
    pub fn defaults() -> Self {
        Self {
            values: defaults(),
            warnings: Vec::new(),
            error: None,
            from_pome: false,
        }
    }

    pub fn text(&self, key: &str) -> String {
        self.values
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string()
    }

    /// The strings of a list setting.
    pub fn texts(&self, key: &str) -> Vec<String> {
        let list = self.values.get(key).and_then(Value::as_array);
        list.into_iter()
            .flatten()
            .filter_map(|v| v.as_str().map(str::to_owned))
            .collect()
    }

    pub fn bool(&self, key: &str) -> bool {
        self.values
            .get(key)
            .and_then(Value::as_bool)
            .unwrap_or(false)
    }
}

/// Parses the text of `settings.json`. Never fails: problems become
/// `warnings` / `error` and the defaults are used for what's wrong.
pub fn parse(text: &str) -> Parsed {
    let mut parsed = Parsed::defaults();
    if text.trim().is_empty() {
        return parsed;
    }
    let root: Value = match serde_json::from_str(&jsonc::strip(text)) {
        Ok(v) => v,
        Err(e) => {
            parsed.error = Some(format!(
                "syntax error line {}, column {}: {}",
                e.line(),
                e.column(),
                strip_position(&e.to_string())
            ));
            return parsed;
        }
    };
    let Value::Object(root) = root else {
        parsed.error = Some("the file must hold a JSON object `{ … }`".into());
        return parsed;
    };
    let mut flat = Vec::new();
    flatten("", root, &mut flat);
    for (key, value) in flat {
        match def(&key) {
            Some(d) if d.kind.accepts(&value) => {
                parsed.values.insert(key, value);
            }
            Some(d) => parsed.warnings.push(format!(
                "\"{key}\": expected {}, got {}; using {}",
                d.kind.expected(),
                show(&value),
                show(&d.kind.default_value())
            )),
            None => parsed.warnings.push(format!("unknown setting \"{key}\"")),
        }
    }
    parsed
}

/// A value in a message: compact JSON, with numbers written plainly (`14`,
/// not `14.0`), so the frontend can word them the same way.
fn show(v: &Value) -> String {
    match v {
        Value::Number(n) => n.as_f64().map_or_else(|| n.to_string(), |f| f.to_string()),
        Value::Array(a) => format!("[{}]", a.iter().map(show).collect::<Vec<_>>().join(",")),
        Value::Object(o) => {
            let members = o.iter().map(|(k, v)| format!("{}:{}", json!(k), show(v)));
            format!("{{{}}}", members.collect::<Vec<_>>().join(","))
        }
        v => v.to_string(),
    }
}

/// `parse`, with the pre-0.3 theme settings translated first (in memory:
/// the file itself is rewritten once at startup, `SettingsService::load`).
pub fn parse_current(text: &str) -> Parsed {
    parse(&current_text(text))
}

fn current_text(text: &str) -> std::borrow::Cow<'_, str> {
    match crate::theme_migration::migrate(text, &crate::theme_migration::os_dark) {
        Some(m) => m.text.into(),
        None => text.into(),
    }
}

/// `serde_json`'s message without its own " at line X column Y".
fn strip_position(msg: &str) -> &str {
    msg.find(" at line ").map_or(msg, |i| &msg[..i])
}

/// `{"editor": {"fontSize": 14}}` → `editor.fontSize`; a known key whose
/// value is an object stays as is; `$schema` is skipped.
fn flatten(prefix: &str, obj: Map<String, Value>, out: &mut Vec<(String, Value)>) {
    for (k, v) in obj {
        let key = if prefix.is_empty() {
            k
        } else {
            format!("{prefix}.{k}")
        };
        if key == "$schema" {
            continue;
        }
        match v {
            Value::Object(inner) if def(&key).is_none() && !inner.is_empty() => {
                flatten(&key, inner, out);
            }
            // `"preview": {}`: a group with nothing in it (left by a reset).
            Value::Object(inner) if inner.is_empty() && is_group(&key) => {}
            v => out.push((key, v)),
        }
    }
}

/// `key` starts the dotted name of some settings (`preview`).
fn is_group(key: &str) -> bool {
    DEFS.iter().any(|d| {
        d.key
            .strip_prefix(key)
            .is_some_and(|rest| rest.starts_with('.'))
    })
}

/// A setting that differs from its default, or whose value is wrong (its
/// default is used).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Modified {
    pub key: &'static str,
    /// The value used; as written in the file for a wrong one.
    pub value: Value,
    pub default: Value,
    pub invalid: bool,
    /// 1-based line of the key in the file; `None` for a value that comes
    /// from old theme keys the file still holds (`theme_migration`).
    pub line: Option<usize>,
}

/// The modified settings of the text of `settings.json`, in the order of
/// `DEFS` ("Show Modified Settings", "Reset Setting to Default…", Copy
/// Diagnostics). Fails if the text can't be parsed: nothing in it applies.
pub fn modified(text: &str) -> Result<Vec<Modified>, String> {
    let current = current_text(text);
    let parsed = parse(&current);
    if let Some(e) = parsed.error {
        return Err(e);
    }
    let mut flat = Vec::new();
    if let Ok(Value::Object(root)) = serde_json::from_str(&jsonc::strip(&current)) {
        flatten("", root, &mut flat);
    }
    let mut out = Vec::new();
    for d in DEFS {
        let default = d.kind.default_value();
        let used = parsed.values.get(d.key).unwrap_or(&default);
        let wrong = flat
            .iter()
            .rfind(|(k, v)| k == d.key && !d.kind.accepts(v))
            .map(|(_, v)| v);
        let (value, invalid) = match wrong {
            _ if !same(used, &default) => (used.clone(), false),
            Some(v) => (v.clone(), true),
            None => continue,
        };
        // Written twice: the last value that is accepted counts.
        let found = jsonc::occurrences(text, d.key)?;
        let counts = |(_, v): &&(usize, String)| {
            serde_json::from_str(v).is_ok_and(|v| d.kind.accepts(&v)) != invalid
        };
        let line = found.iter().rfind(counts).or(found.last()).map(|f| f.0);
        out.push(Modified {
            key: d.key,
            value,
            default,
            invalid,
            line,
        });
    }
    Ok(out)
}

/// Equal as settings: `14` and `14.0` are the same number.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
        }
        _ => a == b,
    }
}

/// JSON schema of `settings.json`, generated from `DEFS` (completion in
/// pome's editor; other editors through `"$schema"`). pome's own keywords,
/// which other editors ignore: `sections` (in order) and each setting's
/// `section`, `x-expected` (what the messages say it takes).
pub fn schema() -> Value {
    let mut props = Map::new();
    props.insert("$schema".into(), json!({ "type": "string" }));
    for d in DEFS {
        let mut p = Map::new();
        match d.kind {
            Kind::Bool(_) => {
                p.insert("type".into(), json!("boolean"));
            }
            Kind::Enum(values, labels, _) => {
                p.insert("type".into(), json!("string"));
                p.insert("enum".into(), json!(values));
                p.insert("enumDescriptions".into(), json!(labels));
            }
            Kind::Number { min, max, .. } => {
                p.insert("type".into(), json!("number"));
                p.insert("minimum".into(), json!(min));
                p.insert("maximum".into(), json!(max));
            }
            Kind::Text(_) => {
                p.insert("type".into(), json!("string"));
                p.insert("minLength".into(), json!(1));
                p.insert("pattern".into(), json!(r"\S"));
            }
            Kind::Trigger(_) => {
                p.insert("type".into(), json!("string"));
                p.insert("pattern".into(), json!(r"^(?:\S{2,3})?$"));
            }
            Kind::Columns => {
                p.insert("type".into(), json!("array"));
                p.insert(
                    "items".into(),
                    json!({ "type": "integer", "minimum": 1, "maximum": 1000 }),
                );
            }
            Kind::Extensions => {
                p.insert("type".into(), json!("array"));
                p.insert(
                    "items".into(),
                    json!({ "type": "string", "pattern": r"^[^./\\\s]+$" }),
                );
            }
            Kind::Views(_) => {
                p.insert("type".into(), json!("array"));
                p.insert(
                    "items".into(),
                    json!({ "type": "string", "enum": VIEWS, "enumDescriptions": VIEW_LABELS }),
                );
                p.insert("minItems".into(), json!(1));
                p.insert("uniqueItems".into(), json!(true));
            }
        }
        p.insert("default".into(), d.kind.default_value());
        p.insert("description".into(), json!(d.description));
        p.insert("section".into(), json!(d.section()));
        p.insert("x-expected".into(), json!(d.kind.expected()));
        props.insert(d.key.into(), Value::Object(p));
    }
    json!({
        "$schema": "http://json-schema.org/draft-07/schema#",
        "title": "pome settings",
        "type": "object",
        "sections": SECTIONS
            .iter()
            .map(|(id, title)| json!({ "id": id, "title": title }))
            .collect::<Vec<_>>(),
        "properties": props,
    })
}

/// A new `settings.json`: the schema link, and where to find the settings.
pub fn new_file() -> String {
    format!(
        "// pome settings: JSON with comments, applied when the file is saved.\n\
         // Every setting with its default: \"Preferences: Open Default Settings\".\n\
         // To pick one from a list: \"Preferences: Change Setting…\".\n\
         {{\n  \"$schema\": \"./{SCHEMA_FILE_NAME}\",\n}}\n"
    )
}

/// Width of the comments in `defaults_document`.
const COMMENT_WIDTH: usize = 80;

/// "Preferences: Open Default Settings" (§11): every setting by section, its
/// description above its default. JSON with comments that parses to the
/// defaults; only `//` comments, a description may hold `*/`.
pub fn defaults_document() -> String {
    let mut s = String::from(
        "// Every pome setting with its default (read-only).\n\
         // Change one in settings.json, or with \"Preferences: Change Setting…\".\n{\n",
    );
    for (i, (id, title)) in SECTIONS.iter().enumerate() {
        if i > 0 {
            s.push('\n');
        }
        s.push_str(&format!("  // ── {title} ──\n"));
        for d in DEFS.iter().filter(|d| d.section() == *id) {
            s.push('\n');
            comment(&mut s, "", d.description);
            match d.kind {
                Kind::Bool(_) | Kind::Text(_) => {}
                Kind::Enum(values, labels, _) => {
                    for (value, label) in values.iter().zip(labels) {
                        comment(&mut s, "  ", &format!("\"{value}\": {label}"));
                    }
                }
                _ => comment(&mut s, "", &format!("Takes {}.", d.kind.expected())),
            }
            let value = match d.kind.default_value() {
                Value::Array(a) => {
                    format!("[{}]", a.iter().map(show).collect::<Vec<_>>().join(", "))
                }
                v => show(&v),
            };
            s.push_str(&format!("  \"{}\": {value},\n", d.key));
        }
    }
    s.push_str("}\n");
    s
}

/// Appends `text` as `//` lines wrapped at `COMMENT_WIDTH`.
fn comment(out: &mut String, indent: &str, text: &str) {
    let start = format!("  // {indent}");
    let mut line = start.clone();
    for word in text.split_whitespace() {
        let empty = line.len() == start.len();
        if !empty && line.chars().count() + 1 + word.chars().count() > COMMENT_WIDTH {
            out.push_str(&line);
            out.push('\n');
            line.clone_from(&start);
        } else if !empty {
            line.push(' ');
        }
        line.push_str(word);
    }
    out.push_str(&line);
    out.push('\n');
}

/// `<config dir>/pome/` (`~/Library/Application Support/pome/` on macOS).
pub fn dir(config_dir: &Path) -> PathBuf {
    config_dir.join("pome")
}

/// `path` (`settings.json`, `keybindings.json`) is a symlink to a file that
/// doesn't exist: reported, never replaced or filled (§11).
pub fn dangling_message(path: &Path) -> Option<String> {
    let target = crate::files::save::dangling_link(path)?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    Some(format!(
        "{name} is a link to {}, which doesn't exist",
        target.display()
    ))
}

/// Reads and parses the file; missing = all defaults, no warning (an error
/// for a link to a missing file).
pub fn load(path: &Path) -> (Parsed, Option<u64>) {
    match std::fs::read(path) {
        Ok(bytes) => {
            let hash = crate::files::content_hash(&bytes);
            let mut parsed = match String::from_utf8(bytes) {
                Ok(text) => parse_current(&text),
                Err(_) => Parsed {
                    error: Some("the file isn't valid UTF-8".into()),
                    ..Parsed::defaults()
                },
            };
            if let Some(e) = &mut parsed.error {
                *e = format!("{FILE_NAME}: {e}. Using the defaults.");
            }
            (parsed, Some(hash))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let error = dangling_message(path).map(|m| format!("{m}. Using the defaults."));
            (
                Parsed {
                    error,
                    ..Parsed::defaults()
                },
                None,
            )
        }
        Err(e) => (
            Parsed {
                error: Some(format!("Can't read {FILE_NAME}: {e}. Using the defaults.")),
                ..Parsed::defaults()
            },
            None,
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_file_or_empty_is_defaults() {
        assert_eq!(parse(""), Parsed::defaults());
        assert_eq!(parse("{}"), Parsed::defaults());
        assert_eq!(parse("{}")["theme"], "system");
        assert_eq!(parse("{}")["editor.fontSize"], 14.0);
    }

    impl std::ops::Index<&str> for Parsed {
        type Output = Value;
        fn index(&self, key: &str) -> &Value {
            &self.values[key]
        }
    }

    #[test]
    fn comments_and_trailing_commas() {
        let p = parse(
            "// mine\n{\n  \"theme\": \"github-dark\", // forced\n  /* big */ \"editor.fontSize\": 16,\n}\n",
        );
        assert_eq!(p.warnings, Vec::<String>::new());
        assert_eq!(p["theme"], "github-dark");
        assert_eq!(p["editor.fontSize"], 16);
    }

    #[test]
    fn nested_objects_are_flattened() {
        let p = parse(r#"{"editor": {"fontSize": 18, "softWrap": false}, "$schema": "x"}"#);
        assert!(p.warnings.is_empty());
        assert_eq!(p["editor.fontSize"], 18);
        assert_eq!(p["editor.softWrap"], false);
    }

    #[test]
    fn unknown_keys_warn() {
        let p = parse(r#"{"editor.fontSiz": 18}"#);
        assert_eq!(p.warnings, vec!["unknown setting \"editor.fontSiz\""]);
        assert_eq!(p["editor.fontSize"], 14.0);
    }

    #[test]
    fn wrong_types_fall_back_to_the_default_with_a_warning() {
        let p = parse(
            r#"{"theme": "blue", "editor.fontSize": "big", "editor.softWrap": 1,
                "editor.lineHeight": 9, "editor.fontFamily": " "}"#,
        );
        assert_eq!(p.warnings.len(), 5, "{:?}", p.warnings);
        assert!(p.warnings[0].starts_with("\"theme\": expected one of \"system\""));
        assert!(p.warnings[1].contains("a number from 6 to 72"));
        assert_eq!(p["theme"], "system");
        assert_eq!(p["editor.fontSize"], 14.0);
        assert_eq!(p["editor.softWrap"], true);
        assert_eq!(p["editor.lineHeight"], 1.6);
        assert!(p.error.is_none());
    }

    #[test]
    fn syntax_error_gives_defaults_and_a_position() {
        let p = parse("{\n  \"theme\": \"dark\"\n  \"x\": 1\n}");
        let e = p.error.unwrap();
        assert!(e.starts_with("syntax error line 3"), "{e}");
        assert_eq!(p.values, defaults());
        assert!(parse("[1]").error.is_some());
    }

    #[test]
    fn theme_list_and_zen_hint() {
        let p = parse("{}");
        assert_eq!(p["theme"], "system");
        assert!(!p.values.contains_key("theme.light"));
        assert_eq!(p["zen.columnHint"], true);
        let p = parse(r#"{"theme": "solarized-dark", "zen": {"columnHint": false}}"#);
        assert_eq!(p["theme"], "solarized-dark");
        assert_eq!(p["zen.columnHint"], false);
        assert!(p.warnings.is_empty());
        // The old keys warn in `parse`; `parse_current` translates them first.
        let old = r#"{"theme": "dark", "theme.dark": "solarized"}"#;
        assert_eq!(parse(old).warnings.len(), 2);
        let p = parse_current(old);
        assert!(p.warnings.is_empty(), "{:?}", p.warnings);
        assert_eq!(p["theme"], "solarized-dark");
        let s = schema();
        assert_eq!(s["properties"]["theme"]["default"], "system");
        assert!(s["properties"]["theme.dark"].is_null());
        assert_eq!(s["properties"]["zen.columnHint"]["type"], "boolean");
    }

    #[test]
    fn sync_settings() {
        let p = parse("{}");
        assert_eq!(p["sync.scroll"], true);
        assert_eq!(p["preview.cursorMarker"], true);
        let p = parse(r#"{"sync": {"scroll": false}, "preview.cursorMarker": false}"#);
        assert_eq!(p["sync.scroll"], false);
        assert_eq!(p["preview.cursorMarker"], false);
        let s = schema();
        assert_eq!(s["properties"]["sync.scroll"]["type"], "boolean");
        assert_eq!(s["properties"]["preview.cursorMarker"]["default"], true);
    }

    #[test]
    fn preview_settings() {
        let p = parse("{}");
        assert_eq!(p["preview.toc"], true);
        assert_eq!(p["preview.justify"], true);
        assert_eq!(p["preview.language"], "en");
        assert_eq!(p["preview.minimap"], true);
        assert_eq!(p["preview.singleKeyShortcuts"], true);
        let p = parse(r#"{"preview": {"toc": false, "language": "fr"}, "preview.justify": "yes"}"#);
        assert_eq!(p["preview.toc"], false);
        assert_eq!(p["preview.language"], "fr");
        assert_eq!(p["preview.justify"], true);
        assert_eq!(p.warnings.len(), 1, "{:?}", p.warnings);
        assert_eq!(
            parse(r#"{"preview.language": ""}"#)["preview.language"],
            "en"
        );
    }

    #[test]
    fn auto_save_delay() {
        assert_eq!(parse("{}")["files.autoSaveDelay"], 1000.0);
        assert_eq!(
            parse(r#"{"files.autoSaveDelay": 3000}"#)["files.autoSaveDelay"],
            3000.0
        );
        let p = parse(r#"{"files": {"autoSaveDelay": 50}}"#);
        assert_eq!(p["files.autoSaveDelay"], 1000.0);
        assert_eq!(p.warnings.len(), 1, "{:?}", p.warnings);
        let schema = schema();
        assert_eq!(
            schema["properties"]["files.autoSaveDelay"]["minimum"],
            200.0
        );
        assert_eq!(
            schema["properties"]["files.autoSaveDelay"]["maximum"],
            60000.0
        );
    }

    #[test]
    fn editor_display_settings() {
        let p = parse("{}");
        assert_eq!(p["editor.wrapColumn"], 100.0);
        assert_eq!(p["editor.rulers"], json!([]));
        assert_eq!(p["editor.renderWhitespace"], "trailing");
        assert_eq!(p["editor.tabSize"], 2.0);
        assert_eq!(p["editor.insertSpaces"], true);
        assert_eq!(p["editor.headingSizes"], false);
        assert_eq!(p["editor.cursorBlinking"], "blink");
        let p = parse(
            r#"{"editor": {"rulers": [80, 100], "wrapColumn": 0, "renderWhitespace": "all"}}"#,
        );
        assert!(p.warnings.is_empty(), "{:?}", p.warnings);
        assert_eq!(p["editor.rulers"], json!([80, 100]));
        assert_eq!(p["editor.wrapColumn"], 0);
        let p = parse(r#"{"editor.rulers": [80.5], "editor.tabSize": 0}"#);
        assert_eq!(p.warnings.len(), 2, "{:?}", p.warnings);
        assert!(p.warnings[0].contains("a list of columns"));
        assert_eq!(p["editor.rulers"], json!([]));
        let s = schema();
        assert_eq!(s["properties"]["editor.rulers"]["items"]["type"], "integer");
    }

    #[test]
    fn insert_trigger_is_two_or_three_characters_or_off() {
        assert_eq!(parse("{}")["editor.insertTrigger"], ";;");
        for ok in ["", "//", ";;;", "éé"] {
            let p = parse(&format!(r#"{{"editor.insertTrigger": "{ok}"}}"#));
            assert!(p.warnings.is_empty(), "{ok}: {:?}", p.warnings);
            assert_eq!(p["editor.insertTrigger"], ok);
        }
        for bad in [";", ";;;;", "; "] {
            let p = parse(&format!(r#"{{"editor.insertTrigger": "{bad}"}}"#));
            assert_eq!(p.warnings.len(), 1, "{bad}: {:?}", p.warnings);
            assert_eq!(p["editor.insertTrigger"], ";;");
        }
    }

    #[test]
    fn rich_settings() {
        assert_eq!(parse("{}")["rich.enabled"], true);
        assert_eq!(parse("{}")["defaultView"], "rich");
        let p = parse(r#"{"rich": {"enabled": false}, "defaultView": "rich"}"#);
        assert_eq!(p["rich.enabled"], false);
        assert_eq!(p["rich.slashMenu"], true);
        assert_eq!(p["rich.revealAll"], false);
        assert_eq!(p["defaultView"], "rich");
        assert!(p.warnings.is_empty(), "{:?}", p.warnings);
        let s = schema();
        assert_eq!(s["properties"]["rich.enabled"]["type"], "boolean");
        assert_eq!(
            s["properties"]["defaultView"]["enum"],
            json!(["auto", "editor", "rich", "split", "preview"])
        );
    }

    #[test]
    fn cycle_views_is_a_list_of_distinct_views() {
        assert_eq!(parse("{}")["cycleViews"], json!(["rich", "preview"]));
        let p = parse(r#"{"cycleViews": ["rich", "split", "preview"]}"#);
        assert!(p.warnings.is_empty(), "{:?}", p.warnings);
        assert_eq!(p["cycleViews"], json!(["rich", "split", "preview"]));
        for bad in [r#"[]"#, r#"["rich", "rich"]"#, r#"["zen"]"#, r#""rich""#] {
            let p = parse(&format!(r#"{{"cycleViews": {bad}}}"#));
            assert_eq!(p.warnings.len(), 1, "{bad}: {:?}", p.warnings);
            assert_eq!(p["cycleViews"], json!(["rich", "preview"]));
        }
        let s = schema();
        assert_eq!(s["properties"]["cycleViews"]["items"]["enum"], json!(VIEWS));
    }

    #[test]
    fn finder_settings() {
        let p = parse("{}");
        assert_eq!(p["finder.defaultMode"], "browse");
        assert_eq!(p["finder.showGitignored"], false);
        assert_eq!(p["finder.showTrackedDotFolders"], false);
        assert_eq!(p["finder.showDotFiles"], false);
        assert_eq!(p["finder.extraExtensions"], json!([]));
        let p = parse(r#"{"finder": {"showGitignored": true, "extraExtensions": ["txt", "MDX"]}}"#);
        assert!(p.warnings.is_empty(), "{:?}", p.warnings);
        assert!(p.bool("finder.showGitignored"));
        assert_eq!(p.texts("finder.extraExtensions"), ["txt", "MDX"]);
        for bad in [
            r#"[".txt"]"#,
            r#"["a/b"]"#,
            r#"[""]"#,
            r#"["a b"]"#,
            "[1]",
            r#""txt""#,
        ] {
            let p = parse(&format!(r#"{{"finder.extraExtensions": {bad}}}"#));
            assert_eq!(p.warnings.len(), 1, "{bad}: {:?}", p.warnings);
            assert!(p.warnings[0].contains("without the dot"));
            assert_eq!(p["finder.extraExtensions"], json!([]));
        }
        let s = schema();
        assert_eq!(
            s["properties"]["finder.extraExtensions"]["items"]["type"],
            "string"
        );
    }

    #[test]
    fn new_file_is_short_and_holds_no_setting() {
        let text = new_file();
        assert_eq!(parse(&text), Parsed::defaults());
        assert!(text.lines().count() < 10);
        // The first change written into it.
        let text = jsonc::set_key(&text, "editor.fontSize", "16").unwrap();
        let p = parse(&text);
        assert!(p.error.is_none() && p.warnings.is_empty(), "{p:?}");
        assert_eq!(p.values["editor.fontSize"], json!(16));
    }

    #[test]
    fn defaults_document_lists_every_setting() {
        let text = defaults_document();
        let root: Map<String, Value> = serde_json::from_str(&jsonc::strip(&text)).unwrap();
        // `14` in the text, `14.0` in `DEFS`.
        let shown = |m: &Map<String, Value>| {
            m.iter()
                .map(|(k, v)| (k.clone(), show(v)))
                .collect::<Vec<_>>()
        };
        let (mut got, mut want) = (shown(&root), shown(&defaults()));
        got.sort();
        want.sort();
        assert_eq!(got, want);
        let p = parse(&text);
        assert!(p.error.is_none() && p.warnings.is_empty(), "{p:?}");
        for d in DEFS {
            let line = format!("\n  \"{}\": ", d.key);
            assert_eq!(text.matches(&line).count(), 1, "{}", d.key);
        }
        // Each setting under its own section, sections in order.
        let mut from = 0;
        for (i, (id, title)) in SECTIONS.iter().enumerate() {
            let at = text.find(&format!("  // ── {title} ──\n")).unwrap();
            assert!(at > from, "{title}");
            from = at;
            let end = SECTIONS.get(i + 1).map_or(text.len(), |(_, next)| {
                text.find(&format!("  // ── {next} ──\n")).unwrap()
            });
            for d in DEFS.iter().filter(|d| d.section() == *id) {
                assert!(
                    text[at..end].contains(&format!("\n  \"{}\": ", d.key)),
                    "{}",
                    d.key
                );
            }
        }
        for line in text.lines().filter(|l| l.trim_start().starts_with("//")) {
            assert!(line.chars().count() <= COMMENT_WIDTH, "{line}");
        }
        assert!(text.contains("  //   \"github-dark\": GitHub dark\n"));
        assert!(text.contains("  // Takes a number from 6 to 72.\n  \"editor.fontSize\": 14,\n"));
    }

    #[test]
    fn schema_lists_every_setting() {
        let s = schema();
        for d in DEFS {
            let p = &s["properties"][d.key];
            assert_eq!(p["default"], d.kind.default_value());
            let section = p["section"].as_str().unwrap();
            assert!(
                SECTIONS.iter().any(|(id, _)| *id == section),
                "{}: section {section}",
                d.key
            );
            for e in [p, &p["items"]] {
                let Some(values) = e["enum"].as_array() else {
                    continue;
                };
                let labels = e["enumDescriptions"].as_array().unwrap();
                assert_eq!(labels.len(), values.len(), "{}: one label a value", d.key);
                assert!(labels.iter().all(|l| l.as_str() != Some("")), "{}", d.key);
            }
        }
        assert_eq!(s["properties"]["theme"]["enum"], json!(THEMES));
        assert_eq!(s["properties"]["theme"]["section"], "general");
        assert_eq!(s["properties"]["app.keepRunning"]["section"], "general");
        for (id, title) in SECTIONS {
            assert!(!title.is_empty());
            assert!(DEFS.iter().any(|d| d.section() == *id), "{id}: empty");
        }
    }

    /// `tests/settings-schema.json`: the schema the frontend tests validate
    /// with. `UPDATE_SCHEMA=1 cargo test -p pome schema_file` rewrites it.
    #[test]
    fn schema_file_is_current() {
        let mut s = schema();
        // Its default depends on the platform.
        s["properties"]["app.keepRunning"]["default"] = json!(true);
        let text = serde_json::to_string_pretty(&s).unwrap() + "\n";
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/settings-schema.json");
        if std::env::var_os("UPDATE_SCHEMA").is_some() {
            std::fs::write(&path, &text).unwrap();
        }
        let current = std::fs::read_to_string(&path).unwrap_or_default();
        assert!(
            current.replace("\r\n", "\n") == text,
            "stale: UPDATE_SCHEMA=1 cargo test -p pome schema_file"
        );
    }

    #[test]
    fn modified_settings_with_their_lines() {
        let list = |text: &str| -> Vec<(&str, String, bool, Option<usize>)> {
            modified(text)
                .unwrap()
                .into_iter()
                .map(|m| (m.key, show(&m.value), m.invalid, m.line))
                .collect()
        };
        assert_eq!(list(""), []);
        // Written with their default, unknown keys, empty groups: not modified.
        assert_eq!(
            list(r#"{"editor.fontSize": 14, "editor.rulers": [], "x": 1, "preview": {}}"#),
            []
        );
        // At the root, nested, wrong.
        let text = "// mine\n{\n  \"editor.tabSize\": \"big\", // t\n  \"editor\": {\n    \"fontSize\": 16\n  },\n\n  \"theme\": \"github-dark\"\n}\n";
        let mut got = list(text);
        got.sort();
        assert_eq!(
            got,
            [
                ("editor.fontSize", "16".into(), false, Some(5)),
                ("editor.tabSize", "\"big\"".into(), true, Some(3)),
                ("theme", "\"github-dark\"".into(), false, Some(8)),
            ]
        );
        let m = modified(text).unwrap();
        assert!(
            m.iter()
                .all(|m| m.default == def(m.key).unwrap().kind.default_value())
        );
        // Twice: the one that counts.
        let twice = |a: &str, b: &str| {
            list(&format!(
                "{{ \"editor\": {{ \"fontSize\": {a} }},\n\"editor.fontSize\": {b} }}"
            ))
        };
        let font =
            |v: &str, invalid, line| vec![("editor.fontSize", v.into(), invalid, Some(line))];
        assert_eq!(twice("16", "18"), font("18", false, 2));
        assert_eq!(twice("16", "0"), font("16", false, 1));
        assert_eq!(twice("0", "14"), font("0", true, 1));
        assert_eq!(twice("16", "14"), []);
        // Old theme keys: translated, no line of their own.
        assert_eq!(
            list("{\n\"theme\": \"dark\" }"),
            [("theme", "\"github-dark\"".into(), false, Some(2))]
        );
        assert!(modified("{ nope").unwrap_err().contains("syntax error"));
    }

    #[test]
    fn modified_settings_reset_one_by_one() {
        let mut text = "{\n  // look\n  \"theme\": \"solarized-dark\", // dark\n  \"editor\": {\n    // big\n    \"fontSize\": 18\n  },\n  \"cycleViews\": [\n    \"zen\"\n  ]\n}\n".to_owned();
        for left in (0..3).rev() {
            let key = modified(&text).unwrap()[0].key;
            text = jsonc::remove_key(&text, key).unwrap();
            assert_eq!(modified(&text).unwrap().len(), left, "{text}");
        }
        assert_eq!(parse(&text), Parsed::defaults());
        assert_eq!(text, "{\n  // look\n  \"editor\": {\n    // big\n  }\n}\n");
    }

    /// The cases shared with `app/src/settings-validate.test.ts`.
    #[test]
    fn shared_cases() {
        let cases: Vec<Value> =
            serde_json::from_str(include_str!("../tests/settings-cases.json")).unwrap();
        for c in &cases {
            let name = c["name"].as_str().unwrap();
            let p = parse(c["text"].as_str().unwrap());
            let problems = c["problems"].as_array().unwrap();
            let expected: Vec<&str> = problems
                .iter()
                .map(|x| x["message"].as_str().unwrap())
                .collect();
            let got: Vec<&str> = p.error.iter().chain(&p.warnings).map(|m| &**m).collect();
            assert_eq!(got, expected, "{name}");
            for x in problems {
                match x["key"].as_str() {
                    None => assert!(p.error.is_some(), "{name}"),
                    Some(key) => {
                        let severity = match def(key) {
                            Some(d) => {
                                assert_eq!(p[key], d.kind.default_value(), "{name}");
                                "error"
                            }
                            None => "warning",
                        };
                        assert_eq!(x["severity"], severity, "{name}");
                    }
                }
            }
        }
    }

    #[test]
    fn load_missing_and_broken_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        assert_eq!(load(&path), (Parsed::defaults(), None));
        std::fs::write(&path, "{ nope").unwrap();
        let (p, hash) = load(&path);
        assert!(p.error.unwrap().starts_with("settings.json: syntax error"));
        assert!(hash.is_some());
    }
}
