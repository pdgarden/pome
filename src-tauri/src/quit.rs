//! Quitting (EDITOR_SPEC §4.2): menu Quit, `Cmd+Q` and the Dock's Quit ask
//! once, listing the unsaved documents of every window (Save All / Don't
//! Save / Cancel); then each window closes itself (`quit` event), saving
//! first if asked. `--wait` callers still waiting get exit 2.
//!
//! The windows keep Rust told of their dirty documents
//! (`set_dirty_documents`), so the question needs no round trip. On macOS the
//! Dock's Quit (and logout) send `terminate:` to the app, which tao doesn't
//! intercept: `applicationShouldTerminate:` is added to its app delegate and
//! answers "cancel", starting this flow instead.

use crate::requests::QUITTING;
use crate::state::StateStore;
use crate::windows::Windows;
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock, PoisonError};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::{
    DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult,
};

/// Dirty document names per window label.
#[derive(Default)]
pub struct DirtyDocs(Mutex<HashMap<String, Vec<String>>>);

impl DirtyDocs {
    pub fn set(&self, label: &str, names: Vec<String>) {
        let mut m = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if names.is_empty() {
            m.remove(label);
        } else {
            m.insert(label.to_owned(), names);
        }
    }

    pub fn remove(&self, label: &str) {
        self.set(label, Vec::new());
    }

    /// Every dirty document, windows in `order` (most recently focused first).
    pub fn all(&self, order: &[String]) -> Vec<String> {
        let m = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        order
            .iter()
            .filter_map(|l| m.get(l))
            .flatten()
            .cloned()
            .collect()
    }
}

/// The quit question is on screen.
static ASKING: AtomicBool = AtomicBool::new(false);

/// What windows do when the app quits.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum QuitMode {
    /// Nothing unsaved.
    Close,
    /// "Save All": save, then close (a failed / cancelled save stops it).
    Save,
    /// "Don't Save".
    Discard,
}

/// The question, for `n` documents (one name per line).
pub fn question(names: &[String]) -> String {
    let what = if names.len() == 1 {
        "1 document".to_owned()
    } else {
        format!("{} documents", names.len())
    };
    let list: Vec<String> = names.iter().map(|n| format!("• {n}")).collect();
    format!(
        "Do you want to save the changes you made to {what}?\n\n{}\n\n\
         Your changes will be lost if you don’t save them.",
        list.join("\n")
    )
}

/// Quit asked (menu, `Cmd+Q`, Dock): asks once if anything is unsaved.
pub fn request_quit(app: &AppHandle) {
    if ASKING.swap(true, Ordering::AcqRel) {
        return;
    }
    let order: Vec<String> = app
        .state::<Windows>()
        .order()
        .into_iter()
        .map(|w| w.label)
        .collect();
    if order.is_empty() {
        app.exit(0);
        return;
    }
    let dirty = app.state::<DirtyDocs>().all(&order);
    if dirty.is_empty() {
        ASKING.store(false, Ordering::Release);
        finish(app, QuitMode::Close);
        return;
    }
    let handle = app.clone();
    app.dialog()
        .message(question(&dirty))
        .title("pome")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::YesNoCancelCustom(
            "Save All".into(),
            "Don’t Save".into(),
            "Cancel".into(),
        ))
        .show_with_result(move |r| {
            ASKING.store(false, Ordering::Release);
            let mode = match r {
                MessageDialogResult::Yes => QuitMode::Save,
                MessageDialogResult::No => QuitMode::Discard,
                MessageDialogResult::Custom(l) if l == "Save All" => QuitMode::Save,
                MessageDialogResult::Custom(l) if l == "Don’t Save" => QuitMode::Discard,
                _ => return,
            };
            finish(&handle, mode);
        });
}

/// Root of the window focused when the app quit.
static LAST_ROOT: Mutex<Option<PathBuf>> = Mutex::new(None);

