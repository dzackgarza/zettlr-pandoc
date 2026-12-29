# Implementation Plan: One rendering for Zettlr and the card app

**Branch**: `develop` | **Date**: 2026-12-24 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/002-shared-rendering/spec.md`

This plan uses the short names Z, C, PE, ME, SP and MF of [research.md](research.md).

## Summary

A Markdown construct on a card must look and act as it does in Zettlr. Today the package `@dzack/pandoc-editor` (PE) composes seven constructs, and mathematics is the eighth. All other constructs are in the editor directory of Zettlr (ME) and use its Electron window, its configuration and its services directly. The card app shows their source, or has a second implementation.

- The presentation of each construct moves from ME into PE. It gets what it needs from one argument, the host service interface ([host.md](contracts/host.md)).
- Zettlr and the card app each implement that interface over their own services. [card-backend.md](contracts/card-backend.md) gives the services that the card app gets.
- The logic of three services moves into packages that both apps import: the citation formatter, the TikZ preview pane, and the reference index.
- The behaviour contracts give the expected results at one fixed revision of Zettlr. One comparison set runs in both apps and checks them.

[inventory.md](inventory.md) lists each file that moves, splits or stays. [research.md](research.md) gives the decision for each part, with the alternatives.

### Exact scope of the present difference

- The renderers of the front matter card and of the Pandoc attributes read one preference that the facet `previewConfig` already carries. They need no new service. Their move needs only the settings of T009.
- The review chunks (`ME/index.ts:546`) and the highlighted ranges (`ME/editor-extension-sets.ts:263`) are also composed in ME only. T042 and T015 move them.
- `markdownRenderers()` composes seven constructs. The mathematics widget is composed beside it.

## Technical Context

**Language/Version**: TypeScript with Vue in Zettlr; TypeScript with React, Python 3.12 or later, and Rust in the card app

**Primary Dependencies**: CodeMirror 6 and Lezer, MathJax, citeproc-js, `@dzack/tikz-render`, Electron (Zettlr), Tauri 2 (cards), Flowmark, LanguageTool, Nodehun (Zettlr), `chunspell` and `watchfiles` (cards)

**Storage**: No new store of the user's work. The card app adds `view.json` to its configuration directory. Its cache directory gets the kept parse of a library file and the failures of the last diagram job ([data-model.md](data-model.md)). The learning record does not change.

**Testing**: Zettlr: the test files of `test/` and `packages/*/test/`, and the journeys of `e2e/`. Cards: `bun test` files, host scripts, browser scenarios, the native test and the installation test

**Target Platform**: Linux desktop

**Project Type**: Two desktop applications that share packages of one repository

**Performance Goals**: Not stated by the request

**Constraints**: One implementation of each rendering. The card app starts no diagram compilation when it displays a card. A card in Study is read-only. Zettlr keeps its present behaviour

**Scale/Scope**: Not stated by the request

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

### Zettlr fork (constitution 1.0.0)

| Rule | Result |
| --- | --- |
| Z1, documented difference to upstream | Pass. A task that changes a behaviour or an owner changes the paragraph of `docs/agents/` in the same commit. T056 does the final reading only. |
| Z2, Pandoc and `~/.pandoc` own the semantics | Pass. Macros, templates and filters are read. No task writes them. |
| Z3, rules for every change | Pass. File access, processes and IPC stay in Zettlr behind the host interface. A package has none of them. |
| Z4, fail visibly | Pass. A host has no optional service (FR-003). Each failure has a text and a place in the contracts. |
| Z5, fresh build | Pass. Journeys run against a build that the recipe proves fresh. |
| Z6, acceptance in the assembled app | Pass. The comparison set runs as a journey of the assembled app. Test files diagnose. |
| Z7, tests own their state | Pass. A moved rule moves its test in the same commit. |
| Z8, established tools | Pass. CodeMirror's lint and tooltip extensions, citeproc-js and the present parsers stay in use. |
| E1 to E4 | Pass. The tasks name the focused recipes. Formatting covers changed code files only. |

### Card app (constitution 3.3.1, amended to 3.4.0)

| Principle | Result |
| --- | --- |
| I, Markdown decks are the source | Pass. A change on a card is an edit of its deck file. |
| II, shared rendering | Pass, with one amendment. The plan removes the second renderings that the principle forbids. The live preview pane of FR-053 compiles the text under the cursor while the person writes it. The principle says that a diagram does not compile when a card is shown; the amendment states the pane as a tool of the editor, not a display of a card. |
| III, dependencies first | Pass. The new code comes from Zettlr, or is an adapter to a library. |
| IV, fail loudly | Pass. |
| V, proof through the application | Pass. Each task names a scenario, a host script or a native case. |
| VI and IX, learning record and core | Pass. No task changes the record, its format or the core. |
| VII, one copy | Pass. |
| VIII, XDG places | Pass. [data-model.md](data-model.md) gives the place of each file. |
| X, learning decisions rest on research | Pass. No task changes the task, the order, the time or the feedback of Study. Study shows the same content as before with the constructs rendered. |
| XI and XII, research and timing history | Pass. The research is in this directory. The scenarios write their evidence as now. |
| Technical Constraints, no network | Amendment. A frame, a link preview and the web service of a check use the network when the card or a setting names them. |

FR-101 requires both amendments. They are in the constitution of the card app since its version 3.4.0.

### After Phase 1

The contracts and the data model add no store of learning data, no second parser and no second renderer. The result of both tables stays. Complexity Tracking gives the four places with more parts than the simplest design.

## Project Structure

### Documentation (this feature)

```text
specs/002-shared-rendering/
├── spec.md
├── checklists/
├── research.md
├── inventory.md
├── data-model.md
├── plan.md
├── quickstart.md
├── contracts/
│   ├── text-and-tables.md
│   ├── blocks.md
│   ├── links.md
│   ├── checks.md
│   ├── host.md
│   └── card-backend.md
└── tasks.md
```

### Source Code (repository root)

```text
zettlr-pandoc
├── packages/
│   ├── pandoc-editor/src/       # presentation of all constructs, host.ts, settings.ts, view-mode.ts, references/, checks/
│   ├── citeproc/                # new: citation formatter
│   ├── tikz-preview/            # new: preview pane
│   └── tikz-render/             # packing for the visual editor's archive
├── source/common/modules/markdown-editor/   # Zettlr's host, collaboration logic, window parts
├── source/app/service-providers/            # hosts of the packages: files, processes, IPC
├── test/ and packages/*/test/
└── e2e/

