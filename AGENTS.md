# Agent Contract

## Commands

Run every verification step through `scripts/task` (CI and git hooks invoke the same verbs):

- `./scripts/setup` — configure `.githooks/` and link `.rattle`
- `./scripts/task fmt` — normalize formatting in place
- `./scripts/task fmt:check` — fail on formatting drift
- `./scripts/task lint` — `sh -n`, `shellcheck`, hygiene checks, cold `--no-cache` AnTT checks
- `./scripts/task test` — workflow self-tests and Bazel crate test suites
- `./scripts/task build` — build all verified Rattle libraries and the `curdle` executable
- `./scripts/task check` — `fmt:check`, `lint`, `test`, `build`

For single-crate iteration during proof development, run the crate `.dev` target with Bazel:

```sh
bazel run //<crate>:<target>.dev
```

For single-file AnTT specification checks, use an isolated cache directory:

```sh
ANTT_CACHE_DIR=/tmp/curdle-antt-cache .rattle/rattle/build/cargo/release/antt check spec/specs/Lib.antt
```

## Verification Constraints

- Keep zero C or Rust FFI dependencies (`cc_deps` and `rust_deps` stay unset) so `curdle` compiles with an unconditional machine-code verdict.
- Mark every pure protocol, parser, and cryptographic crate `#![targets("x86_64-linux")]` and `#![total]`.
- Mark the network and file I/O binary crate `#![targets("x86_64-linux")]` and `#![never_panics]`.
- Never weaken contracts, strengthen `requires`, add `axioms`, set `proved = False`, or leave holes in AnTT proofs.
- Keep individual crates under 1,000 lines so incremental proofs finish quickly and stay well under the 50,000,000-step declaration limit.

## Workflow

- Never commit directly to `main`. Advance `main` only through squash-merged pull requests.
- Use one worktree, one branch, and one PR per unit of work: `./scripts/agent start <type>/<slug>`.
- `./scripts/task check` must pass before opening a PR. Never pass `--no-verify`.
- Use Conventional Commits (`<type>(<scope>): <imperative subject>`, ≤ 72 chars, no trailing period).
- Include zero model or assistant attribution in commits, trailers, PRs, comments, paths, or documentation.
