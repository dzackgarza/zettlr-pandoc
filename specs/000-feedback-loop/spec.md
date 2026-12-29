# Feature Specification: Development feedback loop

**Feature directory**: `specs/000-feedback-loop`
**Status**: Baseline specification of the existing loop and its unmet requirements
**Governing sources**: constitution E2–E3; `README.md` *Focused tests*; `docs/agents/e2e-runs.md` (§13, *Focused feedback repair*); the global *Constitution defaults* in `dzackgarza/ai` `spec-kit/workflows/README.md`; issue #70.

This is the repository's one feedback-loop specification (constitution E2). It is the only spec that states timing.

## Current state (measured from `justfile` at the commit that added this spec)

| Recipe | Visibility | What it runs |
| --- | --- | --- |
| `test-file FILE [TEST_NAME]` | public | Unit paths: `ai-test-focus --runner mocha` with the repo launcher, one literal file or exact full title, 60 s bound, retained output and JUnit under `.git/ai-review-ci/test-focus/`. `e2e/` paths dispatch to `test-e2e-file`; `e2e/desktop/` paths to `test-e2e-desktop`. Fails when dependencies are not prepared. |
| `test-e2e-file FILE [TEST_NAME]` | public | Verifies the prepared package (`verify-build.py --verify-only`), then one file or case in the isolated lanes runner, `timeout 60s`, `--file-limit-seconds 60`. No install or build. |
| `test-prepare dependencies\|desktop` | private | Explicit dependency install with the declared bun, or a verified package build when stale. |
| `test-commit` / `test-push` | private | `ai-review-ci local-check --scope staged` / `--scope push`. |
| `test-ci` | private | Frozen install, Electron sandbox setup, the shared `bun.just` CI tier. |
| `test`, `test-e2e`, `test-e2e-desktop`, `test-references`, `test-reference-ui`, `test-pandoc-config-integration` | private | Full or multi-file suites and milestones. |
| `test-annotations-animation`, `test-flowmark-integration`, `test-zotero-integration` | **public** | One spec file each with Mocha timeouts of 240 s, 180 s and 240 s; the last two need installed Flowmark or a running Zotero with its add-ons. |

Retained evidence of the loop's own repair (red and green runs, timings) is tabled in §13.

## User Scenarios & Testing

### User Story 1 — One unit file or case in seconds (Priority: P1)

**Independent Test**: on a prepared checkout, `just test-file` on one unit spec file finishes within 60 s and leaves its log and JUnit under `.git/ai-review-ci/test-focus/`; the same file with a title that matches no case fails. *Current state: met (§13 evidence: native literal case selection `run-ckgje8kl`, 5.33 s).*

### User Story 2 — One assembled-app case against a verified package (Priority: P1)

For workstation tests under `e2e/desktop/`, run `just test-file FILE [TEST_NAME]`
directly. The desktop runner preflights the environment, refreshes a missing
or invalid package, then runs the selected test with its own 60-second bound.
A second invocation with unchanged inputs and package bytes reuses the build.
The following explicit preparation rule applies to the isolated lanes.

**Independent Test**: after an application-source edit without `just test-prepare desktop`, `just test-e2e-file e2e/window-frame-scripts.spec.ts` is refused with the preparation command; after preparation it runs the one file within 60 s. *Current state: met (§13: rejected in 0.11 s; one case in 13.73 s).*

### User Story 3 — Hook gates check exactly the staged index and outgoing refs (Priority: P1)

*Current state: met by delegation to `ai-review-ci local-check`; the shared Git hook keeps its documented fork exemption from verification (AGENTS.md).*

### User Story 4 — Full suites fit their boundary (Priority: P2)

The complete unit suite, packaged build and e2e shards run in CI. *Current state: not met — issue #70 records 600 s per-test timeouts and 12–14 minute serial suites.*

## Requirements

- **FR-001** `just --list` MUST expose only genuine focused checks with a 60 s default bound (justfile skill in `dzackgarza/ai`; global default *Feedback cadence*). *Current state: not met — `test-annotations-animation`, `test-flowmark-integration` and `test-zotero-integration` are public with 180–240 s timeouts, and the last two depend on externally running or installed services.*
- **FR-002** Focused recipes MUST NOT install, build or start services; preparation stays in `test-prepare` (constitution E3). *Current state: met.*
- **FR-003** A focused selector MUST reject a missing file, a directory, several files and a selection of zero cases. *Current state: met for unit files through `ai-test-focus`; for `test-e2e-file` the lanes runner's handling of a zero-case selection is not stated in §13.*
- **FR-004** A focused run MUST be killed with its descendants when the invoking `just` is killed. *Current state: met (`setpriv --pdeathsig KILL`, §13 lifetime evidence).*
- **FR-005** Every focused, hook and CI run MUST record command, scope, bound, exit status, elapsed time and the tested revision, and the timing history MUST be kept where the ecosystem decision places it. *Current state: partially met — `ai-test-focus` records command, cwd, bound, exit and elapsed under `.git/ai-review-ci/` (outside Git), without the revision; the location conflicts with the global default "ship them with the repo" ([dzackgarza/ai#84](https://github.com/dzackgarza/ai/issues/84)).*
- **FR-006** Full-suite and assembled-app CI runs MUST complete within the budget set in issue #70. *Current state: not met (#70).*

## Success Criteria

- **SC-001** Each public recipe in `just --list` runs one file or case within 60 s on a prepared checkout without external services.
- **SC-002** The ecosystem timing-history decision (ai#84) is applied here.

## Open decisions

- The three public integration recipes (FR-001): the justfile skill requires each to be either private or a focused 60 s selector; this spec records the unmet requirement and does not change the recipes.
- Timing location: [dzackgarza/ai#84](https://github.com/dzackgarza/ai/issues/84).
- Full-suite latency: issue #70.
