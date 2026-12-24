//! Native menus (EDITOR_SPEC §10, macOS): App, File, Edit, Selection, View,
//! Go, Window, Help. Items are command ids of the frontend's registry with a
//! menu label (a static list here); a click emits `run-command` to the
//! focused window, which runs it if its `when` holds there (else nothing: the
//! items stay enabled, decision 23).
//!
//! Shortcuts: the frontend sends its effective keymap (`set_menu_keys`) and
//! the items get them as accelerators (in place). The page sees a key first
//! (WebKit hands key equivalents to the web content before the menu), so the
//! keybinding dispatcher still decides; the menu only fires for keys the
//! page left alone. Check items (the views, Zen §6, the settings' toggles
//! §11) show the focused window's state, which it sends with
//! `set_menu_checks`; View → Rich and Reveal All Markers are in the menu only
//! while that state lists them (setting `rich.enabled`, Rich §3).
//! Clipboard items stay native (`copy:`…), so they work in
//! the editor, the preview and dialogs alike.

use crate::state::StateStore;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, PoisonError};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Wry};

/// A menu entry.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Entry {
    /// A command id and its menu label.
    Cmd(&'static str, &'static str),
    /// A command with a checkmark (the focused window's view, Zen, a setting).
    Check(&'static str, &'static str),
    Sep,
    /// An AppKit item (About, Services, Hide, Copy…).
    Native(Native),
    /// File → Open Recent: the closed folders, the recent files and "Clear
    /// Recently Opened".
    Recent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Native {
    About,
    Services,
    Hide,
    HideOthers,
    ShowAll,
    Cut,
    Copy,
    Paste,
    Minimize,
    Zoom,
    Fullscreen,
    BringAllToFront,
}

use Entry::{Check, Cmd, Native as N, Recent, Sep};

/// The View items of Rich, in menu order: shown only while the focused
/// window's checks list them.
const RICH_IDS: [&str; 2] = ["view.rich", "rich.toggleRevealAll"];

/// Our Quit (asks once for every window, `quit.rs`).
pub const QUIT_ID: &str = "app.quit";
/// Open Recent items: this prefix + the file's path.
const RECENT_PREFIX: &str = "recent:";
/// … + the folder's path.
const RECENT_FOLDER_PREFIX: &str = "recent-folder:";
/// Opens a window itself, so it is done here with no window (keep running).
const REOPEN_CLOSED_ID: &str = "window.reopenClosed";
/// "Clear Recently Opened" (done here: it works with no window too).
const CLEAR_RECENT_ID: &str = "recent-clear";

/// Commands that make sense with no window (keep running, §13.1): chosen
/// then, they open a window (running the command in it, unless opening the
/// window was the point).
const WINDOWLESS: &[(&str, bool)] = &[
    ("file.new", false),
    ("window.new", false),
    ("file.open", true),
    ("file.quickOpen", true),
    ("file.newInFolder", true),
    ("file.openRecent", true),
    ("settings.open", true),
    ("settings.change", true),
    ("settings.showModified", true),
    ("settings.reset", true),
    ("settings.openDefaults", true),
    ("settings.openKeybindings", true),
    ("help.shortcuts", true),
    ("help.guide", true),
    ("help.shortcutsSheet", true),
    ("palette.open", true),
];

