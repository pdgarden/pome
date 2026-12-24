//! pome app shell (Tauri 2): a window with the editor and the live preview,
//! the file from the command line passed with the first IPC call, safe files
//! (§4.2), settings and state read in parallel with webview startup (§13.1).

mod app_commands;
mod assets;
mod cli;
mod diagnostics;
mod document;
mod file_commands;
mod files;
mod finder;
mod fonts;
#[cfg(target_os = "macos")]
mod install;
mod instance;
mod jsonc;
mod keybindings;
mod links;
mod logs;
mod menu;
mod open;
mod os_open;
mod perf;
mod preview;
mod quit;
mod recent;
mod requests;
mod resources;
mod settings;
mod state;
mod theme_migration;
mod window;
#[cfg(target_os = "macos")]
mod window_cycle;
mod windows;

use app_commands::{Notice, Notices, SettingsService};
use cli::{Action, Cli};
use file_commands::FileState;
use files::backup::Backups;
use instance::Request;
use open::Opened;
use requests::{Initial, Waits};
use serde::Serialize;
use serde_json::Value;
use state::StateStore;
use std::path::Path;
use std::sync::atomic::Ordering;
use std::sync::{Mutex, PoisonError};
use tauri::Manager;
use windows::Windows;

/// What a window opens with (`initial_document`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenRequest {
    /// One tab each, in order; `active` (an index), else the last one, is active.
    documents: Vec<Opened>,
    active: Option<usize>,
    /// Root folder of the window (§4.1).
    root: String,
    /// Run once the window is up (`file.quickOpen` for `pome dir/`, a menu
    /// command chosen with no window open).
    command: Option<String>,
    /// Open maximized (the last closed window was, §4.1).
    maximized: bool,
    /// `debug.perf` on: the frontend sends its timings to the log.
    debug_perf: bool,
    settings: settings::Parsed,
    /// `keybindings.json` entries (checked and merged by the frontend).
    keybindings: keybindings::Parsed,
    /// Split ratio, orientation, sides.
    layout: Option<Value>,
    /// Palette commands, most recently used first.
    recent_commands: Vec<String>,
    /// Find queries, most recent first.
    find_history: Vec<String>,
    /// UI zoom factor (§13.5), 1 when never changed.
    zoom: f64,
    /// Toasts raised before the page was up (state / settings errors).
    notices: Vec<Notice>,
    /// macOS: "Install `pome` command" is available.
    can_install_cli: bool,
}

#[tauri::command]
fn initial_document(
    window: tauri::WebviewWindow,
    settings: tauri::State<'_, SettingsService>,
    keys: tauri::State<'_, keybindings::KeybindingsService>,
    store: tauri::State<'_, StateStore>,
    notices: tauri::State<'_, Notices>,
) -> Result<OpenRequest, String> {
    logs::info(&format!("initial_document served ({})", window.label()));
    let initial = requests::initial_for(window.app_handle(), window.label())
        .ok_or_else(|| format!("no document for window {}", window.label()))?;
    let snapshot = store.snapshot();
    Ok(OpenRequest {
        documents: initial.docs,
        active: initial.active,
        root: initial.root.to_string_lossy().into_owned(),
        command: initial.command,
        maximized: initial.maximized,
        layout: snapshot.layout,
        recent_commands: snapshot.recent_commands,
        find_history: snapshot.find_history,
        zoom: snapshot.zoom.unwrap_or(1.0),
        debug_perf: perf::enabled(),
        settings: settings.current(),
        keybindings: keys.current(),
        notices: notices.take(),
        can_install_cli: cfg!(target_os = "macos"),
    })
}

/// Timings line from the frontend, written to the `debug.perf` log; `at` =
/// when it happened (epoch ms).
#[tauri::command]
fn perf_log(line: String, at: Option<f64>) {
    perf::log_at(at, &line);
}

/// Parses the command line; `--help` / `--version` / bad arguments end the
/// process here.
fn command_line(args: &[String], cwd: &Path) -> Option<Cli> {
    match cli::parse(args.to_vec(), cwd, cli::kind_on_disk) {
        Ok(Action::Open(cli)) => Some(cli),
        Ok(Action::SuggestIgnore(s)) => {
            suggest_ignore(&s);
            None
        }
        Ok(Action::Help) => {
            print!("{}", cli::USAGE);
            None
        }
        Ok(Action::Version) => {
            println!("pome {}", env!("CARGO_PKG_VERSION"));
            None
        }
        Err(e) => {
            eprintln!("pome: {e}\n\n{}", cli::USAGE);
            std::process::exit(2);
        }
    }
}

