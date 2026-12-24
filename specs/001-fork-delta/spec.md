# Feature Specification: Zettlr-Pandoc fork delta (baseline)

**Feature directory**: `specs/001-fork-delta`
**Status**: Baseline specification of the existing fork behavior
**Input**: `README.md` (*What's different from Zettlr* and the sections after it), `AGENTS.md` and its numbered subsystem contracts under `docs/agents/`, issue #47.

This spec states, at the level of user workflows, what the fork adds to upstream Zettlr and which assembled-app journey proves each workflow. The detailed behavior, interfaces and invariants of each subsystem are specified in its contract (`AGENTS.md §N`), which this spec cites rather than copies. A Spec Kit feature for a later change creates its own directory and links the contract it amends.

## User Scenarios & Testing

Each Independent Test names an existing spec file. Under constitution Z6 only the `e2e/` journeys are acceptance; the `test/` files are diagnostics. Issue #47 tracks the complete set of journeys the fork requires; this list is the existing evidence, not a claim that #47 is satisfied.

### User Story 1 — Open, edit and save a document with exact bytes (Priority: P1)

A user opens a workspace Markdown file and sees exactly its bytes; switching files quickly never lets a late load replace the active document; a save after typing is accepted (§14).

**Independent Test**: `e2e/document-open.spec.ts` (regression for #44, a nonempty file opening into an empty editor). *Open defect: #237, a save right after typing is refused on a busy start.*

### User Story 2 — Math rendered with the central macros (Priority: P1)

Inline and display math show their source while the cursor is inside and render with bundled MathJax (CommonHTML, mhchem, no CDN) when it leaves, using the macros projected from `~/.pandoc/styles/macros/`; `\[ \]` and `\( \)` delimiters are handled on every parser, AST, HTML and widget path (§1, §2).

**Independent Test**: `e2e/math-click-to-edit.spec.ts`, `e2e/inline-math-background.spec.ts`; diagnostics `test/load-mathjax-macros.spec.ts`, `test/desktop-macro-refresh.spec.ts`, `test/editor-latex-delimiters.spec.ts`.

**Acceptance Scenarios**:

1. **Given** a missing or malformed central projection, **When** the editor loads macros, **Then** the problem is reported and no bundled default set is used (README *MathJax macros*; §1).

### User Story 3 — Every export goes through Pandoc (Priority: P1)

HTML, LaTeX and PDF exports run through Pandoc with the user's filters, templates and macros; export items come from `exportItems`; the Chromium "Simple PDF" path does not exist (§3).

**Independent Test**: `e2e/pdf-export.spec.ts`, `e2e/html-export-packaged.spec.ts`, `e2e/export-item-from-preferences.spec.ts`, `e2e/project-export-failure.spec.ts`. *Open: #232 (reveal.js network use, writers without macros, worker error after export), #234 (LaTeX profile makes chapters for `amsart`).*

### User Story 4 — Review external edit propositions (Priority: P1)

An external tool proposes a unified patch against the editor's working text with its SHA-256 baseline and the Agent API token; the editor refuses a stale baseline (`REVISION_MISMATCH`) and otherwise opens a review in which each chunk is accepted, annotated or rejected (README *External review propositions*; §6, §14).

**Independent Test**: `e2e/review-diff-composite.spec.ts`, `e2e/review-diff-save-gate.spec.ts`, `e2e/review-authority-sync.spec.ts`, `e2e/quit-with-open-review.spec.ts`, `e2e/review-persistence-failure.spec.ts`. *Open: milestone #66 (review model rework); #243 (collaboration state store to SQLite).*

### User Story 5 — Agent API (Priority: P2)

A local agent with the token reads and edits documents through the API described by `openapi.yaml`, including its MCP endpoints and tunnels (§6).

**Independent Test**: `e2e/agent-api-operations.spec.ts`, `e2e/agent-api-port-in-use.spec.ts`.

### User Story 6 — Wikilinks and cross-references (Priority: P2)

Wikilinks resolve title-first and show chips; references show hover, badges that open their citing locations, rename and link-update previews (§8, §28).

**Independent Test**: `e2e/wikilinks.spec.ts`, `e2e/wikilinks-title-first.spec.ts`, `e2e/cross-reference-hover.spec.ts`, `e2e/reference-rename-preview.spec.ts`, `e2e/link-update-preview.spec.ts` (badge regression: #46).

### User Story 7 — Citations (Priority: P2)

Citation keys resolve against the configured library on its own thread with the selected CSL style; an unknown key or unreadable style is reported (§12).

**Independent Test**: `e2e/citation-style.spec.ts`, `e2e/citation-library-thread.spec.ts`, `e2e/citation-tooltip-unknown-key.spec.ts`, `e2e/unreadable-citation-style.spec.ts`.

### User Story 8 — Quarto books (Priority: P2)

A Quarto manifest defines chapters and parts of a bound book, its bibliography union and reference labels (§4).

**Independent Test**: `e2e/quarto-bound-book.spec.ts`, `e2e/quarto-bibliography-union.spec.ts`, `e2e/quarto-reference-label.spec.ts`.

### User Story 9 — TikZ (Priority: P3)

TikZ blocks render through `packages/tikz-render` with the central macro graph and open in the Visual TikZ Editor (§7).

**Independent Test**: `e2e/tikz-live-preview.spec.ts`, `e2e/desktop/tikz-external-editor.spec.ts`.

### User Story 10 — Snippets and QuickTeX (Priority: P3)

Snippets come from a standard `.code-snippets` file; QuickTeX expands an exact keyword on Space from the user's real Vimscript configuration evaluated by Neovim, and a miss inserts an ordinary space (README *Portable snippets*, *QuickTeX*; §30).

**Independent Test**: `e2e/quicktex-unavailable.spec.ts`; diagnostic `test/snippets.spec.ts`.

### User Story 11 — Desktop launcher (Priority: P3)

The desktop entry refreshes the central macro projections, rebuilds a stale package through `just package`, starts it under `direnv exec "$HOME"`, focuses a running instance of the same profile and fails loudly otherwise (AGENTS.md *The global-app launcher*; `docs/agents/desktop-launcher.md`).

**Independent Test**: `just test-e2e-desktop` workstation milestone (private recipe).

### Edge Cases

- An unreadable file or folder (§19), a missing workspace (§24) and a refused export destination (`e2e/export-open-refused.spec.ts`) are reported without losing other state.
- A renderer crash or hang is recovered (§17).
- A command editing several documents shows a workspace edit preview (§28).

## Requirements

- **FR-001** Each fork workflow above MUST have at least one assembled-app journey meeting the proof boundary of #47 (constitution Z6). *Current state: User Story 11 has only the workstation milestone; #47 is open.*
- **FR-002** Every change MUST keep the invariants of AGENTS.md *Rules for every change* (constitution Z3).
- **FR-003** Macros, export profiles and snippets MUST come from the user's central configuration, never from app-local copies or defaults (constitution Z2).
- **FR-004** Collaboration state MUST be stored in SQLite rather than JSON files with hand-maintained indexes (#243). *Current state: not met.*
- **FR-005** The document lint service MUST NOT maintain a second generic job queue (#242). *Current state: not met.*

## Key Entities

- **Document**: a workspace text file keyed by its real path, with its identity and sidecars (§14).
- **Review proposition**: a unified patch, its baseline SHA-256 and description, adjudicated chunk by chunk.
- **Export item**: an entry of `exportItems` backed by a Pandoc defaults profile (§3).
- **Macro projection**: the generated MathJax JSON derived from `~/.pandoc/styles/macros/` (§1).

## Success Criteria

- **SC-001** Each P1 story's listed `e2e/` journeys pass on a verified package in the hosted `Unit Tests / Lint` check of each push (`just test-e2e-core`); the journeys of the other stories pass in its daily run.
- **SC-002** #47 is closed with every fork workflow covered.

## Assumptions

- Behavior not listed here and not in a subsystem contract is upstream Zettlr (constitution Z1).

## Open decisions and tracked defects

#47 (journey coverage), #66 (review model), #70 (suite latency), #237, #236 (lint macro aliases), #234, #232, #229 and #62 (flaky journeys), #241 (editor behavior from retired prototypes), #242, #243, #57 (open files in a running dev instance).
