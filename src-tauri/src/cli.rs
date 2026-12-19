//! Command line (EDITOR_SPEC §3):
//! `pome [options] [path[:line[:col]] | dir/ | -]…`. Several paths open one
//! tab each; a folder opens a window rooted there (its last tabs, §3); `-`
//! reads stdin.
//!
//! The command returns at once: it forwards its request to the running app
//! (`instance.rs`), or starts the app in the background and forwards to it;
//! `--wait` keeps it until the tabs it opened are closed.
//! `--suggest-ignore` prints a report and exits (FINDER_SPEC §5.2).

use crate::finder::ignore_suggest::Thresholds;
use std::io::IsTerminal;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub const USAGE: &str = "\
Usage: pome [options] [path[:line[:col]] | folder | -] ...

Opens markdown files in pome, one tab each (a new file is created on first
save). A folder opens a window rooted there with the tabs it had when it last
closed (or focuses its window); `-` reads stdin into an untitled tab. Without
a path: the same for the current folder.

Options:
  -w, --wait                    wait until the opened tabs are closed
                                (exit 0; 1 if a file can't be opened; 2 if
                                pome quits first): EDITOR=\"pome --wait\"
  -n, --new-window              open in a new window
  -r, --reuse-window            open in the last focused window
  --view editor|rich|split|preview
                                initial view (overrides the remembered one;
                                rich needs the rich.enabled setting)
  --readonly                    open read-only
  --version                     print the version
  --help                        print this help

  --suggest-ignore [folder]     print the big folders to hide in a
                                .pomeignore (current folder by default),
                                one line each, and exit; opens nothing
    --paths                     the .pomeignore lines alone, to pipe:
                                pome --suggest-ignore --paths >> .pomeignore
    --min-files N               big from N listed files (default 20)
    --min-percent P             and P % of the folder's (default 5)
    --narrow P                  a subfolder holding P % of a big folder's
                                files is shown in its place (default 75)
    --limit N                   N folders at most (default 10)
";

/// A file to open, with an optional 1-based cursor position.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpenTarget {
    pub path: PathBuf,
    pub line: Option<u32>,
    pub col: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum View {
    Editor,
    Rich,
    Split,
    Preview,
}

/// What the app was asked to open.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Cli {
    /// One tab each, in order (§3).
    pub targets: Vec<OpenTarget>,
    /// `pome dir/`: the root of an empty window (the first folder given).
    pub folder: Option<PathBuf>,
    /// `pome -`: stdin becomes an untitled tab.
    pub stdin: bool,
    pub view: Option<View>,
    pub readonly: bool,
    pub debug_perf: bool,
    /// `-w`: the command waits until its tabs are closed.
    pub wait: bool,
    /// `-n`: a new window, whatever the roots.
    pub new_window: bool,
    /// `-r`: the last focused window, whatever its root.
    pub reuse_window: bool,
    /// Internal (`--background`): the app starts without a window and waits
    /// for the request its launcher forwards (`instance.rs`).
    pub background: bool,
}

/// Internal flag of the app started by a `pome` command (`Cli::background`).
pub const BACKGROUND: &str = "--background";

/// `pome --suggest-ignore [folder]` (FINDER_SPEC §5.2).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SuggestIgnore {
    /// Absolute, not checked yet.
    pub folder: PathBuf,
    /// `--paths`: the patterns alone.
    pub paths_only: bool,
    pub thresholds: Thresholds,
}

pub const SUGGEST_IGNORE: &str = "--suggest-ignore";

/// Options of `--suggest-ignore` alone.
const SUGGEST_OPTIONS: [&str; 5] = [
    "--paths",
    "--min-files",
    "--min-percent",
    "--narrow",
    "--limit",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Action {
    Open(Cli),
    SuggestIgnore(SuggestIgnore),
    Help,
    Version,
}

/// What a path names on disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Missing,
    File,
    Dir,
}

/// The kind of `path` on the real file system.
pub fn kind_on_disk(path: &Path) -> Kind {
    match std::fs::metadata(path) {
        Ok(m) if m.is_dir() => Kind::Dir,
        Ok(_) => Kind::File,
        Err(_) => Kind::Missing,
    }
}

