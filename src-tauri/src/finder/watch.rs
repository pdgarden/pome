//! Builds a root's index and keeps it current (FINDER_SPEC §5.1), on one
//! thread per root: it owns the recursive watcher and makes every change to
//! the index, so builds and updates never race. Events are grouped, then each
//! path is checked against the rules; an ignore file, or very many changes,
//! rebuilds the index instead.

use super::filter::{POME_IGNORE, below, is_dir};
use super::index::{Added, Index, walk};
use super::paths::{ancestors, join, name_of, parent_of, to_abs, to_rel};
use super::{Filter, Shared, read, write};
use crate::{logs, perf};
use notify::event::ModifyKind;
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::time::{Duration, Instant};

const DEBOUNCE: Duration = Duration::from_millis(200);
/// A burst is applied after this even if events keep coming.
const MAX_WAIT: Duration = Duration::from_secs(1);
/// More visible changes than this in one burst: rebuild.
const MAX_INCREMENTAL: usize = 2_000;
/// While building: how often the index gets what was found, and how often
/// the windows hear of it.
const FLUSH_EVERY: Duration = Duration::from_millis(25);
const FLUSH_FILES: usize = 1_000;
const NOTIFY_EVERY: Duration = Duration::from_millis(150);

/// Paths waiting at most: a walk can stop for long (a permission prompt, a
/// slow network folder). Past this the root is read again instead.
const MAX_QUEUED: usize = 50_000;

pub enum Msg {
    /// Changed paths; `true` = created, removed or renamed, not just written.
    Paths(Vec<(PathBuf, bool)>),
    /// Build again, keeping the current index meanwhile: events were lost.
    Rescan,
    /// The rules changed; the index was emptied.
    Rules,
    /// Repositories whose tracked files changed out of the watcher's sight.
    Repos(Vec<PathBuf>),
    /// The first Fuzzy search on a root that waited for it.
    Start,
    Stop,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    Unchanged,
    Changed,
    Rebuild,
}

/// What an event path is, by its name alone. Cheap: it runs for every event.
#[derive(Debug, PartialEq, Eq)]
enum Kind {
    /// Inside `.git`, `node_modules`…
    Ignored,
    /// Changes what is visible below this folder.
    Rules(String),
    /// The git index of this repository.
    GitIndex(String),
    Other,
}

fn kind_of(filter: &Filter, rel: &str) -> Kind {
    let git = !filter.rules.show_gitignored;
    let mut at = 0;
    for seg in rel.split('/') {
        if seg == ".git" {
            let repo = rel[..at].trim_end_matches('/').to_owned();
            return match &rel[at..] {
                ".git/index" if filter.rules.tracked_dot_folders => Kind::GitIndex(repo),
                ".git/info/exclude" if git => Kind::Rules(repo),
                _ => Kind::Ignored,
            };
        }
        if filter.rules.is_skipped_dir(seg) {
            return Kind::Ignored;
        }
        at += seg.len() + 1;
    }
    match name_of(rel) {
        ".ignore" | POME_IGNORE => Kind::Rules(parent_of(rel).to_owned()),
        ".gitignore" if git => Kind::Rules(parent_of(rel).to_owned()),
        _ => Kind::Other,
    }
}

/// What the rules show in each folder, read once per burst.
struct Visible<'a> {
    filter: &'a Filter,
    root: &'a Path,
    names: HashMap<String, HashSet<String>>,
}

impl Visible<'_> {
    /// `rel` exists, and neither it nor a folder above it is hidden.
    fn check(&mut self, rel: &str) -> bool {
        if rel.is_empty() {
            return true;
        }
        let dir = parent_of(rel);
        if !self.names.contains_key(dir) {
            // Asked from the top: below a hidden folder nothing is read.
            let names = if self.check(dir) {
                self.filter
                    .walk(self.root, dir, Some(1))
                    .flatten()
                    .filter(|e| below(e, dir) && (is_dir(e) || e.path().is_file()))
                    .filter_map(|e| e.file_name().to_str().map(str::to_owned))
                    .collect()
            } else {
                HashSet::new()
            };
            self.names.insert(dir.to_owned(), names);
        }
        self.names[dir].contains(name_of(rel))
    }
}

/// The rules show `rel` (it exists).
pub fn visible(filter: &Filter, root: &Path, rel: &str) -> bool {
    let names = HashMap::new();
    Visible {
        filter,
        root,
        names,
    }
    .check(rel)
}

