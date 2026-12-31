# Zettlr-Pandoc Constitution

This constitution states the principles that govern the Zettlr-Pandoc fork. It
does not restate the subsystem contracts: [AGENTS.md](../../AGENTS.md) and the
contracts it indexes under `docs/agents/` (cited as `AGENTS.md §N`) are the
detailed, normative specification of each part of the fork delta, and this
document makes them binding. Where a contract and this constitution disagree,
amend one of them in the same change; do not leave the conflict for an agent to
resolve.

## Sources

| ID | Source |
| --- | --- |
| [AG] | `AGENTS.md` (fork wiring, Rules for every change, Subsystem contracts, Traps, Review guidelines) |
| [RM] | `README.md` (What's different from Zettlr, MathJax macros, Portable snippets, Focused tests, External review propositions) |
| [E2E] | `docs/agents/e2e-runs.md` (§13) |
| [I47] | Issue #47, *Gate fork development on real Electron user workflows* |
| [I70] | Issue #70, *E2E feedback latency* |
| [I243] | Issue #243, replace the collaboration JSON-file database with SQLite; [I242] issue #242, stop maintaining a second job queue |
| [SK] | `dzackgarza/ai` `spec-kit/workflows/README.md`, *Constitution defaults* |

## Core Principles

### Z1. The fork is upstream Zettlr plus a documented delta

Everything not described in [RM] and [AG] is stock upstream Zettlr, and its
upstream documentation applies. Every fork behavior is part of the documented
delta: a change that adds or alters fork behavior updates the subsystem
contract that owns it, or adds a new numbered contract to the table in [AG].
The app is branded `Zettlr-Pandoc` and keeps its own profile
(`~/.config/Zettlr-Pandoc/`), separate from any stock Zettlr install. Contract
numbers are stable, so `AGENTS.md §N` references in source stay valid.

### Z2. Pandoc and `~/.pandoc` own the document semantics

Every export goes through Pandoc; the upstream Chromium "Simple PDF" path stays
removed [RM]. TeX macros are owned by `~/.pandoc/styles/macros/`; the app reads
the generated MathJax projection read-only and never seeds, edits, bundles,
prefers or falls back to an app-local macro file (§1). Missing or malformed
central configuration is reported, not replaced by defaults [RM]. Exports read
`exportItems`; no surface keeps its own list of export profiles [AG Traps].
Snippets use the standard VS Code `.code-snippets` format [RM].

### Z3. The Rules for every change are invariants

The bullets under *Rules for every change* in [AG] are constitutional
invariants: real-path resolution and `isInsideRoot`-family containment instead
of `startsWith` (§11); workspace listing through the FSAL (§10); authored text
writes through `writeTextFile`/`createTextFile` (§16); external tools through
`runProcess`/`probeTool` (§25); failing commands throw an `Error` naming the
file and the cause (§15); main-process messages through the IPC helpers
(§17, §26); no request makes a window wait for the main process (§9). A
violation is a defect even when tests pass.

### Z4. Fail loudly and visibly

A command that cannot do its work reports the file and cause (§15); the
launcher fails loudly on build or launch failure [AG]; an assembled-app window
error fails its spec file unless the spec declares that exact message [E2E].
The global bridge-burning policy rules (`POLICY.FAIL_OPEN`,
`POLICY.NO_ERROR_DISCARD`, `POLICY.RUNTIME_DEFAULT`, `POLICY.NO_HIDDEN_CONFIG`,
`POLICY.NO_TYPE_ESCAPE`) apply and are not waivable by a PR description [AG].

### Z5. A build is valid only when proved fresh

The packaged app is valid only when `scripts/verify-build.py` proves the
`app.asar` was rebuilt from the starting commit and its source fingerprint
matches the current application inputs [AG Build process]. Use `just package`
or `just verify-build`, never the raw production command. A build ended by a
signal fails (#71). The fingerprint covers package inputs only; a path that
cannot reach the package is excluded explicitly.

### Z6. Acceptance is a real user workflow in the assembled app

A fork workflow is accepted only when a built-from-source Electron process is
driven as a user would: isolated workspace and config, visible UI input, real
renderer IPC, main-process providers, filesystem, subprocess and export
boundaries, assertions on visible state and persisted files, and retained
artifacts on failure [I47]. Unit, component and provider tests are diagnostics
and do not satisfy acceptance. A test that injects the expected result, mocks
Electron, IPC, providers, the filesystem, Pandoc, Flowmark, TikZ or the export
recipe, or would pass while the workflow is broken, is inadmissible.

### Z7. Tests own their state and are diagnosed, not retried

A spec file owns the state it reads (its own temporary directory, no module
state set by another file), because the unit suite runs in parallel workers
[AG Traps]. A failing spec is run once with its log kept and the log is read
for the cause; it is not rerun to see whether it fails again [AG]. Removing a
surface moves the tests of its rules to the surface that now owns them in the
same commit [AG Traps]. An e2e run and a `just package` build each use most of
the workstation's memory, so run one at a time [AG].

### Z8. Use established tools; do not reinvent infrastructure

Adapt a standard tool with a thin adapter rather than reimplementing it. The
collaboration JSON-file database and hand-maintained indexes are to be
replaced with SQLite [I243], and the document lint service is not to keep a
second generic job queue [I242]. A gap in a standard tool justifies an
adapter, not a reimplementation.

## Engineering defaults particular to this repository

These apply the global defaults in [SK] to this repository.

- **E1. Tier 1.** The Tier 1 core behavioral acceptance is the set of
  assembled-app journeys required by [I47] and listed per subsystem in
  `specs/001-fork-delta/spec.md`; each is run through `just test-e2e-file` on a
  prepared package.
- **E2. Feedback loop.** `specs/000-feedback-loop/spec.md` is the one
  specification of the development feedback loop and its timing; no other spec
  states timing.
- **E3. Desktop tests prepare their package automatically.** After workstation
  preflight, the desktop runner uses the build verifier to refresh a missing
  or stale package before starting the test clock. Isolated lanes use
  `just test-prepare desktop` for explicit preparation. Dependency installation
  stays explicit through `just test-prepare dependencies` with the Bun version
  declared in `package.json` [AG Traps].
- **E4. Formatting.** Code files a commit changes are formatted with the global
  Biome configuration, file by file, never Markdown [AG Traps].

## Work order

Select the work unit with itree; its GitHub issue holds the current plan,
tasks, progress and evidence, and Spec Kit is used to plan and execute it
[AG, planning migration]. Vault plan cards referenced in [AG] are records to
migrate into their owning issues, preserving task IDs, order, prerequisites,
acceptance criteria and evidence; an open obligation stays open. Read the
subsystem contract before changing, debugging or writing a spec for that
subsystem.

## Governance

This constitution and the subsystem contracts it makes binding supersede
conflicting guidance in transient documents. Amendments are made in place with
a version bump: MAJOR when a principle is removed or reversed, MINOR when a
principle or default is added or materially expanded, PATCH for clarifications.
Review checks compliance with Z1–Z8 and the review guidelines in [AG].

**Version**: 1.0.1 | **Ratified**: 2026-12-12 | **Last Amended**: 2026-12-31
