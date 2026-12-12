//! Window title and, on macOS, the native "edited" dot and represented file
//! (proxy icon in the title bar, Cmd+click path menu).

/// Title is computed by the frontend (`file.md — folder`, `●` when dirty),
/// for the active tab; the edited dot and proxy icon follow it (step 22).
#[tauri::command]
pub fn set_document_state(
    window: tauri::WebviewWindow,
    title: String,
    edited: bool,
    path: Option<String>,
) -> Result<(), String> {
    window.set_title(&title).map_err(|e| e.to_string())?;
    {
        use tauri::Manager;
        let app = window.app_handle();
        if app
            .state::<crate::windows::Windows>()
            .set_shown(window.label(), &title, path.as_deref())
        {
            emit_windows(app);
        }
    }
    #[cfg(target_os = "macos")]
    {
        let w = window.clone();
        window
            .run_on_main_thread(move || macos::set_document(&w, edited, path.as_deref()))
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (edited, path);
    Ok(())
}

#[cfg(target_os = "macos")]
mod macos {
    use objc2_app_kit::NSWindow;
    use objc2_foundation::NSString;

    /// Must run on the main thread.
    pub fn set_document(window: &tauri::WebviewWindow, edited: bool, path: Option<&str>) {
        let Ok(ptr) = window.ns_window() else { return };
        if ptr.is_null() {
            return;
        }
        // SAFETY: Tauri returns the live NSWindow of this webview window; we
        // are on the main thread (run_on_main_thread) and don't keep the ref.
        let ns_window: &NSWindow = unsafe { &*ptr.cast::<NSWindow>() };
        ns_window.setDocumentEdited(edited);
        ns_window.setRepresentedFilename(&NSString::from_str(path.unwrap_or("")));
    }
}

/// One row of "Switch Window…" (§4.1).
#[derive(serde::Serialize)]
pub struct WindowRow {
    pub label: String,
    pub title: String,
    pub root: String,
    /// The window asking.
    pub current: bool,
}

/// The windows, most recently focused first (§4.1, "Switch Window…").
#[tauri::command]
pub fn list_windows(window: tauri::WebviewWindow) -> Vec<WindowRow> {
    use tauri::Manager;
    let app = window.app_handle();
    app.state::<crate::windows::Windows>()
        .order()
        .into_iter()
        .filter_map(|w| {
            let title = app.get_webview_window(&w.label)?.title().ok()?;
            Some(WindowRow {
                current: w.label == window.label(),
                label: w.label,
                title,
                root: w.root.to_string_lossy().into_owned(),
            })
        })
        .collect()
}

/// Brings window `label` to the front with the focus (unminimized).
#[tauri::command]
pub fn focus_window(window: tauri::WebviewWindow, label: String) -> Result<(), String> {
    use tauri::Manager;
    let w = window
        .app_handle()
        .get_webview_window(&label)
        .ok_or_else(|| format!("no window {label}"))?;
    if w.is_minimized().unwrap_or(false) {
        w.unminimize().map_err(|e| e.to_string())?;
    }
    w.show().map_err(|e| e.to_string())?;
    w.set_focus().map_err(|e| e.to_string())
}

/// The window bar's items, in opening order (§4.1, §10).
#[tauri::command]
pub fn window_bar(
    windows: tauri::State<'_, crate::windows::Windows>,
) -> Vec<crate::windows::BarItem> {
    windows.bar()
}

/// A window bar item dragged to index `to` (counted without it, §10):
/// every window's bar follows.
#[tauri::command]
pub fn move_window_in_bar(app: tauri::AppHandle, label: String, to: usize) {
    use tauri::Manager;
    if app
        .state::<crate::windows::Windows>()
        .move_in_bar(&label, to)
    {
        emit_windows(&app);
    }
}

/// Tells every window the window bar's items (a window opened, closed,
/// changed root or active file, §10).
pub fn emit_windows(app: &tauri::AppHandle) {
    use tauri::{Emitter, Manager};
    let items = app.state::<crate::windows::Windows>().bar();
    let _ = app.emit("windows-changed", items);
}
