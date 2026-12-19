//! One finder per root, shared by the windows on it (FINDER_SPEC §5.1):
//! started by the first query there, dropped with the last window using it.

use super::filter::Rules;
use super::{Finder, lock};
use crate::{logs, windows};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

struct User {
    /// The window's root as given, and canonical: the key of `roots`.
    given: PathBuf,
    root: PathBuf,
}

#[derive(Default)]
struct Inner {
    roots: HashMap<PathBuf, Arc<Finder>>,
    /// By window label.
    users: HashMap<String, User>,
}

/// Tauri-managed state.
#[derive(Default, Clone)]
pub struct Registry(Arc<Mutex<Inner>>);

impl Registry {
    /// The finder for window `label` on `root`. `notify(label)` runs, for each
    /// window on that root, after a change.
    pub fn finder(
        &self,
        label: &str,
        root: &Path,
        rules: &Rules,
        notify: impl Fn(&str) + Send + 'static,
    ) -> Arc<Finder> {
        let known = lock(&self.0).users.get(label).and_then(|u| {
            // Not resolved again: the root may be gone by now.
            (u.given == root).then(|| u.root.clone())
        });
        let key = known.unwrap_or_else(|| root.canonicalize().unwrap_or_else(|_| root.into()));
        let mut dropped = None;
        let finder = {
            let mut i = lock(&self.0);
            if i.users.get(label).is_some_and(|u| u.root != key) {
                dropped = i.release(label);
            }
            let user = User {
                given: root.to_path_buf(),
                root: key.clone(),
            };
            i.users.insert(label.to_owned(), user);
            i.roots
                .entry(key.clone())
                .or_insert_with(|| {
                    let registry = self.clone();
                    let on = key.clone();
                    // Too big to index just to browse it (§5.1).
                    let wait = windows::holds_home(&key);
                    Arc::new(Finder::start(key, rules.clone(), wait, move || {
                        for label in registry.windows_on(&on) {
                            notify(&label);
                        }
                    }))
                })
                .clone()
        };
        drop(dropped);
        finder.set_rules(rules);
        finder
    }

    /// The finder window `label` already uses.
    pub fn existing(&self, label: &str) -> Option<Arc<Finder>> {
        let i = lock(&self.0);
        i.roots.get(&i.users.get(label)?.root).cloned()
    }

    /// Window `label` is gone, or has another root now.
    pub fn release(&self, label: &str) {
        let (dropped, left) = {
            let mut i = lock(&self.0);
            (i.release(label), i.roots.len())
        };
        if dropped.is_some() {
            logs::info(&format!("finder: root released ({left} left)"));
        }
    }

    /// The settings changed: the indexes in use follow.
    pub fn set_rules(&self, rules: &Rules) {
        let finders: Vec<_> = lock(&self.0).roots.values().cloned().collect();
        for f in finders {
            f.set_rules(rules);
        }
    }

    fn windows_on(&self, root: &Path) -> Vec<String> {
        lock(&self.0)
            .users
            .iter()
            .filter(|(_, u)| u.root == root)
            .map(|(label, _)| label.clone())
            .collect()
    }
}

impl Inner {
    /// The finder to drop, once the lock is released, if no window uses it.
    fn release(&mut self, label: &str) -> Option<Arc<Finder>> {
        let root = self.users.remove(label)?.root;
        if self.users.values().any(|u| u.root == root) {
            return None;
        }
        self.roots.remove(&root)
    }
}

#[cfg(test)]
mod tests {
    use super::super::testutil::{root, touch, wait};
    use super::super::{Rows, Shared};
    use super::*;
    use std::sync::Weak;

    #[derive(Default, Clone)]
    struct Events(Arc<Mutex<Vec<String>>>);

    impl Events {
        fn of(&self, label: &str) -> usize {
            lock(&self.0).iter().filter(|l| *l == label).count()
        }
        fn get(&self, r: &Registry, label: &str, root: &Path) -> Arc<Finder> {
            let e = self.clone();
            r.finder(label, root, &Rules::default(), move |l| {
                lock(&e.0).push(l.to_owned());
            })
        }
    }

    fn top(f: &Finder) -> Vec<String> {
        match f.query("/", false, false, &[], None).rows {
            Rows::Path { entries, .. } => entries.into_iter().map(|e| e.path).collect(),
            _ => Vec::new(),
        }
    }

    #[test]
    fn windows_share_a_root_and_hear_only_of_theirs() {
        let (_a, a) = root(&["a.md"]);
        let (_b, b) = root(&["b.md"]);
        let (r, ev) = (Registry::default(), Events::default());
        assert!(r.existing("w-1").is_none());
        let one = ev.get(&r, "w-1", &a);
        let two = ev.get(&r, "w-2", &b);
        let three = ev.get(&r, "w-3", &a);
        assert!(Arc::ptr_eq(&one, &three) && !Arc::ptr_eq(&one, &two));
        assert_eq!(
            (top(&one), top(&two)),
            (vec!["a.md".into()], vec!["b.md".into()])
        );
        wait("indexes", || {
            !one.status().indexing && !two.status().indexing && ev.of("w-3") > 0
        });
        // Late events about the files created above.
        std::thread::sleep(std::time::Duration::from_millis(700));
        lock(&ev.0).clear();
        touch(&b, "more.md");
        wait("event", || ev.of("w-2") > 0 && two.status().listed == 2);
        assert_eq!((ev.of("w-1"), ev.of("w-3")), (0, 0));
        // The index and its thread go with the last window on the root.
        let shared: Weak<Shared> = Arc::downgrade(&one.shared);
        drop((one, three));
        r.release("w-1");
        assert!(shared.upgrade().is_some());
        r.release("w-3");
        wait("dropped", || shared.upgrade().is_none());
        assert!(r.existing("w-1").is_none() && r.existing("w-2").is_some());
    }

    #[test]
    fn a_window_changes_root() {
        let (_a, a) = root(&["a.md"]);
        let (_b, b) = root(&["b.md"]);
        let (r, ev) = (Registry::default(), Events::default());
        let shared = Arc::downgrade(&ev.get(&r, "w-1", &a).shared);
        assert_eq!(top(&ev.get(&r, "w-1", &b)), ["b.md"]);
        wait("dropped", || shared.upgrade().is_none());
        assert_eq!(lock(&r.0).roots.len(), 1);
    }
}