/// `pome --suggest-ignore` (FINDER_SPEC §5.2): the report on stdout, its
/// summary on stderr; no app, no window. Exits 1 if the folder can't be read.
fn suggest_ignore(s: &cli::SuggestIgnore) {
    use finder::ignore_suggest::report;
    let root = match s.folder.canonicalize() {
        Ok(r) if r.is_dir() => r,
        Ok(_) => {
            eprintln!("pome: {} isn't a folder", s.folder.display());
            std::process::exit(1);
        }
        Err(e) => {
            eprintln!("pome: {}: {e}", s.folder.display());
            std::process::exit(1);
        }
    };
    // The user's `finder.*` settings, from the file the app reads.
    let rules = match dirs::config_dir() {
        Some(config) => {
            let (parsed, _) = settings::load(&settings::dir(&config).join(settings::FILE_NAME));
            if let Some(e) = &parsed.error {
                eprintln!("pome: {e}");
            }
            finder::filter::Rules::from_settings(&parsed)
        }
        None => finder::filter::Rules::default(),
    };
    let r = report(&root, rules, &s.thresholds);
    print!("{}", r.stdout(s.paths_only));
    eprint!("{}", r.stderr(&root, &s.thresholds));
}

/// The command side (§3): forward to the running app, or start one in the
/// background and forward to it. `None` = this process becomes the app
/// (foreground: dev builds, no terminal), with its own request.
fn forward_or_become_app(cli: &Cli, args: Vec<String>, cwd: std::path::PathBuf) -> Option<Request> {
    let (stdin, stdin_lossy) = if cli.stdin {
        match instance::read_stdin(std::io::stdin().lock()) {
            Ok((s, lossy)) => (Some(s), lossy),
            Err(e) => {
                eprintln!("pome: {e}");
                std::process::exit(1);
            }
        }
    } else {
        (None, false)
    };
    let req = Request {
        cwd,
        args,
        stdin,
        stdin_lossy,
    };
    if let Some(stream) = instance::connect() {
        std::process::exit(instance::forward(stream, &req, cli.wait));
    }
    let foreground = !cli::should_detach() && !cli.wait && req.stdin.is_none();
    if foreground {
        return Some(req);
    }
    if let Err(e) = cli::launch_background(cli.debug_perf || perf::forced()) {
        eprintln!("pome: couldn't start the app ({e})");
        std::process::exit(1);
    }
    match instance::connect_retry(std::time::Duration::from_secs(20)) {
        Some(stream) => std::process::exit(instance::forward(stream, &req, cli.wait)),
        None => {
            eprintln!("pome: the app didn't start");
            std::process::exit(1);
        }
    }
}

/// The geometry of the window used last (§4.1): size and position while
/// normal, and whether it is maximized. Not while quitting: each closing
/// window hands the focus to the next one, which would win.
fn record_geometry(window: &tauri::Window) {
    if requests::QUITTING.load(Ordering::Acquire)
        || !window.is_visible().unwrap_or(false)
        || window.is_minimized().unwrap_or(true)
        || window.is_fullscreen().unwrap_or(true)
    {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    window.state::<StateStore>().set_window_maximized(maximized);
    if maximized {
        return;
    }
    let (Ok(scale), Ok(pos), Ok(size)) = (
        window.scale_factor(),
        window.outer_position(),
        window.inner_size(),
    ) else {
        return;
    };
    let p = pos.to_logical::<f64>(scale);
    let z = size.to_logical::<f64>(scale);
    window.state::<StateStore>().set_window(state::Geometry {
        x: p.x,
        y: p.y,
        width: z.width,
        height: z.height,
    });
}

/// The socket claimed by this app (removed at exit).
static SOCKET: Mutex<Option<std::path::PathBuf>> = Mutex::new(None);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    logs::init(perf::forced());
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cwd = std::env::current_dir().unwrap_or_default();
    let Some(cli) = command_line(&args, &cwd) else {
        return;
    };
    let request = if cli.background {
        None
    } else {
        match forward_or_become_app(&cli, args, cwd) {
            Some(r) => Some(r),
            None => return,
        }
    };
    // This process is the app: claim the socket before anything slow, so a
    // `pome` typed meanwhile waits for it instead of starting another one.
    let listener = match instance::bind() {
        Ok(Some(l)) => Some(l),
        Ok(None) => {
            // Another app won the race: hand it the request.
            if let (Some(req), Some(stream)) = (&request, instance::connect()) {
                std::process::exit(instance::forward(stream, req, false));
            }
            return;
        }
        Err(e) => {
            logs::warn(&format!("single instance unavailable: {e}"));
            None
        }
    };
    if let Some(l) = &listener {
        *SOCKET.lock().unwrap_or_else(PoisonError::into_inner) = Some(l.path().to_path_buf());
    }
    logs::info(&format!("main (pome {})", env!("CARGO_PKG_VERSION")));
    run_app(request, listener);
}