/// The same paths seen through the links to folders that lead to them.
fn through_links(index: &Index, root: &Path, burst: &mut HashMap<PathBuf, bool>) {
    let mut more = Vec::new();
    for (link, target) in &index.links {
        for (p, structural) in burst.iter() {
            if let Some(rest) = to_rel(target, p) {
                let rel = if rest.is_empty() {
                    link.clone()
                } else {
                    join(link, &rest)
                };
                more.push((to_abs(root, &rel), *structural));
            }
        }
    }
    for (p, structural) in more {
        *burst.entry(p).or_default() |= structural;
    }
}

/// Applies a burst of changed paths to the index.
pub fn apply(shared: &Shared, mut burst: HashMap<PathBuf, bool>) -> Outcome {
    let root = &shared.root;
    let filter = shared.filter();
    through_links(&read(&shared.index), root, &mut burst);
    let mut visible = Visible {
        filter: &filter,
        root,
        names: HashMap::new(),
    };
    let mut gone = HashSet::new();
    let mut files = Vec::new();
    let mut dirs: Vec<String> = Vec::new();
    // A listed file's content: the index stays, previews don't.
    let mut written = false;
    for (path, structural) in burst {
        let Some(rel) = to_rel(root, &path) else {
            continue;
        };
        if rel.is_empty() {
            if structural {
                return Outcome::Rebuild;
            }
            continue;
        }
        match kind_of(&filter, &rel) {
            Kind::Ignored => continue,
            Kind::Rules(dir) => {
                if visible.check(&dir) {
                    return Outcome::Rebuild;
                }
                continue;
            }
            Kind::GitIndex(repo) => {
                if filter.tracked.refresh(&to_abs(root, &repo)) {
                    return Outcome::Rebuild;
                }
                continue;
            }
            Kind::Other => {}
        }
        let (known_file, known_dir) = {
            let i = read(&shared.index);
            (i.has_file(&rel), i.has_dir(&rel))
        };
        if !structural {
            written |= known_file;
            continue;
        }
        let meta = fs::metadata(&path).ok();
        let now_file = meta.as_ref().is_some_and(fs::Metadata::is_file);
        let now_dir = meta.as_ref().is_some_and(fs::Metadata::is_dir);
        // By its exact name: after `a.md` → `A.md`, both exist on macOS.
        if (now_file || now_dir) && visible.check(&rel) {
            if known_file && now_file {
                written = true;
                continue;
            }
            if now_dir {
                // Moved in, or replaced: everything below is read again.
                dirs.push(rel.clone());
            } else {
                files.push(rel.clone());
            }
            if files.len() + dirs.len() > MAX_INCREMENTAL {
                return Outcome::Rebuild;
            }
        }
        if known_file || known_dir {
            gone.insert(rel);
        }
    }
    // A folder is read with the one above it.
    let all: HashSet<String> = dirs.iter().cloned().collect();
    dirs.retain(|d| !ancestors(d).any(|a| all.contains(a)));
    let mut found: Vec<(String, bool)> = Vec::new();
    let mut links = Vec::new();
    for dir in &dirs {
        links.extend(walk(&filter, root, dir, |p, listed| {
            found.push((p, listed));
            !shared.stopped()
        }));
    }
    found.extend(files.into_iter().map(|f| {
        let listed = filter.rules.is_listed(name_of(&f));
        (f, listed)
    }));
    let mut i = write(&shared.index);
    let mut changed = i.remove(&gone);
    for (p, listed) in found {
        changed |= i.add(&p, listed) == Added::Yes;
    }
    for l in links {
        if !i.links.contains(&l) {
            i.links.push(l);
        }
    }
    if changed || written {
        Outcome::Changed
    } else {
        Outcome::Unchanged
    }
}