/// At exit: the windows closed in any order, the focused one's folder is the
/// last used (a launch from the Dock opens it, §3).
pub fn keep_last_folder(app: &AppHandle) {
    let root = LAST_ROOT
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take();
    if let Some(root) = root.filter(|_| QUITTING.load(Ordering::Acquire)) {
        app.state::<StateStore>()
            .raise_folder(&root.to_string_lossy());
    }
}

/// Every window closes itself (`quit` event, handled in `main.ts`).
fn finish(app: &AppHandle, mode: QuitMode) {
    *LAST_ROOT.lock().unwrap_or_else(PoisonError::into_inner) = app
        .state::<Windows>()
        .order()
        .into_iter()
        .next()
        .map(|w| w.root);
    QUITTING.store(true, Ordering::Release);
    crate::logs::info(&format!("quit ({mode:?})"));
    let _ = app.emit("quit", mode);
}

/// A window couldn't close (a save failed or was cancelled): the app stays.
#[tauri::command]
pub fn quit_cancelled() {
    QUITTING.store(false, Ordering::Release);
}

#[tauri::command]
pub fn set_dirty_documents(
    window: tauri::WebviewWindow,
    dirty: tauri::State<'_, DirtyDocs>,
    names: Vec<String>,
) {
    dirty.set(window.label(), names);
}

static APP: OnceLock<AppHandle> = OnceLock::new();

/// macOS: the Dock's Quit and logout go through `request_quit` (call once
/// the app has launched, on the main thread).
#[cfg(target_os = "macos")]
pub fn install_terminate_hook(app: &AppHandle) {
    use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
    use objc2::{class, msg_send, sel};

    /// `- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)sender`
    unsafe extern "C-unwind" fn should_terminate(
        _this: *mut AnyObject,
        _cmd: Sel,
        _sender: *mut AnyObject,
    ) -> usize {
        if let Some(app) = APP.get() {
            request_quit(app);
        }
        0 // NSTerminateCancel: the windows close themselves, then the app exits
    }

    if APP.set(app.clone()).is_err() {
        return;
    }
    // SAFETY: main thread (RunEvent::Ready); `sharedApplication` and
    // `delegate` are plain getters. The method is added to the delegate's
    // class (tao's, which doesn't implement it) with the AppKit signature
    // `Q@:@` (NSUInteger return, id self, SEL, id sender).
    unsafe {
        let ns_app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
        if ns_app.is_null() {
            return;
        }
        let delegate: *mut AnyObject = msg_send![ns_app, delegate];
        if delegate.is_null() {
            crate::logs::warn("no app delegate: the Dock's Quit won't ask");
            return;
        }
        let cls = (*delegate).class() as *const AnyClass as *mut AnyClass;
        let imp: Imp = std::mem::transmute::<
            unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject) -> usize,
            Imp,
        >(should_terminate);
        let added = objc2::ffi::class_addMethod(
            cls,
            sel!(applicationShouldTerminate:),
            imp,
            c"Q@:@".as_ptr(),
        );
        if !added.as_bool() {
            crate::logs::warn("applicationShouldTerminate: already defined");
        }
    }
}

#[cfg(not(target_os = "macos"))]
pub fn install_terminate_hook(app: &AppHandle) {
    let _ = APP.set(app.clone());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dirty_documents_of_all_windows_in_focus_order() {
        let d = DirtyDocs::default();
        d.set("w-1", vec!["a.md — x".into()]);
        d.set("w-2", vec!["b.md — y".into(), "Untitled-1".into()]);
        let order = ["w-2".to_owned(), "w-1".to_owned(), "w-3".to_owned()];
        assert_eq!(d.all(&order), ["b.md — y", "Untitled-1", "a.md — x"]);
        d.set("w-2", vec![]);
        d.remove("w-1");
        assert!(d.all(&order).is_empty());
    }

    #[test]
    fn question_lists_every_document() {
        let q = question(&["a.md".into()]);
        assert!(q.contains("1 document?") && q.contains("• a.md"));
        let q = question(&["a.md".into(), "b.md".into()]);
        assert!(q.contains("2 documents?") && q.contains("• a.md\n• b.md"));
    }
}
