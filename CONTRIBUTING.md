# Contributing

## Setup

Run `./scripts/setup` once after cloning to configure `.githooks/` and verify the local toolchain.

## Workflow

`main` advances only through squash-merged pull requests. Local hooks and branch protection block direct commits and pushes to `main`.

Use one worktree and one branch per unit of work:

```sh
./scripts/agent doctor
./scripts/agent start <type>/<slug>
# edit inside the printed worktree path
./scripts/agent check
./scripts/agent commit "<type>: <imperative summary>"
./scripts/agent pr
# after squash-merge:
./scripts/agent done <type>/<slug>
```

Allowed branch types: `feat`, `fix`, `chore`, `docs`, `perf`, `refactor`, `test`.

## Commits

Use Conventional Commits:

- Format: `<type>(<optional-scope>): <imperative subject>`
- Maximum subject length: 72 characters
- No trailing period
- Explain why in the commit body; the diff shows what changed

## Local Checks

All hooks and CI invoke the single task seam:

```sh
./scripts/task fmt        # normalize whitespace and line endings
./scripts/task fmt:check  # verify formatting
./scripts/task lint       # shellcheck, hygiene, cold AnTT checks
./scripts/task test       # workflow self-tests, protocol checks, and Bazel tests
./scripts/task build      # build verified Rattle crates and binary
./scripts/task check      # fmt:check && lint && test && build
```

Never bypass hooks with `--no-verify`. See [docs/conventions.md](docs/conventions.md) for verification rules.