fn run_app(request: Option<Request>, listener: Option<instance::Listener>) {
    let listener = Mutex::new(listener);
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(preview::RenderService::markdown())
        .manage(resources::ResourceRoots::default())
        .manage(Notices::default())
        .manage(Initial::default())
        .manage(Windows::default())
        .manage(Waits::default())
        .manage(quit::DirtyDocs::default())
        .manage(menu::MenuKeys::default())
        .manage(finder::registry::Registry::default())
        .register_asynchronous_uri_scheme_protocol(resources::SCHEME, |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let label = ctx.webview_label().to_owned();
            tauri::async_runtime::spawn_blocking(move || {
                let roots_of = |doc: &str| app.state::<resources::ResourceRoots>().get(&label, doc);
                responder.respond(resources::respond(roots_of, &request));
            });
        })
        .on_page_load(|webview, payload| {
            let event = match payload.event() {
                tauri::webview::PageLoadEvent::Started => "started",
                tauri::webview::PageLoadEvent::Finished => "finished",
            };
            logs::info(&format!("page load {event} ({})", webview.label()));
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
                record_geometry(window);
            }
            tauri::WindowEvent::Focused(true) => {
                window.state::<Windows>().focused(window.label());
                record_geometry(window);
            }
            tauri::WindowEvent::Destroyed => window_destroyed(window),
            _ => {}
        })
        .setup(move |app| {
            let handle = app.handle().clone();
            logs::install_panic_hook(move || handle.state::<Notices>().panicked(&handle));
            let data = app.path().app_data_dir()?;
            #[cfg(target_os = "macos")]
            if let Ok(home) = app.path().home_dir() {
                window_cycle::install(app.handle(), &home);
            }
            // Settings first: `debug.perf` decides what the log keeps.
            let service = SettingsService::load(settings::dir(&app.path().config_dir()?));
            app_commands::apply_perf(&service.current());
            logs::open(&data.join("logs"));
            logs::info("setup");
            if let Some(e) = &service.current().error {
                // The windows show it with the settings (one toast, removed once fixed).
                logs::warn(e);
            }
            if let Some((n, show)) = service.take_migration_notice() {
                logs::info(&n.message);
                if show {
                    app.state::<Notices>().notify(app.handle(), n);
                }
            }
            service.watch(app.handle());
            let keys = keybindings::KeybindingsService::load(&service.dir);
            keys.watch(app.handle());
            app.manage(keys);
            app.manage(service);
            let handle = app.handle().clone();
            let store = StateStore::open(data.join(state::FILE_NAME), move |m| {
                app_commands::report(&handle, m);
            });
            app.manage(store);
            logs::info("settings and state read");
            app.manage(FileState::new(Backups::new(data.join("backups"))));
            menu::install(app.handle())?;
            if let Some(req) = request {
                if os_open::should_hold(&req, cli::has_terminal()) {
                    // Maybe launched by the OS to open files (`os_open.rs`).
                    os_open::hold(req);
                } else {
                    requests::handle(app.handle(), req, None);
                    logs::info("document read");
                }
            }
            if let Some(l) = listener
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .take()
            {
                let handle = app.handle().clone();
                l.serve(move |req, conn| requests::handle(&handle, req, Some(conn)));
            }
            if app.handle().state::<Windows>().is_empty() {
                // `--background`: the command that started us forwards its
                // request now; give up if it never comes (it was killed).
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(30));
                    if handle.state::<Windows>().is_empty() {
                        logs::warn("no request after a background start: exiting");
                        handle.exit(0);
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            initial_document,
            perf_log,
            open::open_documents,
            open::close_document,
            open::open_disk_version,
            requests::open_paths,
            requests::request_opened,
            requests::new_window,
            requests::detach_tab,
            quit::set_dirty_documents,
            quit::quit_cancelled,
            menu::set_menu_keys,
            menu::set_menu_checks,
            finder::commands::set_window_root,
            finder::commands::finder_query,
            finder::commands::finder_preview,
            finder::commands::finder_status,
            finder::commands::finder_path,
            finder::commands::finder_open_external,
            finder::commands::finder_create,
            finder::commands::finder_place,
            finder::commands::finder_history,
            finder::commands::finder_record,
            requests::open_in_new_window,
            keybindings::open_keybindings,
            diagnostics::copy_diagnostics,
            recent::recent_folders,
            recent::open_recent_folder,
            recent::reopen_closed_window,
            recent::clear_recent,
            file_commands::save_document,
            file_commands::read_document,
            file_commands::write_backup,
            file_commands::remove_backup,
            preview::render_preview,
            window::set_document_state,
            window::list_windows,
            window::window_bar,
            window::move_window_in_bar,
            window::focus_window,
            app_commands::update_setting,
            app_commands::reset_setting,
            app_commands::modified_settings,
            app_commands::settings_schema,
            fonts::list_fonts,
            app_commands::open_settings,
            app_commands::open_default_settings,
            app_commands::save_file_state,
            app_commands::save_layout,
            app_commands::save_folder_tabs,
            app_commands::save_zoom,
            file_commands::editorconfig_for,
            app_commands::add_recent_command,
            app_commands::add_closed_tab,
            app_commands::add_find_query,
            preview::document_headings,
            preview::emoji_shortcodes,
            preview::emoji_list,
            app_commands::log_message,
            app_commands::open_log_folder,
            app_commands::help_document,
            app_commands::open_releases_page,
            app_commands::install_cli,
            app_commands::uninstall_cli,
            links::open_url,
            links::reveal_path,
            assets::save_pasted_image,
            assets::import_dropped_files,
            assets::list_folder,
            assets::markdown_file_headings,
            assets::clipboard_text,
            assets::copy_text,
        ])
        .build(tauri::generate_context!());
    let app = match app {
        Ok(app) => app,
        Err(e) => {
            logs::error(&format!("startup failed: {e}"));
            panic!("error while starting pome: {e}");
        }
    };
    app.run(|app, event| match event {
        tauri::RunEvent::Ready => {
            quit::install_terminate_hook(app);
            os_open::ready(app);
        }
        // Finder "Open With", `open file.md`, a drop on the Dock icon (§15).
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Opened { urls } => {
            logs::info(&format!("open event: {} url(s)", urls.len()));
            os_open::opened(app, &urls);
        }
        // The last window closed (no exit code): keep running (§13.1).
        tauri::RunEvent::ExitRequested {
            code: None, api, ..
        } if keep_running(app) => {
            logs::info("last window closed: keep running");
            api.prevent_exit();
        }
        // The Dock icon clicked with no window: as a launch from it.
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } if app.state::<Windows>().is_empty() => {
            requests::from_dock(app);
        }
        tauri::RunEvent::Exit => {
            app.state::<Waits>().quit_all();
            quit::keep_last_folder(app);
            app.state::<StateStore>().flush();
            if let Some(p) = SOCKET.lock().unwrap_or_else(PoisonError::into_inner).take() {
                instance::remove_socket(&p);
            }
            logs::info("exit");
        }
        _ => {}
    });
}

/// `app.keepRunning` (§13.1), unless the app is quitting.
fn keep_running(app: &tauri::AppHandle) -> bool {
    !requests::QUITTING.load(Ordering::Acquire)
        && app
            .state::<SettingsService>()
            .current()
            .bool("app.keepRunning")
}

/// A window is gone: its documents are no longer watched or served; the
/// `--wait` callers of its tabs are released (2 if the app is quitting).
fn window_destroyed(window: &tauri::Window) {
    let label = window.label();
    window.state::<FileState>().unwatch_window(label);
    window
        .state::<resources::ResourceRoots>()
        .remove_window(label);
    window.state::<Initial>().remove(label);
    window.state::<quit::DirtyDocs>().remove(label);
    let ids = window.state::<Windows>().remove(label);
    // After the window is forgotten: a query still running can't bring its root back.
    window.state::<finder::registry::Registry>().release(label);
    window::emit_windows(window.app_handle());
    let code = if requests::QUITTING.load(Ordering::Acquire) {
        2
    } else {
        // Its folder can be reopened now.
        menu::refresh_recent(window.app_handle());
        0
    };
    window.state::<Waits>().closed(&ids, code);
}
