//! macOS "Move focus to next window" (EDITOR_SPEC §4.1). AppKit cycles an
//! app's windows itself, but the webview claims every `Cmd+…` key
//! (`performKeyEquivalent:` answers YES) so the shortcut never reaches it.
//! pome reads the user's shortcut (`com.apple.symbolichotkeys`, hotkey 27;
//! `Cmd+\`` when unset), watches key presses with a local event monitor
//! (before the webview) and cycles its windows; `Shift` added goes back.
//! Windows / Linux: the OS switches windows, nothing to do.

use plist::Value;
use std::path::Path;

/// `NSEventModifierFlags` bits the shortcut can use.
const SHIFT: u64 = 1 << 17;
const CONTROL: u64 = 1 << 18;
const OPTION: u64 = 1 << 19;
const COMMAND: u64 = 1 << 20;
const MODIFIERS: u64 = SHIFT | CONTROL | OPTION | COMMAND;

/// Virtual key code of the `` ` `` key (ANSI); macOS's default for hotkey 27.
const GRAVE: u16 = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Hotkey {
    pub key_code: u16,
    pub modifiers: u64,
}

/// The "next window" shortcut from `com.apple.symbolichotkeys`; `None` when
/// disabled. An absent entry means the default `Cmd+\``.
pub fn parse(prefs: Option<&Value>) -> Option<Hotkey> {
    let default = Some(Hotkey {
        key_code: GRAVE,
        modifiers: COMMAND,
    });
    let Some(entry) = prefs
        .and_then(Value::as_dictionary)
        .and_then(|d| d.get("AppleSymbolicHotKeys"))
        .and_then(Value::as_dictionary)
        .and_then(|d| d.get("27"))
        .and_then(Value::as_dictionary)
    else {
        return default;
    };
    if let Some(enabled) = entry.get("enabled") {
        let on = enabled
            .as_boolean()
            .or_else(|| enabled.as_signed_integer().map(|n| n != 0));
        if on == Some(false) {
            return None;
        }
    }
    let params = entry
        .get("value")
        .and_then(Value::as_dictionary)
        .and_then(|v| v.get("parameters"))
        .and_then(Value::as_array);
    let Some(params) = params else { return default };
    let int = |i: usize| params.get(i).and_then(Value::as_signed_integer);
    match (int(1), int(2)) {
        (Some(code), Some(mods)) => Some(Hotkey {
            key_code: u16::try_from(code).ok()?,
            modifiers: u64::try_from(mods).ok()? & MODIFIERS,
        }),
        _ => default,
    }
}

/// Reads the user's shortcut (at startup: a change applies on next launch).
pub fn read(home: &Path) -> Option<Hotkey> {
    let file = home.join("Library/Preferences/com.apple.symbolichotkeys.plist");
    parse(Value::from_file(file).ok().as_ref())
}

/// `Some(1)` next window, `Some(-1)` previous (the shortcut + `Shift`).
pub fn step(hk: Hotkey, key_code: u16, flags: u64) -> Option<i32> {
    if key_code != hk.key_code {
        return None;
    }
    let flags = flags & MODIFIERS;
    if flags == hk.modifiers {
        Some(1)
    } else if hk.modifiers & SHIFT == 0 && flags == hk.modifiers | SHIFT {
        Some(-1)
    } else {
        None
    }
}

/// Creation order of window labels: `main`, then `w-1`, `w-2`…
fn rank(label: &str) -> u64 {
    label
        .strip_prefix("w-")
        .and_then(|n| n.parse().ok())
        .unwrap_or(0)
}

/// The window `step` places from `current` in creation order (wrapping);
/// `None` with fewer than two windows.
pub fn target(labels: &[String], current: Option<&str>, step: i32) -> Option<String> {
    if labels.len() < 2 {
        return None;
    }
    let mut sorted = labels.to_vec();
    sorted.sort_by_key(|l| (rank(l), l.clone()));
    let n = sorted.len() as i64;
    let at = current
        .and_then(|c| sorted.iter().position(|l| l == c))
        .unwrap_or(0) as i64;
    let to = (at + i64::from(step)).rem_euclid(n) as usize;
    sorted.get(to).cloned()
}