/// Parses the arguments (program name excluded); paths are resolved against
/// `cwd`, `kind` tells what a path names.
pub fn parse<I>(args: I, cwd: &Path, kind: impl Fn(&Path) -> Kind) -> Result<Action, String>
where
    I: IntoIterator<Item = String>,
{
    let args: Vec<String> = args.into_iter().collect();
    let options_end = args.iter().position(|a| a == "--").unwrap_or(args.len());
    if args[..options_end].iter().any(|a| a == SUGGEST_IGNORE) {
        return parse_suggest_ignore(args, cwd);
    }
    let mut cli = Cli::default();
    let mut args = args.into_iter();
    let mut options = true;
    while let Some(arg) = args.next() {
        if options && arg == "-" {
            cli.stdin = true;
            continue;
        }
        if options && arg.starts_with('-') {
            let (name, inline) = match arg.split_once('=') {
                Some((n, v)) => (n, Some(v.to_owned())),
                None => (arg.as_str(), None),
            };
            match name {
                "--" => options = false,
                "-h" | "--help" => return Ok(Action::Help),
                "-v" | "--version" => return Ok(Action::Version),
                "--readonly" => cli.readonly = true,
                "-w" | "--wait" => cli.wait = true,
                "-n" | "--new-window" => cli.new_window = true,
                "-r" | "--reuse-window" => cli.reuse_window = true,
                BACKGROUND => cli.background = true,
                crate::perf::FLAG => cli.debug_perf = true,
                "--view" => {
                    let v = inline
                        .or_else(|| args.next())
                        .ok_or("--view needs a value: editor, rich, split or preview")?;
                    cli.view = Some(match v.as_str() {
                        "editor" => View::Editor,
                        "rich" => View::Rich,
                        "split" => View::Split,
                        "preview" => View::Preview,
                        _ => {
                            return Err(format!(
                                "--view {v}: expected editor, rich, split or preview"
                            ));
                        }
                    });
                }
                _ if SUGGEST_OPTIONS.contains(&name) => {
                    return Err(format!("{name} goes with {SUGGEST_IGNORE}"));
                }
                // macOS adds a process serial number when launched by the Finder (old systems).
                _ if name.starts_with("-psn_") => {}
                // Combined short flags (`-nw`), as in `code`.
                _ if is_short_group(name) => {
                    for c in name[1..].chars() {
                        match c {
                            'w' => cli.wait = true,
                            'n' => cli.new_window = true,
                            'r' => cli.reuse_window = true,
                            _ => return Err(format!("unknown option -{c} in {name}")),
                        }
                    }
                }
                _ => return Err(format!("unknown option {name}")),
            }
            continue;
        }
        if arg.is_empty() {
            continue;
        }
        let (path, line, col) = split_position(&arg, |p| kind(&cwd.join(p)) != Kind::Missing);
        let path = absolute(&cwd.join(path));
        if line.is_none() && kind(&path) == Kind::Dir {
            // The first folder roots the window; files still open in it.
            cli.folder.get_or_insert(path);
            continue;
        }
        cli.targets.push(OpenTarget { path, line, col });
    }
    if cli.new_window && cli.reuse_window {
        return Err("-n and -r can't be used together".into());
    }
    Ok(Action::Open(cli))
}

/// `pome --suggest-ignore [options] [folder]`: one folder at most, the
/// current one by default.
fn parse_suggest_ignore(args: Vec<String>, cwd: &Path) -> Result<Action, String> {
    let mut t = Thresholds::default();
    let mut paths_only = false;
    let mut folder: Option<PathBuf> = None;
    let mut options = true;
    let mut args = args.into_iter();
    while let Some(arg) = args.next() {
        if options && arg.starts_with('-') && arg != "-" {
            let (name, inline) = match arg.split_once('=') {
                Some((n, v)) => (n, Some(v.to_owned())),
                None => (arg.as_str(), None),
            };
            let mut value = |min: u32, max: u32| -> Result<u32, String> {
                let v = inline
                    .clone()
                    .or_else(|| args.next())
                    .ok_or(format!("{name} needs a number"))?;
                v.parse::<u32>()
                    .ok()
                    .filter(|n| (min..=max).contains(n))
                    .ok_or(format!("{name} {v}: expected a number from {min} to {max}"))
            };
            match name {
                "--" => options = false,
                "-h" | "--help" => return Ok(Action::Help),
                SUGGEST_IGNORE => {}
                "--paths" => paths_only = true,
                "--min-files" => t.min_files = value(1, u32::MAX)?,
                "--min-percent" => t.min_percent = value(0, 100)?,
                "--narrow" => t.narrow = value(1, 100)?,
                "--limit" => t.limit = value(1, u32::MAX)? as usize,
                _ => return Err(format!("{name} can't be used with {SUGGEST_IGNORE}")),
            }
            continue;
        }
        if folder.is_some() {
            return Err(format!("{SUGGEST_IGNORE} takes one folder"));
        }
        folder = Some(absolute(&cwd.join(&arg)));
    }
    Ok(Action::SuggestIgnore(SuggestIgnore {
        folder: folder.unwrap_or_else(|| absolute(cwd)),
        paths_only,
        thresholds: t,
    }))
}

