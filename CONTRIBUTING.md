# Contributing

pome is built step by step, mostly by coding agents, from written specs and plans.

- [`AGENTS.md`](AGENTS.md): commands, layout, rules, git conventions (Conventional Commits, trunk-based).
- [`dev/spec/`](dev/spec/): target behavior.
- [`dev/PLAN.md`](dev/PLAN.md) (phases, steps) · [`dev/PROGRESS.md`](dev/PROGRESS.md) (status, next step) · [`dev/plan/`](dev/plan/) (step briefs) · [`dev/notes/`](dev/notes/) (decisions, measurements).

## Tests

```sh
npm test               # frontend tests (vitest)
cargo test --workspace # Rust tests
npm run ci:local       # every CI check
```