/// Installs the key monitor (main thread, once at startup).
#[cfg(target_os = "macos")]
pub fn install(app: &tauri::AppHandle, home: &Path) {
    use block2::RcBlock;
    use objc2_app_kit::{NSEvent, NSEventMask};
    use std::ptr::NonNull;
    use tauri::Manager;

    let Some(hk) = read(home) else {
        crate::logs::info("next-window shortcut disabled in macOS settings");
        return;
    };
    crate::logs::info(&format!(
        "next-window shortcut: key code {}, modifiers {:#x}",
        hk.key_code, hk.modifiers
    ));
    let app = app.clone();
    let block = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
        // SAFETY: AppKit hands the monitor a live event for this call.
        let e = unsafe { event.as_ref() };
        let flags = e.modifierFlags().0 as u64;
        let Some(step) = step(hk, e.keyCode(), flags) else {
            return event.as_ptr();
        };
        let windows = app.webview_windows();
        let labels: Vec<String> = windows
            .iter()
            .filter(|(_, w)| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false))
            .map(|(l, _)| l.clone())
            .collect();
        let current = windows
            .iter()
            .find(|(_, w)| w.is_focused().unwrap_or(false))
            .map(|(l, _)| l.as_str());
        if let Some(w) = target(&labels, current, step).and_then(|l| app.get_webview_window(&l)) {
            let _ = w.set_focus();
        }
        // Consumed: the webview never sees it.
        std::ptr::null_mut()
    });
    // SAFETY: main thread (setup); the block returns the event or null.
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::KeyDown, &block)
    };
    // The monitor lives as long as the app.
    std::mem::forget(monitor);
}

#[cfg(test)]
mod tests {
    use super::*;
    use plist::Dictionary;

    fn prefs(enabled: bool, params: Option<[i64; 3]>) -> Value {
        let mut value = Dictionary::new();
        if let Some(p) = params {
            value.insert(
                "parameters".into(),
                Value::Array(p.iter().map(|&n| Value::Integer(n.into())).collect()),
            );
        }
        value.insert("type".into(), Value::String("standard".into()));
        let mut e = Dictionary::new();
        e.insert("enabled".into(), Value::Boolean(enabled));
        e.insert("value".into(), Value::Dictionary(value));
        let mut keys = Dictionary::new();
        keys.insert("27".into(), Value::Dictionary(e));
        let mut root = Dictionary::new();
        root.insert("AppleSymbolicHotKeys".into(), Value::Dictionary(keys));
        Value::Dictionary(root)
    }

    #[test]
    fn reads_the_custom_shortcut() {
        // The owner's: Cmd+Shift + the key next to Enter (ISO, code 42).
        let hk = parse(Some(&prefs(true, Some([65535, 42, 1_179_648])))).unwrap();
        assert_eq!(
            hk,
            Hotkey {
                key_code: 42,
                modifiers: COMMAND | SHIFT
            }
        );
    }

    #[test]
    fn default_when_unset_none_when_disabled() {
        let default = Hotkey {
            key_code: GRAVE,
            modifiers: COMMAND,
        };
        assert_eq!(parse(None), Some(default));
        assert_eq!(
            parse(Some(&Value::Dictionary(Dictionary::new()))),
            Some(default)
        );
        assert_eq!(parse(Some(&prefs(true, None))), Some(default));
        assert_eq!(parse(Some(&prefs(false, Some([96, 50, 1_048_576])))), None);
    }

    #[test]
    fn matches_next_and_previous() {
        let def = Hotkey {
            key_code: GRAVE,
            modifiers: COMMAND,
        };
        assert_eq!(step(def, GRAVE, COMMAND), Some(1));
        assert_eq!(step(def, GRAVE, COMMAND | SHIFT), Some(-1));
        assert_eq!(step(def, GRAVE, COMMAND | OPTION), None);
        assert_eq!(step(def, 42, COMMAND), None);
        // Device-dependent bits (left / right keys) are ignored.
        assert_eq!(step(def, GRAVE, COMMAND | 0x8), Some(1));
        // Shift already in the shortcut: no "previous" variant.
        let own = Hotkey {
            key_code: 42,
            modifiers: COMMAND | SHIFT,
        };
        assert_eq!(step(own, 42, COMMAND | SHIFT), Some(1));
        assert_eq!(step(own, 42, COMMAND), None);
    }

    #[test]
    fn cycles_in_creation_order() {
        let l = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let ws = l(&["w-10", "main", "w-2"]);
        assert_eq!(target(&ws, Some("main"), 1).as_deref(), Some("w-2"));
        assert_eq!(target(&ws, Some("w-2"), 1).as_deref(), Some("w-10"));
        assert_eq!(target(&ws, Some("w-10"), 1).as_deref(), Some("main"));
        assert_eq!(target(&ws, Some("main"), -1).as_deref(), Some("w-10"));
        assert_eq!(target(&l(&["main"]), Some("main"), 1), None);
        // No focused window: from the first.
        assert_eq!(target(&ws, None, 1).as_deref(), Some("w-2"));
    }
}