/// The menu bar, menus in order.
pub fn model() -> Vec<(&'static str, Vec<Entry>)> {
    vec![
        (
            "pome",
            vec![
                N(Native::About),
                Sep,
                Cmd("settings.open", "Settings…"),
                Cmd("settings.change", "Change Setting…"),
                Cmd("settings.showModified", "Modified Settings"),
                Cmd("settings.reset", "Reset Setting to Default…"),
                Cmd("settings.openDefaults", "Default Settings"),
                Cmd("settings.openKeybindings", "Keyboard Shortcuts (JSON)"),
                Sep,
                Cmd("app.installCli", "Install ‘pome’ Command in PATH"),
                Cmd("app.uninstallCli", "Uninstall ‘pome’ Command"),
                Sep,
                N(Native::Services),
                Sep,
                N(Native::Hide),
                N(Native::HideOthers),
                N(Native::ShowAll),
                Sep,
                Cmd(QUIT_ID, "Quit pome"),
            ],
        ),
        (
            "File",
            vec![
                Cmd("file.new", "New File"),
                Cmd("file.newInFolder", "New File in Folder…"),
                Cmd("window.new", "New Window"),
                Sep,
                Cmd("file.open", "Open…"),
                Cmd("file.quickOpen", "Go to File…"),
                Recent,
                Cmd("tab.reopenClosed", "Reopen Closed Tab"),
                Cmd("window.openFolder", "Open Other Folder…"),
                Sep,
                Cmd("file.save", "Save"),
                Cmd("file.saveAs", "Save As…"),
                Sep,
                Cmd("file.reveal", "Reveal in Finder"),
                Cmd("file.copyPath", "Copy Path"),
                Cmd("file.copyRelativePath", "Copy Relative Path"),
                Sep,
                Cmd("file.reopenWithEncoding", "Reopen with Encoding…"),
                Cmd("file.toggleEol", "Toggle Line Endings LF / CRLF"),
                Sep,
                Cmd("preview.print", "Print…"),
                Sep,
                Cmd("file.close", "Close Tab"),
                Cmd("window.close", "Close Window"),
            ],
        ),
        (
            "Edit",
            vec![
                Cmd("edit.undo", "Undo"),
                Cmd("edit.redo", "Redo"),
                Sep,
                N(Native::Cut),
                N(Native::Copy),
                N(Native::Paste),
                Sep,
                Cmd("edit.find", "Find"),
                Cmd("edit.replace", "Replace"),
                Cmd("edit.findNext", "Find Next"),
                Cmd("edit.findPrevious", "Find Previous"),
                Sep,
                Cmd("edit.toggleComment", "Toggle Comment"),
                Cmd("editor.changeIndentation", "Indentation…"),
                Sep,
                Cmd("preview.find", "Find in Preview"),
            ],
        ),
        (
            "Selection",
            vec![
                Cmd("edit.selectAll", "Select All"),
                Cmd("selection.expand", "Expand Selection"),
                Cmd("selection.shrink", "Shrink Selection"),
                Cmd("selection.selectLine", "Select Line"),
                Sep,
                Cmd("edit.duplicateLineUp", "Copy Line Up"),
                Cmd("edit.duplicateLineDown", "Copy Line Down"),
                Cmd("edit.moveLineUp", "Move Line Up"),
                Cmd("edit.moveLineDown", "Move Line Down"),
                Sep,
                Cmd("selection.addCursorAbove", "Add Cursor Above"),
                Cmd("selection.addCursorBelow", "Add Cursor Below"),
                Cmd("selection.splitIntoLines", "Add Cursors to Line Ends"),
                Cmd("selection.addNextOccurrence", "Add Next Occurrence"),
                Cmd("selection.selectAllOccurrences", "Select All Occurrences"),
            ],
        ),
        (
            "View",
            vec![
                Cmd("palette.open", "Command Palette…"),
                Sep,
                Check("view.editor", "Editor"),
                Check("view.rich", "Rich"),
                Check("view.split", "Split"),
                Check("view.preview", "Preview"),
                Check("view.toggleZen", "Zen"),
                Cmd("view.swapSides", "Swap Editor and Preview"),
                Cmd("view.toggleOrientation", "Toggle Split Orientation"),
                Sep,
                Check("view.toggleOutline", "Outline"),
                Check("view.toggleScrollSync", "Scroll Sync"),
                Check("view.toggleWordWrap", "Word Wrap"),
                Check("view.toggleLineNumbers", "Line Numbers"),
                Check("view.toggleHeadingSizes", "Heading Sizes"),
                Check("view.toggleWhitespace", "Whitespace"),
                Check("rich.toggleRevealAll", "Reveal All Markers in Rich"),
                Cmd("view.toggleStatusBar", "Toggle Status Bar"),
                Sep,
                Cmd("view.zoomIn", "Zoom In"),
                Cmd("view.zoomOut", "Zoom Out"),
                Cmd("view.zoomReset", "Reset Zoom"),
                Sep,
                Cmd("theme.cycle", "Toggle Light / Dark"),
                Sep,
                Cmd("preview.toggleToc", "Preview Table of Contents"),
                Cmd("preview.toggleMinimap", "Preview Minimap"),
                Cmd("preview.reload", "Reload Preview"),
                Sep,
                N(Native::Fullscreen),
            ],
        ),
        (
            "Go",
            vec![
                Cmd("go.back", "Back"),
                Cmd("go.forward", "Forward"),
                Sep,
                Cmd("edit.goToLine", "Go to Line…"),
                Cmd("edit.goToHeading", "Go to Heading…"),
                Cmd("go.nextHeading", "Next Heading"),
                Cmd("go.previousHeading", "Previous Heading"),
                Cmd("edit.followLink", "Follow Link"),
                Cmd("edit.jumpToBracket", "Go to Matching Bracket"),
                Cmd("preview.reveal", "Reveal in Preview"),
                Sep,
                Cmd("tab.next", "Next Tab"),
                Cmd("tab.previous", "Previous Tab"),
                Cmd("tab.showAll", "Show All Tabs…"),
            ],
        ),
        (
            "Window",
            vec![
                N(Native::Minimize),
                N(Native::Zoom),
                Sep,
                Cmd("window.switch", "Switch Window…"),
                Cmd("window.previous", "Previous Window"),
                Cmd("window.next", "Next Window"),
                Cmd(REOPEN_CLOSED_ID, "Reopen Closed Window"),
                Sep,
                Cmd("tab.moveLeft", "Move Tab Left"),
                Cmd("tab.moveRight", "Move Tab Right"),
                Sep,
                N(Native::BringAllToFront),
            ],
        ),
        (
            "Help",
            vec![
                Cmd("help.guide", "pome Guide"),
                Cmd("help.shortcuts", "Keyboard Shortcuts"),
                Cmd("help.shortcutsSheet", "Keyboard Shortcuts Sheet"),
                Sep,
                Cmd("help.checkForUpdates", "Check for Updates…"),
                Sep,
                Cmd("app.copyDiagnostics", "Copy Diagnostics"),
                Cmd("app.openLogFolder", "Open Log Folder"),
            ],
        ),
    ]
}