/// Builds the index. `first`: there is none, so it fills as files are found;
/// otherwise the old one stays until the new one is complete.
fn build(shared: &Shared, first: bool, notify: &dyn Fn()) {
    let t0 = Instant::now();
    let generation = shared.generation.load(Ordering::Acquire);
    let current = || shared.generation.load(Ordering::Acquire) == generation && !shared.stopped();
    let filter = shared.filter();
    let mut fresh = Index::default();
    let mut batch: Vec<(String, bool)> = Vec::new();
    let mut flushed = Instant::now();
    let mut notified: Option<Instant> = None;
    let mut first_ms = None;
    // `false`: stop, the rules changed or the listed files are at their cap.
    let mut flush = |batch: &mut Vec<(String, bool)>| {
        let mut i = write(&shared.index);
        // Checked with the index locked: `set_rules` empties it under the lock.
        if !current() {
            return false;
        }
        let full = batch
            .drain(..)
            .any(|(p, listed)| i.add(&p, listed) == Added::Full && listed);
        drop(i);
        first_ms.get_or_insert_with(|| t0.elapsed().as_secs_f64() * 1000.0);
        if notified.is_none_or(|t| t.elapsed() >= NOTIFY_EVERY) {
            notified = Some(Instant::now());
            notify();
        }
        !full
    };
    let links = walk(&filter, &shared.root, "", |p, listed| {
        if !first {
            return !(fresh.add(&p, listed) == Added::Full && listed) && current();
        }
        batch.push((p, listed));
        if batch.len() < FLUSH_FILES && flushed.elapsed() < FLUSH_EVERY {
            return true;
        }
        flushed = Instant::now();
        flush(&mut batch)
    });
    if first && !batch.is_empty() {
        flush(&mut batch);
    }
    let mut i = write(&shared.index);
    if !current() {
        return;
    }
    if !first {
        *i = fresh;
    }
    i.links = links;
    i.indexing = false;
    let line = format!(
        "finder index · {} listed, {} files{} · first {:.1} ms · done {:.1} ms",
        i.listed(),
        i.len(),
        if i.truncated() { " (capped)" } else { "" },
        first_ms.unwrap_or(0.0),
        t0.elapsed().as_secs_f64() * 1000.0
    );
    drop(i);
    perf::log(&line);
    notify();
}

fn watcher(shared: &Arc<Shared>, tx: Sender<Msg>) -> notify::Result<RecommendedWatcher> {
    let s = shared.clone();
    let mut w = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(ev) = res else { return };
        if ev.need_rescan() {
            let _ = tx.send(Msg::Rescan);
            return;
        }
        let structural = match ev.kind {
            EventKind::Access(_) => return,
            EventKind::Modify(ModifyKind::Data(_) | ModifyKind::Metadata(_)) => false,
            _ => true,
        };
        let filter = s.filter();
        let paths: Vec<(PathBuf, bool)> = ev
            .paths
            .into_iter()
            .filter_map(|p| {
                let kind = kind_of(&filter, &to_rel(&s.root, &p)?);
                // Writing an ignore file changes what is visible.
                let special = matches!(kind, Kind::Rules(_) | Kind::GitIndex(_));
                (kind != Kind::Ignored).then_some((p, structural || special))
            })
            .collect();
        if paths.is_empty() {
            return;
        }
        if s.queued.load(Ordering::Relaxed) < MAX_QUEUED {
            s.queued.fetch_add(paths.len(), Ordering::Relaxed);
            let _ = tx.send(Msg::Paths(paths));
        } else if !s.overflow.swap(true, Ordering::AcqRel) {
            let _ = tx.send(Msg::Rescan);
        }
    })?;
    w.watch(&shared.root, RecursiveMode::Recursive)?;
    Ok(w)
}

/// Until the index is asked for: nothing is watched or walked (§5.1).
/// `false`: the root is no longer used.
fn wait_for_start(shared: &Shared, rx: &Receiver<Msg>, notify: &dyn Fn()) -> bool {
    while read(&shared.index).waiting {
        match rx.recv() {
            Ok(Msg::Stop) | Err(_) => return false,
            // The lists follow both at their next query.
            Ok(Msg::Rules) => notify(),
            Ok(Msg::Repos(repos)) => {
                let tracked = &shared.filter().tracked;
                let mut changed = false;
                for r in &repos {
                    changed |= tracked.refresh(r);
                }
                if changed {
                    notify();
                }
            }
            Ok(Msg::Start | Msg::Paths(_) | Msg::Rescan) => {}
        }
    }
    true
}

