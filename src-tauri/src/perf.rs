//! `debug.perf` (EDITOR_SPEC §13.1 "Measurement"): startup phases and
//! per-update timings, written to the log (`logs.rs`) when on.
//!
//! On when the `debug.perf` setting is true, `POME_DEBUG_PERF=1` is set or
//! `--debug-perf` is passed.

use crate::logs;

const ENV_VAR: &str = "POME_DEBUG_PERF";
pub const FLAG: &str = "--debug-perf";

/// Whether `debug.perf` is forced on by these arguments / environment value.
pub fn requested(args: impl IntoIterator<Item = String>, env: Option<&str>) -> bool {
    matches!(env, Some(v) if !v.is_empty() && v != "0") || args.into_iter().any(|a| a == FLAG)
}

/// Forced on by the environment or the command line of this process.
pub fn forced() -> bool {
    let env = std::env::var(ENV_VAR).ok();
    requested(std::env::args().skip(1), env.as_deref())
}

pub fn enabled() -> bool {
    logs::perf_enabled()
}

/// Logs one line, timestamped now (no-op when `debug.perf` is off).
pub fn log(what: &str) {
    logs::perf(None, what);
}

/// Logs one line that happened at `at` (epoch ms, from the webview's clock)
/// or now; IPC delay would otherwise skew the frontend's phases.
pub fn log_at(at: Option<f64>, what: &str) {
    logs::perf(at, what);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(a: &[&str]) -> Vec<String> {
        a.iter().map(|s| (*s).to_owned()).collect()
    }

    #[test]
    fn requested_by_env_or_flag() {
        assert!(!requested(args(&["a.md"]), None));
        assert!(!requested(args(&["a.md"]), Some("0")));
        assert!(!requested(args(&["a.md"]), Some("")));
        assert!(requested(args(&["a.md"]), Some("1")));
        assert!(requested(args(&["--debug-perf", "a.md"]), None));
    }
}