math-flashcards
└── desktop/
    ├── src/                     # editor host, citation worker, view controls, preview pane
    ├── src-tauri/               # event path, CSP, capabilities
    ├── backend.py               # settings, citation source, pages, figures, processes
    └── tests/
```

**Structure Decision**: The packages of the Zettlr repository hold all shared code. The card app links them as it links PE now. No package that the card app links has a dependency of the form `workspace:*`, because bun does not resolve one below a `file:` link (research.md, "Links between packages").

## Rules for each task

1. Each task is one commit in its repository. [Zettlr tasks](tasks.md) and [card tasks](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) share issue #254. The receiving task names the supplying repository, commit and task IDs. T121 delivered the single-document editor of issue 13. Its recorded installation supplies T065, so the rest of the first card milestone can use the new package.
2. The host type requires every member. Each card update supplies all new members together. Use the exact package commit that provides those members and record its identity. The card app links the checkout and installs a copy with `--backend=copyfile`. Both `bun update` and `just install` refresh the link. Keep a checkout with the v1.4 host and T032 for T143. T146 then updates the editor and host together. Later host changes use the preceding card result and its install record.
3. A renderer that moves is composed in `markdownEditor()` and leaves the list of ME in the same commit. There is one implementation at each point. The option `renderers` goes in T054, when its list is empty.
4. Until T140 the card app shows its `tikzcd` figures with the widget of its issue 13, and `previewSuppression` keeps the renderers of the package out of those ranges. So no diagram shows twice.
5. The expected results of the comparison set come from Zettlr at `4080d325fa4e130389bb30911b8ce03689a26052`. A task does not change them. Where the assembled app at that revision shows something that a contract does not say, T001, T002 or T055 completes the contract.
6. The acceptance tests in [tasks.md](tasks.md) are fixed before the work on the task. A name with "(new)" does not exist now. All others exist.
7. The acceptance of a task here runs by `just test-file` and `just test-e2e-file`. The acceptance of a milestone is `just test-e2e`, which the workflow `check.yml` runs in four parts at the push of the milestone; its result is the record of the milestone. Each milestone of the card app has a delivery run of its own. That run ends with `just install`, and its result is the record of that milestone.
8. Replan a unit that exceeds its budget. The original estimates of T001, T002 and T121 predate the comparison cases and browser measurements.
9. A construct comes to the cards in one milestone, and some of its gestures come later: the Mod-click with T037, the text menu and the command keys with T050. The [specification of the card app](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/spec.md), "Cases of the comparison set", says for each contract section and each gesture which card task runs its cases.

## Outcomes in the two applications

The [plan](plan.json) owns the task definitions, paths, acceptance and budgets. [The task list](tasks.md) gives the inspection for each outcome. In the card app, [the specification](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/spec.md) assigns each comparison case and gesture to its task.

| Version | Zettlr | Hours | Card app | Hours |
| --- | --- | --- | --- | --- |
| v1.1 | Edit a document with the owner’s rendering preferences | 29 | Edit each card field as a single Zettlr document | 15 |
| v1.2 | Navigate a structured document in Preview and Raw | 20 | Read a labelled theorem and switch card views | 15 |
| v1.3 | Inspect links and images without editing a read-only document | 14 | Preview links and images safely in Study | 14 |
| v1.4 | Edit a TikZ figure with a live preview | 11 | Edit a figure inside its card and preview the result | 20 |
| v1.5 | Trace a citation or reference to its source | 28 | Follow sources and references while studying a card | 27 |
| v1.6 | Review edits and repair a document with diagnostics | 21 | Correct a deck and review a rename across decks | 19 |
| v1.7 | Edit tables and text the same way in both installed apps | 21 | Edit tables and use the full text menu in the installed card app | 17 |

### Inputs from the other application

The receiving task checks the exact producer commits and test record. Each receiving task identifies its upstream tasks and required evidence. Both lists link the same issue, so a cross-application receipt names the supplying repository explicitly. Each row below lists the receiving task in each application.

| Version | Card app takes the editor | Zettlr takes the card result |
| --- | --- | --- |
| v1.1 | T122 | T058 |
| v1.2 | T126 | T059 |
| v1.3 | T131 | T060 |
| v1.4 | T136 | T061 |
| v1.5 | T142 | T062 |
| v1.6 | T150 | T063 |
| v1.7 | T156 | T064 |

For v1.7, T156 takes the complete editor through T054 at a held commit with its end-to-end results. T157, T158, T159, T161 and T160 cover installation and comparison on the cards. T064 checks the card release on `main`. T056 then checks the inventory and the final record on `develop`. Compare the editor tree to the revision T156 used. A change to that input requires a new comparison.

### Existing implementation evidence

The [preserved revision eba3a1825](https://github.com/dzackgarza/zettlr-pandoc/blob/eba3a1825d9164291ea124d62890a292cd7b78dd/specs/002-shared-rendering/tasks.md) records the completed work for T001–T005, T007, T009, T010 and T065. Retain its expanded comparison fixtures, [review findings](https://github.com/dzackgarza/zettlr-pandoc/blob/eba3a1825d9164291ea124d62890a292cd7b78dd/specs/002-shared-rendering/debt.md) and correction of #257. [Run 51622431177](https://github.com/dzackgarza/zettlr-pandoc/actions/runs/51622431177) covers 1b0facdb9. The later merge at eba3a1825 passed the type check. Its full run was cancelled. Check the merged revision before crediting delivery on `develop` ([issue 254](https://github.com/dzackgarza/zettlr-pandoc/issues/254)).

## Evidence for the order

Each entry gives a capability that a task uses, and what provides it. The prerequisites in the two task lists give the complete order.

| Task | Capability | Provided by |
| --- | --- | --- |
| T005 | An editor that both apps compose, with a mathematics widget | Present: `markdownEditor()` in PE, imported by `MF/src/editor.tsx` |
| T005 | A package whose interface may change, because the card app has delivered the last work that uses the present one | T065 |
| T012, T019, T026, T035, T038, T066, T040, T048, T050 | A package whose required host members may change, because the card app has delivered the milestone before | T058 to T063 |
| T012 | The index behind the reference data field | T010 |
| T023 | The render client that the image widget calls (ME/renderers/render-images.ts:16) | Same task: `tikz.render` |
| T034 | The front matter of a document and the formatter | T014, T032 |
| T036 | `images.htmlSource` for a figure in a tooltip | T023 |
| T037 | `WikilinkIndex` in a web view | T004 |
| T040 | The reference data field that the rename offer reads (ME/plugins/reference-key-edit-prompt.ts:41) | T012 |
| T045 | The context of a document: references, bibliographies | T010, T034 |
| T045 | `wikilink-target`, `wikilink-resolution` and the TikZ source blocks, which the Flowmark context and the TikZ findings import (`source/app/util/flowmark-lint-context.ts:10-11`, `tikz-compiler-findings.ts:1`) | T004 |
| T066 | `renderReferencePreview`, which the panel of a label calls (ME/autocomplete/at-symbols.ts:129) | T036 |
| T053 | `editorMenuAccelerator`, which the items of **Transform** import (ME/context-menu/transform-items.ts), with `cmShortcutToElectron` below it | Same task |
| T053 | `getCustomShortcut`, which `editorMenuAccelerator` calls (ME/context-menu/menu-accelerator.ts:45), and `EditorShortcutName` | T066 |
| T066 | The user shortcuts in the settings of the package | T007 |
| T053 | The user shortcuts in the settings of the package | T007 |
| T050 | The toggle of readability, which ME/commands/editor-commands.ts imports | T016 |
| T050 | The column, row and table commands, which ME/keymaps/default.ts binds | T043 |
| T050 | `getTransformSubmenu` and `copyAsHTML`, which the text menu imports (ME/context-menu/default-menu.ts:31, :33) | T053 |
| T050 | Suggestions for a misspelled word | T048 |
| T051 | The text items in the menu of a table cell, and the same two functions (ME/table-editor/context-menu.ts:11, :14) | T050, T053 |
| T054 | No renderer left in ME | The tasks that move one, in its prerequisites |
| T121 | The one editor document for each field that T124 and T140 use | Issue 13 of the card app, recorded at T121 in v1.1 |
| T128, T134, T139, T146, T154, T157 | The host members of one milestone | The Zettlr milestone of the same number, through T126, T131, T136, T142, T150 and T156 |
| T127, T145, T151 | Reference logic, `WikilinkIndex` and the computation of a rename | T004 and T010, through T122 |
| T134 | The SVG of a `.tikz` image | T132, forms of `render-diagram` |
| T137 | A long-lived process of the backend | Present: `backend.py study-host` |
| T141 | One compile of a text with no new file in the store | Same task: action `preview-diagram` over the renderer of T132 |
| T143 | The citation formatter | T032 at the recorded checkout with the v1.4 host |
| T143 | The host members of milestone 1.4, because the installation of the formatter also renews the link to the package | T139 |
| T151 | An undo over several decks | Present: the plan and undo of `MF/src/organize.tsx`, action `organize` |
| T161 | The installation of a release | Present: recipe `install` |

No task needs a later task, and no work outside the two task lists stands before one.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --- | --- | --- |
| A Vue component runs in the React card app (preview pane) | FR-053 asks for the pane of Zettlr, and that pane is a set of Vue components | A React copy is a second implementation of the pane; FR-002 forbids it |
| The two apps use two bindings of Hunspell | Zettlr's binding is a Node module, and the card app has no Node process | One Python process for both would replace a working part of Zettlr with no change that a person sees |
| The process side of the visual editor's edit session exists in Node and in Python | The process belongs to the host, and the hosts have different runtimes | The messages and the browser side are shared (T026). The remaining part starts a process and reads its lines |
| The card app gets two more long-lived processes | An edit session and LanguageTool live longer than one request | One process for each request loses the edit session, and starts LanguageTool again for each check |