/// Accelerators by command id (Tauri format), as last sent by a window, and
/// the menu's command items (updated in place: a rebuilt menu bar would lose
/// the window list AppKit keeps in the Window menu).
#[derive(Default)]
pub struct MenuKeys(Mutex<Keys>);

#[derive(Default)]
struct Keys {
    accels: HashMap<String, String>,
    items: Vec<MenuItem<Wry>>,
    checks: Vec<CheckMenuItem<Wry>>,
    /// The focused window's check states (`set_menu_checks`).
    checked: HashMap<String, bool>,
    /// File → Open Recent (refilled by `refresh_recent`).
    recent: Option<Submenu<Wry>>,
    /// The `RICH_IDS` items: their menu and position, and whether they are in it.
    rich: Vec<RichItem>,
}

struct RichItem {
    menu: Submenu<Wry>,
    item: CheckMenuItem<Wry>,
    position: usize,
    shown: bool,
}

struct Built {
    menu: Menu<Wry>,
    items: Vec<MenuItem<Wry>>,
    checks: Vec<CheckMenuItem<Wry>>,
    recent: Option<Submenu<Wry>>,
    rich: Vec<RichItem>,
    /// The Window and Help submenus.
    special: Vec<Submenu<Wry>>,
}

/// The menu bar, its command items, and the Window / Help submenus.
fn build(app: &AppHandle) -> tauri::Result<Built> {
    let menu = Menu::new(app)?;
    let mut items = Vec::new();
    let mut checks = Vec::new();
    let mut special = Vec::new();
    let mut recent = None;
    let mut rich = Vec::new();
    for (title, entries) in model() {
        let sub = Submenu::new(app, title, true)?;
        for (position, e) in entries.into_iter().enumerate() {
            match e {
                Cmd(id, label) => {
                    let accel = (id == QUIT_ID).then_some("CmdOrCtrl+Q");
                    let item = MenuItem::with_id(app, id, label, true, accel)?;
                    sub.append(&item)?;
                    items.push(item);
                }
                Check(id, label) => {
                    let item = CheckMenuItem::with_id(app, id, label, true, false, None::<&str>)?;
                    sub.append(&item)?;
                    if RICH_IDS.contains(&id) {
                        rich.push(RichItem {
                            menu: sub.clone(),
                            item: item.clone(),
                            position,
                            shown: true,
                        });
                    }
                    checks.push(item);
                }
                Sep => sub.append(&PredefinedMenuItem::separator(app)?)?,
                N(n) => sub.append(&native(app, n)?)?,
                Recent => {
                    let r = Submenu::new(app, "Open Recent", true)?;
                    sub.append(&r)?;
                    recent = Some(r);
                }
            }
        }
        menu.append(&sub)?;
        if title == "Window" || title == "Help" {
            special.push(sub);
        }
    }
    Ok(Built {
        menu,
        items,
        checks,
        recent,
        rich,
        special,
    })
}

