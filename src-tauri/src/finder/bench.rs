//! Measurements on real folders (step F1, FINDER_SPEC §12, §17):
//!
//! ```sh
//! FINDER_BENCH_ROOT=bench/tree.noindex \
//!   cargo test --release -p pome finder::bench -- --ignored --nocapture --test-threads=1
//! ```
//!
//! `FINDER_BENCH_WATCH=30` (seconds) then measures the CPU used while
//! something else happens in the root, e.g. a `cargo build`.

use super::filter::Rules;
use super::index::{Index, MAX_LISTED, MAX_OTHERS};
use super::search::{Query, search};
use super::{Finder, Rows};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

fn ms(t0: Instant) -> f64 {
    t0.elapsed().as_secs_f64() * 1000.0
}

/// Median and maximum of `n` runs.
fn runs(n: usize, mut f: impl FnMut()) -> (f64, f64) {
    let mut t: Vec<f64> = (0..n)
        .map(|_| {
            let t0 = Instant::now();
            f();
            ms(t0)
        })
        .collect();
    t.sort_by(f64::total_cmp);
    (t[n / 2], t[n - 1])
}

/// Resident memory of this process, in MiB.
fn memory() -> f64 {
    let out = std::process::Command::new("ps")
        .args(["-o", "rss=", "-p", &std::process::id().to_string()])
        .output()
        .unwrap();
    String::from_utf8_lossy(&out.stdout)
        .trim()
        .parse::<f64>()
        .unwrap()
        / 1024.0
}

/// CPU time of this process so far, user + system, in seconds.
#[cfg(unix)]
fn cpu() -> f64 {
    let mut u = std::mem::MaybeUninit::<libc::rusage>::zeroed();
    // SAFETY: `u` is a valid, writable `rusage`.
    let u = unsafe {
        libc::getrusage(libc::RUSAGE_SELF, u.as_mut_ptr());
        u.assume_init()
    };
    let s = |t: libc::timeval| t.tv_sec as f64 + t.tv_usec as f64 / 1e6;
    s(u.ru_utime) + s(u.ru_stime)
}

#[test]
#[ignore = "measurement"]
fn search_at_the_caps() {
    let before = memory();
    let mut i = Index::default();
    let dir = |n: usize| format!("area{}/topic-{}/sub{}", n % 37, n % 211, n % 7);
    for n in 0..MAX_LISTED {
        i.add(&format!("{}/meeting-note-{n}.md", dir(n)), true);
    }
    println!("memory, 50k listed: +{:.0} MiB", memory() - before);
    let mut pool = Vec::new();
    let mut table = |i: &Index, all: bool| {
        for q in ["n", "note", "a12t5", "area3 topic-17 note-99", "zzzz"] {
            let query = Query::new(q);
            let (p50, max) = runs(30, || {
                search(i, &mut pool, &query, all, 50, &HashMap::new());
            });
            println!(
                "{:>7} files, all {all:5} · {q:>22}: {p50:5.1} ms, max {max:5.1}",
                i.len()
            );
        }
    };
    table(&i, false);
    for n in 0..MAX_OTHERS {
        i.add(&format!("{}/picture-of-{n}.png", dir(n)), false);
    }
    println!("memory, both caps: +{:.0} MiB", memory() - before);
    table(&i, false);
    table(&i, true);
}

#[cfg(unix)]
#[test]
#[ignore = "measurement"]
fn a_real_root() {
    let Ok(root) = std::env::var("FINDER_BENCH_ROOT") else {
        println!("FINDER_BENCH_ROOT not set");
        return;
    };
    // Relative to the repository, whatever the test's folder is.
    let base = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
    let root = base.join(root).canonicalize().unwrap();
    let (mem, cpu0) = (memory(), cpu());
    let events = Arc::new(AtomicUsize::new(0));
    let ev = events.clone();
    let t0 = Instant::now();
    let f = Finder::start(root, Rules::default(), move || {
        ev.fetch_add(1, Ordering::Relaxed);
    });
    let rows = |q: &str| match f.query(q, false, &[], None).rows {
        Rows::Recent { entries } | Rows::Fuzzy { entries } | Rows::Path { entries, .. } => {
            entries.len()
        }
    };
    let n = rows("/");
    println!("first `/` rows ({n}): {:.1} ms", ms(t0));
    while rows("md") == 0 && f.status().indexing {
        std::thread::sleep(Duration::from_millis(1));
    }
    println!("first fuzzy rows: {:.1} ms", ms(t0));
    let mut waited = 0;
    while f.status().indexing {
        std::thread::sleep(Duration::from_millis(5));
        waited += 1;
        if waited % 2_000 == 0 {
            println!("  {:.0} s: {:?}", ms(t0) / 1000.0, f.status());
        }
        assert!(waited < 120_000, "still indexing after 10 minutes");
    }
    println!(
        "indexed: {:.0} ms, CPU {:.1} s, {:?}, +{:.0} MiB",
        ms(t0),
        cpu() - cpu0,
        f.status(),
        memory() - mem
    );
    for q in ["/", "n", "note", "readme plan"] {
        let (p50, max) = runs(20, || {
            rows(q);
        });
        println!("{q:>12}: {p50:5.1} ms, max {max:5.1}");
    }
    let Some(secs) = std::env::var("FINDER_BENCH_WATCH")
        .ok()
        .and_then(|s| s.parse::<u64>().ok())
    else {
        return;
    };
    std::thread::sleep(Duration::from_secs(2));
    println!("watching");
    let (c, t, e) = (cpu(), Instant::now(), events.load(Ordering::Relaxed));
    std::thread::sleep(Duration::from_secs(secs));
    let used = cpu() - c;
    println!(
        "watched {:.0} s: CPU {used:.2} s ({:.1} %), {} events to the windows",
        t.elapsed().as_secs_f64(),
        100.0 * used / t.elapsed().as_secs_f64(),
        events.load(Ordering::Relaxed) - e
    );
}

/// Today's walk on the same root, to compare.
#[test]
#[ignore = "measurement"]
fn quick_open_walk() {
    let Ok(root) = std::env::var("FINDER_BENCH_ROOT") else {
        return;
    };
    let t0 = Instant::now();
    let stop = std::sync::atomic::AtomicBool::new(false);
    let mut n = 0;
    let mut at = 0.0;
    let got = crate::quick_open::walk(Path::new(&root), MAX_LISTED, &stop, |b| {
        n += b.len();
        if ms(t0) > at + 10_000.0 {
            at = ms(t0);
            println!("  quick open {:.0} s: {n}", at / 1000.0);
        }
        at < 110_000.0
    });
    println!("quick open: {got:?} in {:.0} ms", ms(t0));
}