/// The thread of one root, until [`Msg::Stop`]. `notify` runs after each
/// change a finder should show.
pub fn run(shared: &Arc<Shared>, tx: Sender<Msg>, rx: &Receiver<Msg>, notify: &dyn Fn()) {
    if !wait_for_start(shared, rx, notify) {
        return;
    }
    // Before the build: what changes meanwhile waits in the channel.
    let _watcher = watcher(shared, tx)
        .inspect_err(|e| logs::warn(&format!("finder: can't watch the root: {e}")))
        .ok();
    build(shared, true, notify);
    while let Ok(first) = rx.recv() {
        let mut burst: HashMap<PathBuf, bool> = HashMap::new();
        let (mut rebuild, mut rules) = (false, false);
        let deadline = Instant::now() + MAX_WAIT;
        let mut msg = first;
        loop {
            match msg {
                Msg::Paths(paths) => {
                    shared.queued.fetch_sub(paths.len(), Ordering::Relaxed);
                    for (p, structural) in paths {
                        *burst.entry(p).or_default() |= structural;
                    }
                }
                Msg::Rescan => {
                    shared.overflow.store(false, Ordering::Release);
                    rebuild = true;
                }
                Msg::Rules => rules = true,
                Msg::Repos(repos) => {
                    let tracked = &shared.filter().tracked;
                    for r in repos {
                        rebuild |= tracked.refresh(&r);
                    }
                }
                Msg::Start => {}
                Msg::Stop => return,
            }
            // New rules are waited for: apply them now.
            let left = deadline.saturating_duration_since(Instant::now());
            if rules || left.is_zero() {
                break;
            }
            msg = match rx.recv_timeout(DEBOUNCE.min(left)) {
                Ok(m) => m,
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            };
        }
        if shared.stopped() {
            return;
        }
        if rules {
            build(shared, true, notify);
        } else if rebuild {
            build(shared, false, notify);
        } else {
            match apply(shared, burst) {
                Outcome::Unchanged => {}
                Outcome::Changed => notify(),
                Outcome::Rebuild => build(shared, false, notify),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::Shared;
    use super::super::filter::Rules;
    use super::super::index::testutil::paths;
    use super::super::testutil::{root, touch};
    use super::super::tracked::testutil::git_track;
    use super::*;

    fn built(r: &Path, rules: Rules) -> Shared {
        let s = Shared::new(r.to_path_buf(), rules);
        build(&s, true, &|| {});
        s
    }

    fn changed(s: &Shared, rels: &[&str]) -> Outcome {
        let burst = rels.iter().map(|p| (to_abs(&s.root, p), true)).collect();
        apply(s, burst)
    }

    fn files(s: &Shared) -> Vec<String> {
        paths(&read(&s.index), true)
    }

    #[test]
    fn create_delete_rename() {
        let (_d, r) = root(&["a.md", "old/x.md", "old/y.md"]);
        let s = built(&r, Rules::default());
        assert!(!read(&s.index).indexing);
        touch(&r, "new/deep/x.md");
        touch(&r, "new/pic.png");
        // The folder's event alone is enough.
        assert_eq!(changed(&s, &["new", "new/deep"]), Outcome::Changed);
        assert_eq!(
            files(&s),
            [
                "a.md",
                "new/deep/x.md",
                "new/pic.png",
                "old/x.md",
                "old/y.md"
            ]
        );
        assert_eq!(read(&s.index).listed_below("new"), Some(1));
        fs::rename(r.join("old"), r.join("moved")).unwrap();
        assert_eq!(changed(&s, &["old", "moved"]), Outcome::Changed);
        assert_eq!(read(&s.index).listed_below("old"), Some(0));
        assert_eq!(read(&s.index).listed_below("moved"), Some(2));
        fs::remove_file(r.join("moved/x.md")).unwrap();
        fs::remove_dir_all(r.join("new")).unwrap();
        assert_eq!(
            changed(&s, &["moved/x.md", "new", "new/deep/x.md"]),
            Outcome::Changed
        );
        assert_eq!(files(&s), ["a.md", "moved/y.md"]);
        assert_eq!(read(&s.index).listed_below("moved"), Some(1));
        assert_eq!(changed(&s, &["nothing.md"]), Outcome::Unchanged);
        // A file becomes a folder of the same name.
        fs::remove_file(r.join("a.md")).unwrap();
        touch(&r, "a.md/in.md");
        assert_eq!(changed(&s, &["a.md"]), Outcome::Changed);
        assert_eq!(files(&s), ["a.md/in.md", "moved/y.md"]);
    }

    #[test]
    fn a_rename_of_case_only() {
        let (_d, r) = root(&["note.md"]);
        let s = built(&r, Rules::default());
        fs::rename(r.join("note.md"), r.join("Note.md")).unwrap();
        assert_eq!(changed(&s, &["note.md", "Note.md"]), Outcome::Changed);
        assert_eq!(files(&s), ["Note.md"]);
    }

    #[test]
    fn writes_only_tell_about_known_files() {
        let (_d, r) = root(&["a.md"]);
        let s = built(&r, Rules::default());
        touch(&r, "b.md");
        let write = |p: &str| apply(&s, HashMap::from([(r.join(p), false)]));
        assert_eq!(write("a.md"), Outcome::Changed);
        assert_eq!(write("b.md"), Outcome::Unchanged);
        assert_eq!(write(""), Outcome::Unchanged);
    }

    #[test]
    fn the_rules_apply_to_updates() {
        let (_d, r) = root(&["a.md", "target/x.md"]);
        fs::write(
            r.join(".gitignore"),
            "target/
tmp/
",
        )
        .unwrap();
        let s = built(&r, Rules::default());
        for f in [
            "tmp/x.md",
            ".hidden/x.md",
            "target/new.md",
            "ok/node_modules/x.md",
        ] {
            touch(&r, f);
        }
        let all = [
            "tmp",
            "tmp/x.md",
            ".hidden",
            "target/new.md",
            "ok/node_modules",
        ];
        assert_eq!(changed(&s, &all), Outcome::Unchanged);
        assert_eq!(files(&s), ["a.md"]);
        // A build in an ignored folder never counts as a large burst.
        let many: Vec<String> = (0..5_000).map(|n| format!("target/f{n}.o")).collect();
        let many: Vec<&str> = many.iter().map(String::as_str).collect();
        assert_eq!(changed(&s, &many), Outcome::Unchanged);
    }

    #[test]
    fn what_rebuilds() {
        let (_d, r) = root(&["a.md", "sub/b.md", "tmp/c.md"]);
        fs::write(
            r.join(".gitignore"),
            "tmp/
",
        )
        .unwrap();
        let s = built(&r, Rules::default());
        for p in [
            ".gitignore",
            ".ignore",
            ".pomeignore",
            "sub/.gitignore",
            ".git/info/exclude",
            "",
        ] {
            assert_eq!(changed(&s, &[p]), Outcome::Rebuild, "{p}");
        }
        for p in [
            "tmp/.gitignore",
            ".git/index",
            ".git/HEAD",
            "node_modules/.ignore",
            "node_modules/.pomeignore",
        ] {
            assert_eq!(changed(&s, &[p]), Outcome::Unchanged, "{p}");
        }
        let s = built(&r, Rules::new(true, false, &[]));
        assert_eq!(changed(&s, &[".gitignore"]), Outcome::Unchanged);
        assert_eq!(changed(&s, &["tmp/.ignore"]), Outcome::Rebuild);
        // Many visible changes.
        let many: Vec<String> = (0..=MAX_INCREMENTAL).map(|n| format!("n{n}.md")).collect();
        for f in &many {
            touch(&r, f);
        }
        let many: Vec<&str> = many.iter().map(String::as_str).collect();
        assert_eq!(changed(&s, &many), Outcome::Rebuild);
        build(&s, false, &|| {});
        assert_eq!(read(&s.index).listed(), 3 + MAX_INCREMENTAL + 1);
    }

    #[test]
    fn tracking_a_dot_folder_rebuilds() {
        let (_d, r) = root(&["a.md", ".claude/notes.md"]);
        git_track(&r, &["a.md"]);
        let s = built(&r, Rules::new(false, true, &[]));
        assert_eq!(files(&s), ["a.md"]);
        assert_eq!(changed(&s, &[".git/index"]), Outcome::Unchanged);
        git_track(&r, &[".claude"]);
        assert_eq!(changed(&s, &[".git/index"]), Outcome::Rebuild);
        build(&s, false, &|| {});
        touch(&r, ".claude/later.md");
        assert_eq!(changed(&s, &[".claude/later.md"]), Outcome::Changed);
        assert_eq!(files(&s), [".claude/later.md", ".claude/notes.md", "a.md"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_change_shows_through_a_link() {
        let (_d, r) = root(&["real/a.md"]);
        std::os::unix::fs::symlink(r.join("real"), r.join("link")).unwrap();
        let s = built(&r, Rules::default());
        assert_eq!(files(&s), ["link/a.md", "real/a.md"]);
        touch(&r, "real/b.md");
        fs::remove_file(r.join("real/a.md")).unwrap();
        assert_eq!(changed(&s, &["real/a.md", "real/b.md"]), Outcome::Changed);
        assert_eq!(files(&s), ["link/b.md", "real/b.md"]);
    }
}
