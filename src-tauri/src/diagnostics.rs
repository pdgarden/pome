//! "Copy Diagnostics" (EDITOR_SPEC §13.6): what a bug report needs, as plain
//! text — pome's version, OS and architecture, webview version, the settings
//! that differ from their defaults, how many user keybindings, where the log
//! is. Never a document path or content (settings hold neither).

use crate::settings::Modified;

pub struct Facts {
    pub version: String,
    pub os: String,
    pub arch: String,
    pub webview: String,
    /// The settings that differ from their defaults (`settings::modified`).
    pub settings: Vec<Modified>,
    pub keybindings: usize,
    pub log_dir: String,
}

/// The report.
pub fn text(f: &Facts) -> String {
    let mut changed: Vec<String> = f
        .settings
        .iter()
        // A wrong value isn't used: its setting has its default.
        .filter(|m| !m.invalid)
        .map(|m| format!("  {}: {}", m.key, m.value))
        .collect();
    changed.sort();
    let changed = if changed.is_empty() {
        "  (none)".to_owned()
    } else {
        changed.join("\n")
    };
    format!(
        "pome {}\nOS: {} ({})\nWebview: {}\nSettings changed from their defaults:\n{changed}\nUser keybindings: {}\nLog folder: {}\n",
        f.version, f.os, f.arch, f.webview, f.keybindings, f.log_dir
    )
}

/// `macOS 26.0.1`, `Windows`, `Linux`.
fn os_name() -> String {
    #[cfg(target_os = "macos")]
    {
        let v = std::process::Command::new("sw_vers")
            .arg("-productVersion")
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .map(|s| s.trim().to_owned())
            .unwrap_or_default();
        format!("macOS {v}").trim().to_owned()
    }
    #[cfg(not(target_os = "macos"))]
    {
        std::env::consts::OS.to_owned()
    }
}

/// `Developer: Copy Diagnostics`: the report, also put on the clipboard.
#[tauri::command]
pub fn copy_diagnostics(
    service: tauri::State<'_, crate::app_commands::SettingsService>,
    keys: tauri::State<'_, crate::keybindings::KeybindingsService>,
) -> Result<String, String> {
    let report = text(&Facts {
        version: env!("CARGO_PKG_VERSION").to_owned(),
        os: os_name(),
        arch: std::env::consts::ARCH.to_owned(),
        webview: tauri::webview_version().unwrap_or_else(|e| format!("unknown ({e})")),
        settings: service.modified().unwrap_or_default(),
        keybindings: keys.current().entries.len(),
        log_dir: crate::logs::dir()
            .map(|d| d.to_string_lossy().into_owned())
            .unwrap_or_else(|| "(log not open)".into()),
    });
    let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    clipboard
        .set_text(report.clone())
        .map_err(|e| e.to_string())?;
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn facts() -> Facts {
        Facts {
            version: "0.1.0".into(),
            os: "macOS 26.0".into(),
            arch: "aarch64".into(),
            webview: "21622.1".into(),
            settings: Vec::new(),
            keybindings: 0,
            log_dir: "/L/logs".into(),
        }
    }

    #[test]
    fn defaults_only() {
        let t = text(&facts());
        assert!(t.starts_with("pome 0.1.0\nOS: macOS 26.0 (aarch64)\nWebview: 21622.1\n"));
        assert!(t.contains("defaults:\n  (none)\n"));
        assert!(t.contains("User keybindings: 0\nLog folder: /L/logs\n"));
    }

    #[test]
    fn changed_settings_only_and_no_document_path() {
        let mut f = facts();
        f.settings = crate::settings::modified(
            r#"{ "theme": "github-dark", "editor": { "fontSize": 16.0 }, "editor.tabSize": "x" }"#,
        )
        .unwrap();
        f.keybindings = 3;
        let t = text(&f);
        assert!(
            t.contains("  editor.fontSize: 16.0\n  theme: \"github-dark\"\n"),
            "{t}"
        );
        assert!(!t.contains("tabBar") && !t.contains("tabSize"));
        assert!(t.contains("User keybindings: 3"));
        // Only the log folder is a path.
        assert_eq!(t.matches('/').count(), 2, "{t}");
    }
}