fn native(app: &AppHandle, n: Native) -> tauri::Result<PredefinedMenuItem<Wry>> {
    match n {
        Native::About => PredefinedMenuItem::about(app, Some("About pome"), None),
        Native::Services => PredefinedMenuItem::services(app, None),
        Native::Hide => PredefinedMenuItem::hide(app, None),
        Native::HideOthers => PredefinedMenuItem::hide_others(app, None),
        Native::ShowAll => PredefinedMenuItem::show_all(app, None),
        Native::Cut => PredefinedMenuItem::cut(app, None),
        Native::Copy => PredefinedMenuItem::copy(app, None),
        Native::Paste => PredefinedMenuItem::paste(app, None),
        Native::Minimize => PredefinedMenuItem::minimize(app, None),
        Native::Zoom => PredefinedMenuItem::maximize(app, Some("Zoom")),
        Native::Fullscreen => PredefinedMenuItem::fullscreen(app, None),
        Native::BringAllToFront => PredefinedMenuItem::bring_all_to_front(app, None),
    }
}

/// The menu bar (macOS), without accelerators until a window sends its keys.
pub fn install(app: &AppHandle) -> tauri::Result<()> {
    if !cfg!(target_os = "macos") {
        return Ok(());
    }
    let Built {
        menu,
        items,
        checks,
        recent,
        mut rich,
        special,
    } = build(app)?;
    // Out of the menu until a window has Rich on.
    for r in &mut rich {
        r.menu.remove(&r.item)?;
        r.shown = false;
    }
    app.set_menu(menu)?;
    // Once in the menu bar: AppKit lists the windows in the Window menu.
    #[cfg(target_os = "macos")]
    for sub in &special {
        if sub.text()? == "Window" {
            sub.set_as_windows_menu_for_nsapp()?;
        } else {
            sub.set_as_help_menu_for_nsapp()?;
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = special;
    {
        let state = app.state::<MenuKeys>();
        let mut keys = state.0.lock().unwrap_or_else(PoisonError::into_inner);
        keys.items = items;
        keys.checks = checks;
        keys.recent = recent;
        keys.rich = rich;
    }
    refresh_recent(app);
    app.on_menu_event(|app, event| {
        match action(event.id().as_ref()) {
            Action::Quit => crate::quit::request_quit(app),
            Action::File(path) => crate::requests::open_recent(app, path),
            Action::Folder(path) => {
                let path = std::path::PathBuf::from(path);
                in_background(app, move |app| {
                    if !crate::recent::open_folder(app, &path) {
                        crate::logs::warn("open recent: the folder is gone");
                    }
                });
            }
            Action::ClearRecent => crate::recent::clear(app),
            Action::Command(id) => {
                run_in_focused(app, id);
                // AppKit toggled the checkmark on the click: the window's state
                // decides (it sends it again if the command changed it).
                restore_check(app, id);
            }
            Action::None => {}
        }
    });
    Ok(())
}

/// What a menu item does, from its id.
#[derive(Debug, PartialEq, Eq)]
enum Action<'a> {
    Quit,
    /// Open Recent: a file, a folder.
    File(&'a str),
    Folder(&'a str),
    ClearRecent,
    Command(&'a str),
    /// AppKit's own items.
    None,
}

fn action(id: &str) -> Action<'_> {
    if id == QUIT_ID {
        Action::Quit
    } else if let Some(path) = id.strip_prefix(RECENT_PREFIX) {
        Action::File(path)
    } else if let Some(path) = id.strip_prefix(RECENT_FOLDER_PREFIX) {
        Action::Folder(path)
    } else if id == CLEAR_RECENT_ID {
        Action::ClearRecent
    } else if id.contains('.') {
        Action::Command(id)
    } else {
        Action::None
    }
}

/// Runs `f` off the main thread (it reads the disk).
fn in_background(app: &AppHandle, f: impl FnOnce(&AppHandle) + Send + 'static) {
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("pome-recent".into())
        .spawn(move || f(&app));
    if let Err(e) = spawned {
        crate::logs::warn(&format!("open recent thread: {e}"));
    }
}

/// `~/x/a.md` for a path under the home folder.
fn tilde(path: &str) -> String {
    match std::env::var("HOME") {
        Ok(home) if !home.is_empty() && path.starts_with(&format!("{home}/")) => {
            format!("~{}", &path[home.len()..])
        }
        _ => path.to_owned(),
    }
}

/// The last `refresh_recent` asked for: the older ones give up.
static REFRESH: AtomicU64 = AtomicU64::new(0);

/// Refills File → Open Recent (after a file is opened or saved, a window
/// opens, closes or changes root, or the list is cleared). The disk is read
/// in the background, the menu changed on the main thread.
pub fn refresh_recent(app: &AppHandle) {
    if !cfg!(target_os = "macos") {
        return;
    }
    let asked = REFRESH.fetch_add(1, Ordering::AcqRel) + 1;
    let current = move || REFRESH.load(Ordering::Acquire) == asked;
    in_background(app, move |app| {
        if !current() {
            return;
        }
        let list = crate::recent::list(app);
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            if current() {
                fill_recent(&handle, &list);
            }
        });
    });
}

fn fill_recent(app: &AppHandle, list: &crate::recent::Recent) {
    let state = app.state::<MenuKeys>();
    let recent = state
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .recent
        .clone();
    let Some(sub) = recent else {
        return;
    };
    // Also what isn't listed (open or missing folders…).
    let clearable = app.state::<StateStore>().has_recent();
    let folders = list.folders.iter().map(|f| f.path.as_str()).collect();
    let files = list.files.iter().map(String::as_str).collect();
    let groups: [(&str, Vec<&str>); 2] = [(RECENT_FOLDER_PREFIX, folders), (RECENT_PREFIX, files)];
    let fill = || -> tauri::Result<()> {
        for item in sub.items()? {
            sub.remove(&item)?;
        }
        for (prefix, paths) in &groups {
            for p in paths {
                // A lone `&` would mark a mnemonic and disappear.
                let label = tilde(p).replace('&', "&&");
                let id = format!("{prefix}{p}");
                sub.append(&MenuItem::with_id(app, id, label, true, None::<&str>)?)?;
            }
            if !paths.is_empty() {
                sub.append(&PredefinedMenuItem::separator(app)?)?;
            }
        }
        sub.append(&MenuItem::with_id(
            app,
            CLEAR_RECENT_ID,
            "Clear Recently Opened",
            clearable,
            None::<&str>,
        )?)?;
        Ok(())
    };
    if let Err(e) = fill() {
        crate::logs::warn(&format!("open recent menu: {e}"));
    }
}

/// §10: menus call commands, in the focused window (else the last focused).
fn run_in_focused(app: &AppHandle, id: &str) {
    let windows = app.webview_windows();
    let target = windows
        .values()
        .find(|w| w.is_focused().unwrap_or(false))
        .map(|w| w.label().to_owned())
        .or_else(|| app.state::<crate::windows::Windows>().last_focused());
    if id == "help.checkForUpdates" && target.is_none() {
        // Opens the browser: no window needed.
        if let Err(e) = crate::app_commands::open_releases_page() {
            crate::logs::warn(&format!("releases page: {e}"));
        }
    } else if let Some(label) = target {
        let _ = app.emit_to(
            tauri::EventTarget::webview_window(&label),
            "run-command",
            id,
        );
    } else if id == REOPEN_CLOSED_ID {
        // Nothing to reopen: nothing happens, there is no window to say it in.
        in_background(app, |app| {
            crate::recent::reopen_closed(app);
        });
    } else if let Some((_, run)) = WINDOWLESS.iter().find(|(c, _)| *c == id) {
        crate::requests::windowless(app, run.then_some(id));
    }
}

/// The effective shortcuts of the menu's commands (Tauri accelerator
/// strings): the items' accelerators are updated when they change.
#[tauri::command]
pub fn set_menu_keys(
    app: AppHandle,
    state: tauri::State<'_, MenuKeys>,
    keys: HashMap<String, String>,
) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Ok(());
    }
    let _ = app;
    let mut current = state.0.lock().unwrap_or_else(PoisonError::into_inner);
    if current.accels == keys {
        return Ok(());
    }
    for item in &current.items {
        let id = item.id().as_ref();
        if id == QUIT_ID {
            continue;
        }
        let accel = keys.get(id).map(String::as_str);
        // A key the menu can't show is left off (the keymap still has it).
        if item.set_accelerator(accel).is_err() {
            let _ = item.set_accelerator(None::<&str>);
        }
    }
    for item in &current.checks {
        let accel = keys.get(item.id().as_ref()).map(String::as_str);
        if item.set_accelerator(accel).is_err() {
            let _ = item.set_accelerator(None::<&str>);
        }
    }
    current.accels = keys;
    Ok(())
}