/// `-nw`: single dash, only flag letters.
fn is_short_group(name: &str) -> bool {
    name.len() > 2
        && !name.starts_with("--")
        && name[1..].chars().all(|c| matches!(c, 'w' | 'n' | 'r'))
}

/// Splits `file.md:42:7` into its path and position. A trailing `:N` is a
/// position only if it parses as a number, and an argument naming an existing
/// file is always taken literally (a file may be called `notes:2`).
pub fn split_position(
    arg: &str,
    exists: impl Fn(&str) -> bool,
) -> (String, Option<u32>, Option<u32>) {
    if exists(arg) {
        return (arg.to_owned(), None, None);
    }
    let num = |s: &str| -> Option<u32> {
        (!s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
            .then(|| s.parse().ok())
            .flatten()
    };
    let mut parts = arg.rsplitn(3, ':');
    let last = parts.next().unwrap_or_default();
    let middle = parts.next();
    let first = parts.next();
    match (first, middle.and_then(num), num(last)) {
        // path:line:col
        (Some(path), Some(line), Some(col)) if !path.is_empty() => {
            (path.to_owned(), Some(line), Some(col))
        }
        // path:line (the "path" may itself contain a colon)
        _ => match arg.rsplit_once(':') {
            Some((path, l)) if !path.is_empty() && num(l).is_some() => {
                (path.to_owned(), num(l), None)
            }
            _ => (arg.to_owned(), None, None),
        },
    }
}

/// Absolute path without touching the file system (symlinks are kept: the
/// title shows the name the user typed; saving writes through the link).
/// `.` components and trailing slashes dropped (`pome .`, `pome docs/`).
pub fn absolute(path: &Path) -> PathBuf {
    let p = std::path::absolute(path).unwrap_or_else(|_| path.to_path_buf());
    p.components().collect()
}

const DETACHED_ENV: &str = "POME_DETACHED";

/// Started from a terminal (a standard stream is a TTY), in a release build
/// (`tauri dev` must keep its process), and not already the detached copy.
/// `POME_DETACH=1` forces it (to try it in a dev build).
pub fn should_detach() -> bool {
    if std::env::var_os(DETACHED_ENV).is_some() {
        return false;
    }
    let forced = std::env::var("POME_DETACH").is_ok_and(|v| v == "1");
    has_terminal() && (forced || !cfg!(debug_assertions))
}

/// A terminal on any standard stream (started from a shell, not by the OS).
pub fn has_terminal() -> bool {
    std::io::stdin().is_terminal()
        || std::io::stdout().is_terminal()
        || std::io::stderr().is_terminal()
}

/// The `.app` bundle holding the running executable, if any (macOS).
fn app_bundle(exe: &Path) -> Option<PathBuf> {
    let macos = exe.parent()?;
    let contents = macos.parent()?;
    let bundle = contents.parent()?;
    (macos.file_name()? == "MacOS"
        && contents.file_name()? == "Contents"
        && bundle.extension()? == "app")
        .then(|| bundle.to_path_buf())
}

/// Starts the app in the background (`--background`, no window) for a
/// command that found no running instance; the caller then forwards its
/// request to it (`instance.rs`). macOS, in a bundle, with the default
/// instance: through LaunchServices (`open -a`, never `-n`), so the app is
/// activated like any launched app. Else the same executable in its own
/// process group, standard streams closed (environment kept: `POME_INSTANCE`).
pub fn launch_background(debug_perf: bool) -> std::io::Result<()> {
    let exe = std::env::current_exe()?;
    let exe = exe.canonicalize().unwrap_or(exe);
    let mut args = vec![BACKGROUND.to_owned()];
    if debug_perf {
        args.push(crate::perf::FLAG.to_owned());
    }
    if cfg!(target_os = "macos")
        && std::env::var_os(crate::instance::INSTANCE_ENV).is_none()
        && let Some(bundle) = app_bundle(&exe)
    {
        let status = Command::new("/usr/bin/open")
            .arg("-a")
            .arg(&bundle)
            .arg("--args")
            .args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .status()?;
        return if status.success() {
            Ok(())
        } else {
            Err(std::io::Error::other(format!("open failed ({status})")))
        };
    }
    let mut cmd = Command::new(&exe);
    cmd.args(&args)
        .env(DETACHED_ENV, "1")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    cmd.spawn().map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn split(arg: &str) -> (String, Option<u32>, Option<u32>) {
        split_position(arg, |_| false)
    }

    fn args(a: &[&str]) -> Vec<String> {
        a.iter().map(|s| (*s).to_owned()).collect()
    }

    fn open(a: &[&str]) -> Cli {
        match parse(args(a), Path::new("/tmp/pome-cwd"), |_| Kind::Missing).unwrap() {
            Action::Open(cli) => cli,
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn plain_path() {
        assert_eq!(split("a/b.md"), ("a/b.md".into(), None, None));
    }

    #[test]
    fn line_and_column() {
        assert_eq!(split("b.md:42"), ("b.md".into(), Some(42), None));
        assert_eq!(split("b.md:42:7"), ("b.md".into(), Some(42), Some(7)));
    }

    #[test]
    fn non_numeric_suffix_is_part_of_the_path() {
        assert_eq!(split("b.md:x"), ("b.md:x".into(), None, None));
        assert_eq!(split("b.md:"), ("b.md:".into(), None, None));
        assert_eq!(split("a:b.md:3"), ("a:b.md".into(), Some(3), None));
        assert_eq!(split(":3"), (":3".into(), None, None));
    }

    #[test]
    fn windows_drive_letter_kept() {
        assert_eq!(split(r"C:\x.md:3"), (r"C:\x.md".into(), Some(3), None));
        assert_eq!(
            split(r"C:\x\b.md:5:2"),
            (r"C:\x\b.md".into(), Some(5), Some(2))
        );
        assert_eq!(split(r"C:\x.md"), (r"C:\x.md".into(), None, None));
        assert_eq!(split("C:3"), ("C".into(), Some(3), None));
    }

    #[test]
    fn existing_file_taken_literally() {
        assert_eq!(
            split_position("notes:2", |p| p == "notes:2"),
            ("notes:2".into(), None, None)
        );
    }

    #[test]
    fn options_and_path() {
        let cli = open(&["--view", "preview", "--readonly", "x.md:3"]);
        let t = &cli.targets[0];
        assert_eq!(t.path, PathBuf::from("/tmp/pome-cwd/x.md"));
        assert_eq!((t.line, t.col), (Some(3), None));
        assert_eq!(cli.view, Some(View::Preview));
        assert!(cli.readonly);
        assert_eq!(open(&["--view=split"]).view, Some(View::Split));
        assert_eq!(open(&["--view", "rich"]).view, Some(View::Rich));
        assert_eq!(serde_json::to_string(&View::Rich).unwrap(), "\"rich\"");
        assert_eq!(open(&[]), Cli::default());
    }

    #[test]
    fn extra_paths_and_double_dash() {
        let cli = open(&["a.md", "b.md:3", "c.md"]);
        let paths: Vec<_> = cli.targets.iter().map(|t| t.path.clone()).collect();
        assert_eq!(
            paths,
            ["a.md", "b.md", "c.md"].map(|p| PathBuf::from("/tmp/pome-cwd").join(p))
        );
        assert_eq!(cli.targets[1].line, Some(3));
        let cli = open(&["--", "--weird.md"]);
        assert_eq!(
            cli.targets[0].path,
            PathBuf::from("/tmp/pome-cwd/--weird.md")
        );
        assert!(open(&["-psn_0_1234"]).targets.is_empty());
    }

    #[test]
    fn help_version_and_errors() {
        let p = |a: &[&str]| parse(args(a), Path::new("/"), |_| Kind::Missing);
        assert_eq!(p(&["--help"]), Ok(Action::Help));
        assert_eq!(p(&["x.md", "--version"]), Ok(Action::Version));
        assert!(p(&["--view"]).is_err());
        assert!(p(&["--view", "both"]).is_err());
        assert!(p(&["--frobnicate"]).unwrap_err().contains("unknown option"));
        assert!(p(&["-nx"]).unwrap_err().contains("unknown option"));
        assert!(p(&["-n", "-r"]).is_err());
    }

    #[test]
    fn suggest_ignore_and_its_options() {
        let p = |a: &[&str]| parse(args(a), Path::new("/w"), |_| Kind::Missing);
        let s = |a: &[&str]| match p(a) {
            Ok(Action::SuggestIgnore(s)) => s,
            other => panic!("{other:?}"),
        };
        assert_eq!(
            s(&["--suggest-ignore"]),
            SuggestIgnore {
                folder: PathBuf::from("/w"),
                paths_only: false,
                thresholds: Thresholds::default(),
            }
        );
        // Anywhere among the arguments, a folder relative to the cwd.
        let got = s(&["docs/", "--paths", "--suggest-ignore", "--min-files=5"]);
        assert_eq!(got.folder, PathBuf::from("/w/docs"));
        assert!(got.paths_only);
        assert_eq!(got.thresholds.min_files, 5);
        let got = s(&[
            "--suggest-ignore",
            "--min-percent",
            "0",
            "--narrow",
            "100",
            "--limit",
            "3",
        ]);
        assert_eq!(
            got.thresholds,
            Thresholds {
                min_files: 20,
                min_percent: 0,
                narrow: 100,
                limit: 3
            }
        );
        assert_eq!(
            s(&["--suggest-ignore", "--", "-x"]).folder,
            PathBuf::from("/w/-x")
        );
        assert_eq!(p(&["--suggest-ignore", "--help"]), Ok(Action::Help));
        let err = |a: &[&str]| p(a).unwrap_err();
        assert!(err(&["--suggest-ignore", "a", "b"]).contains("one folder"));
        assert!(err(&["--suggest-ignore", "--wait"]).contains("can't be used"));
        assert!(err(&["--suggest-ignore", "--limit"]).contains("needs a number"));
        assert!(err(&["--suggest-ignore", "--limit", "0"]).contains("from 1"));
        assert!(err(&["--suggest-ignore", "--min-percent", "101"]).contains("to 100"));
        assert!(err(&["--suggest-ignore", "--narrow=x"]).contains("expected a number"));
        // Its options alone, or after `--`: not a report.
        assert!(err(&["--paths"]).contains("goes with --suggest-ignore"));
        assert!(matches!(
            p(&["--", "--suggest-ignore"]),
            Ok(Action::Open(_))
        ));
    }

    #[test]
    fn existing_file_with_colon_resolved_against_cwd() {
        let cwd = Path::new("/w");
        let kind = |p: &Path| {
            if p == Path::new("/w/n:2") {
                Kind::File
            } else {
                Kind::Missing
            }
        };
        let a = parse(args(&["n:2"]), cwd, kind).unwrap();
        let Action::Open(cli) = a else { panic!() };
        assert_eq!(cli.targets[0].path, PathBuf::from("/w/n:2"));
    }

    #[test]
    fn window_flags_combined_and_long() {
        let cli = open(&["-w", "--new-window", "a.md"]);
        assert!(cli.wait && cli.new_window && !cli.reuse_window);
        let cli = open(&["-nw", "a.md"]);
        assert!(cli.wait && cli.new_window);
        let cli = open(&["--reuse-window", "--wait"]);
        assert!(cli.reuse_window && cli.wait);
        assert!(open(&["-r"]).reuse_window);
        assert!(open(&[BACKGROUND]).background);
    }

    #[test]
    fn stdin_and_folders() {
        let cli = open(&["-", "--wait"]);
        assert!(cli.stdin && cli.wait && cli.targets.is_empty());
        // After `--`, `-` is a file named `-`.
        assert_eq!(open(&["--", "-"]).targets.len(), 1);
        let kind = |p: &Path| match p.to_str() {
            Some("/w/docs" | "/w/other") => Kind::Dir,
            _ => Kind::Missing,
        };
        let Ok(Action::Open(cli)) = parse(args(&["docs/", "a.md", "other"]), Path::new("/w"), kind)
        else {
            panic!()
        };
        assert_eq!(cli.folder, Some(PathBuf::from("/w/docs")));
        assert_eq!(cli.targets.len(), 1);
        assert_eq!(cli.targets[0].path, PathBuf::from("/w/a.md"));
        let Ok(Action::Open(cli)) = parse(args(&["."]), Path::new("/w/docs"), kind) else {
            panic!()
        };
        assert_eq!(cli.folder, Some(PathBuf::from("/w/docs")));
    }

    #[test]
    fn bundle_detection() {
        assert_eq!(
            app_bundle(Path::new("/Applications/pome.app/Contents/MacOS/pome")),
            Some(PathBuf::from("/Applications/pome.app"))
        );
        assert_eq!(app_bundle(Path::new("/x/target/release/pome")), None);
    }
}
