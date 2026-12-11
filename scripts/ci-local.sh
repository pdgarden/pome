#!/bin/sh
# Local equivalent of the CI `checks` + `macos` jobs (.github/workflows/ci.yml),
# run before each commit while Phase 8 lives on the local `feat/rich-view` branch.
# Usage: npm run ci:local            all checks, stops at the first failure
#        npm run ci:local -- --visual  also the Playwright visual baselines
#                                      (CI's macos-latest is the reference: small
#                                      local pixel diffs are not failures by themselves)
set -eu
cd "$(dirname "$0")/.."
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"

start=$(date +%s)
step() {
  printf '\n\033[1m== %s\033[0m\n' "$1"
  shift
  "$@"
}

step 'lint' npm run lint
step 'typecheck' npm run typecheck
step 'frontend tests' npm test
step 'vite build' npm run build
step 'release checks (CSP, no remote URLs)' node scripts/check-release.mjs
step 'cargo fmt' cargo fmt --all --check
step 'cargo clippy' cargo clippy --workspace --all-targets -- -D warnings
step 'cargo test' cargo test --workspace

# CI's "no stray files": pending insta snapshots must be reviewed, not left behind.
stray=$(git ls-files --others --exclude-standard | grep -E '\.(snap\.new|pending-snap)$' || true)
if [ -n "$stray" ]; then
  printf '\nPending snapshots (review them: INSTA_UPDATE=always or delete):\n%s\n' "$stray"
  exit 1
fi

if [ "${1:-}" = "--visual" ]; then
  step 'visual baselines' npm run visual
fi

printf '\n\033[32mci:local green\033[0m in %ss\n' "$(($(date +%s) - start))"