/// The checkmarks of the focused window (§6, §11): its view, Zen and the
/// settings' toggles, sent when they change and when it gains focus.
#[tauri::command]
pub fn set_menu_checks(
    state: tauri::State<'_, MenuKeys>,
    checks: HashMap<String, bool>,
) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Ok(());
    }
    let mut current = state.0.lock().unwrap_or_else(PoisonError::into_inner);
    // In menu order: an item's position counts the ones before it.
    for r in &mut current.rich {
        let want = checks.contains_key(r.item.id().as_ref());
        if want != r.shown {
            let done = if want {
                r.menu.insert(&r.item, r.position)
            } else {
                r.menu.remove(&r.item)
            };
            if done.is_ok() {
                r.shown = want;
            }
        }
    }
    for item in &current.checks {
        if let Some(&on) = checks.get(item.id().as_ref()) {
            let _ = item.set_checked(on);
        }
    }
    current.checked = checks;
    Ok(())
}

/// Puts back the stored state of a check item AppKit just toggled.
fn restore_check(app: &AppHandle, id: &str) {
    let state = app.state::<MenuKeys>();
    let keys = state.0.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(item) = keys.checks.iter().find(|i| i.id().as_ref() == id) {
        let _ = item.set_checked(keys.checked.get(id).copied().unwrap_or(false));
    }
}

/// Every command id of the menus (tests check they are registered).
#[cfg(test)]
fn command_ids() -> Vec<&'static str> {
    model()
        .into_iter()
        .flat_map(|(_, es)| es)
        .filter_map(|e| match e {
            Cmd(id, _) | Check(id, _) if id != QUIT_ID => Some(id),
            _ => None,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn menus_of_the_spec_in_order_without_duplicates() {
        let titles: Vec<_> = model().into_iter().map(|(t, _)| t).collect();
        assert_eq!(
            titles,
            [
                "pome",
                "File",
                "Edit",
                "Selection",
                "View",
                "Go",
                "Window",
                "Help"
            ]
        );
        let ids = command_ids();
        let mut seen = std::collections::HashSet::new();
        for id in &ids {
            assert!(seen.insert(*id), "{id} twice");
            assert!(id.contains('.'), "{id}: menu ids are commands");
        }
        assert!(ids.contains(&"window.new"));
    }

    #[test]
    fn item_ids() {
        let path = "/Users/zoé/a: b/recent:été";
        let (file, folder) = (
            format!("{RECENT_PREFIX}{path}"),
            format!("{RECENT_FOLDER_PREFIX}{path}"),
        );
        assert_eq!(action(&file), Action::File(path));
        assert_eq!(action(&folder), Action::Folder(path));
        assert_eq!(action(CLEAR_RECENT_ID), Action::ClearRecent);
        assert_eq!(action(QUIT_ID), Action::Quit);
        assert_eq!(action("file.new"), Action::Command("file.new"));
        assert_eq!(action("42"), Action::None);
    }

    #[test]
    fn menu_ids_are_registered_commands() {
        // Every id must be registered by the frontend (main.ts / edit-commands.ts).
        let sources = [
            include_str!("../../app/src/main.ts"),
            include_str!("../../app/src/edit-commands.ts"),
        ]
        .concat();
        for id in command_ids() {
            assert!(
                sources.contains(&format!("'{id}'")),
                "menu command {id} isn't registered"
            );
        }
    }
}
