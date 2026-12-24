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

### Card app (constitution 3.3.1)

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

FR-101 requires both amendments. They are part of this planning work and are in the constitution of the card app before a task starts.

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

1. A task that lands in "Both" makes the commit in Zettlr first. The commit in the card app follows with its dependencies updated. No other task starts between them.
2. A renderer that moves is composed in `markdownEditor()` and leaves the list of ME in the same commit. There is one implementation at each point. The option `renderers` goes in T054, when its list is empty.
3. Until T028 the card app cuts its diagrams out of the text before the editor gets it. So no diagram shows twice.
4. The expected results of the comparison set come from Zettlr at `4080d325fa4e130389bb30911b8ce03689a26052`. A task does not change them. Where the assembled app at that revision shows something that a contract does not say, T001, T002 or T055 completes the contract.
5. The tests in the column "Acceptance" are fixed before the work on the task. A name with "new" does not exist now. All others exist.
6. In Zettlr the acceptance runs by `just test-file` and `just test-e2e-file`. In the card app it runs by `just test-file` and `just test-host`, and at the boundary of the task by the recipe of the named scenario. "C:" marks the tests of the card app.
7. A task that does not land in its hours returns to planning.

## Order of work

### M1. One host and one configuration

**Inspect**: Both apps call `markdownEditor` with the same required arguments. A card uses the owner's settings of Zettlr. Equations, headings, emphasis, code, quotes, lists, task boxes and rules pass the same comparison cases in both apps. Budget: 31 hours.

| Task | Lands | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- | --- |
| T001 | Zettlr | 4 | Comparison set: form, check, interpreter `e2e/support/comparison.ts`, texts and cases of contracts/text-and-tables.md. Expected results come from the application at the reference revision. | present e2e support | schema check of the set; e2e comparison-text-and-tables |
| T002 | Zettlr | 4 | Texts and cases of contracts/blocks.md and contracts/links.md, with the open points of the three contracts. | T001 | e2e comparison-blocks, comparison-links |
| T003 | Zettlr | 3 | `markdown-utils` (without `plain-link-highlighter`), `parse-pandoc-attributes`, `raw-latex-block`, `sanitize-html`, `css-safe-string`, `shorten-url-visually` and `sha256` move into PE. `md2html` gets its mathematics as an argument. | present package | editor-math-environments, nested-inlines, editor-latex-delimiters, mathtex-to-html |
| T004 | Zettlr | 3 | Reference types and logic, `pandoc-div-model`, `resolve-references`, `wikilink-target`, `unrendered-preview`, citation, review and annotation types, TikZ source blocks and types move into PE. The packing script of tikz-render packs what the archive needs. | T003 | extract-references, resolve-references, wikilink-resolution, pandoc-quick-reference-lst, tikz-live-preview |
| T005 | Both | 4 | `PE/host.ts` with `ui`, `math` and `menus.show`, as a required argument. Host files in ME and MF. | T003 | editor-math-widget; e2e math-click-to-edit; new host-services.spec.ts. C: `editor` |
| T006 | Cards | 4 | Interpreter MF/tests/comparison.py, parameters of the test page, scenario `comparison` with a selector for sections. It runs the sections whose renderers are in the package. | T001, T002, T005 | C: `comparison` with the sections on equations, headings, emphasis, code, quotes, lists, task boxes and rules |
| T007 | Zettlr | 3 | `PE/settings.ts`: schema, defaults, checks. The configuration of Zettlr takes these defaults and checks from it. | T003 | config-validation, safe-assign, editor-configuration-ownership; e2e preferences-refused-value; new settings.spec.ts |
| T008 | Cards | 3 | Action `settings`; the app reads it at the start and shows a refusal in place of the fields. | T007 | C: new scenario `settings` |
| T009 | Both | 3 | Rendering configuration, themes, preview and raw switch and heading gutter in PE. `previewConfig` goes. | T005, T007, T008 | editor-configuration-ownership; e2e markdown-rendering, editor-theme-mode. C: `comparison` (when the source shows), `editor` |

### M2. Document structure, labels and view modes

**Inspect**: A card with a labelled theorem, a fold, a footnote and a Mermaid figure looks and edits as the same text in Zettlr. Preview, Raw and readability are controls above the fields. Budget: 31 hours.

| Task | Lands | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- | --- |
| T010 | Zettlr | 4 | Index of references, rename, preview of a rename, rename offer and `snapshotOfPart` move into PE/references. | T004 | compute-reference-edits, extract-references, resolve-references, reference-create-label, workspace-edit-proposal; e2e reference-rename-preview |
| T011 | Cards | 4 | Index over all decks with the live text of the open deck. A target opens its card, side and position. List of the uses of a key. | T010 | C: new references.test.ts, scenario `references` (target in another deck, invalid open deck) |
| T012 | Both | 3 | Reference data field and definition badges; `documents.references`, `references.showUses`. | T009, T011 | editor-reference-badges, editor-incremental-rendering. C: `comparison` links 9, `references` (count and list) |
| T013 | Both | 3 | Label creation, label item, equation menu; `references.createLabel` with a dialog in the cards. The collision check uses the index. | T005, T012 | reference-create-label-confirm, reference-create-label-equation; e2e editor-context-menu. C: `comparison` links 9.6 |
| T014 | Both | 4 | Attributes, divs, spans and the front-matter card. | T004, T009, T013 | editor-pandoc-div-widget, editor-pandoc-div-multiline-citation, editor-pandoc-span-attributes, editor-pandoc-attributes, editor-yaml-frontmatter-widget; e2e titled-fenced-divs, yaml-frontmatter-card. C: `comparison` blocks 5 to 8 |
| T015 | Both | 4 | Folding, contents field, footnote gutter and background, line numbers, whitespace, typewriter, muted lines, readability, tag classes, highlighted ranges. | T009 | editor-heading-folding, editor-footnote-background, editor-line-number-gutter, move-section; e2e distraction-free-restart; new editor-view-modes.spec.ts, editor-tag-classes.spec.ts. C: `comparison` text-and-tables 15, 19 to 23 |
| T016 | Both | 3 | `PE/view-mode.ts`: mode functions, their keys, texts of the two controls. A toggle of readability redraws the marks. | T015 | editor-view-modes; e2e window-statusbar. C: `editor` |
| T017 | Cards | 3 | Controls in the line above the fields, `view.json`, values for Study. | T008, T016 | C: new scenario `view-modes` (both fields, restart, keys of one field), `study` |
| T018 | Both | 3 | Mermaid with the dark value of the view. | T009 | new editor-mermaid-widget.spec.ts. C: `comparison` blocks 3 |

### M3. Study, links and images

**Inspect**: Study shows the same rendering, and no control changes the deck. Links and images of a card open, preview and edit as in Zettlr. Budget: 20 hours.

| Task | Lands | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- | --- |
| T019 | Both | 4 | `access`: read-only field, filter of the menus, first the task box and the widgets of M2. Study passes `read`. Each later task adds its construct to the read-only test and to the Study cases. | T012 to T015 | new editor-read-only-widgets.spec.ts. C: `comparison` with access `read`, `study`, `study-preservation` |
| T020 | Both | 4 | Links: open, removal, tooltip, menu of links and images. `links.describe`, `links.open`; `images.open`, `copy`, `reveal`. | T005, T019 | new editor-hyperlink-tooltip.spec.ts; e2e image-context-menu. C: `comparison` links 2 to 4, `offline` |
| T021 | Both | 4 | `fetchLinkPreview` in PE with the page fetch of the host; `links.preview`; action `fetch-page`. | T020 | fetch-link-preview. C: `editor` against a local page server |
| T022 | Cards | 4 | The diagram job compiles every TikZ form; `render-diagram` gives the forms of FR-050 and the compiler log; rebuild of one figure. | present diagram job | C: diagram-runtime.py with cases for `tikzpicture`, fenced TikZ, `.tikz` files, `\input`, a failed figure |
| T023 | Both | 4 | Image widget with `images.source`, `htmlSource`; caption and size edits; `.tikz` images with `tikz.render`. MF/src/card-images.ts goes. | T019, T020, T022 | new editor-image-widget.spec.ts; e2e preview-image-paths. C: `comparison` blocks 1, `study-interface` |

### M4. Figures, one editor for one field, preview pane

**Inspect**: A field is one editor with its figures inside. Quiver and the visual editor change a figure. The preview pane shows the figure at the cursor. Budget: 26 hours.

| Task | Lands | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- | --- |
| T024 | Cards | 4 | Process `tikz-edit-host`. | present `study-host` as the form | C: new tikz-edit-host.py (open, save, two saves, absent command, close, end of input) |
| T025 | Cards | 3 | Event path in Rust and in the browser build, and MF/src/tikz-editor.ts. | T004, T008, T024 | C: new tikz-editor.test.ts: the browser build's server with a small program as the editor (open, save, close, end of the server) |
| T026 | Both | 4 | TikZ recognition, render client, edit client and sessions in PE; `tikz.openEditor`, `closeEditor`, `onEditEvent`, `editorName`. In the cards `openEditor` opens Quiver for `tikzcd` and the visual editor for `tikz`. | T004, T022, T023, T025 | tikz-edit-sessions, editor-tikz-widget. C: `quiver` |
| T027 | Both | 4 | TikZ figure with size, errors, actions and extraction; `tikz.extract`, `onRendersChanged`; result form `not-compiled`. | T022, T026 | editor-tikz-widget, tikz-display-size. C: `comparison` blocks 2, `quiver` |
| T028 | Cards | 4 | One editor for one field. `QuiverPreview`, `ReadOnlyDiagram`, `diagramTargets`, **View larger** and the display of a `q.uiver.app` address go. **New diagram** stays. | T023, T027 | C: `quiver` with a small program as the visual editor, `study`, `study-draft`, `source-roundtrip`, `paired-cards`; native case: no editor process stays after exit |
| T029 | Zettlr | 3 | Package `tikz-preview`: controller, Vue components, mount function; target at the cursor in PE. The packing script packs it for the archive. | T004, T026 | tikz-live-preview, tikz-compiler-log; new mount.spec.ts; e2e tikz-live-preview |
| T030 | Cards | 4 | Preview pane at the right of the fields; action `preview-diagram`. | T022, T026, T028, T029 | C: new scenario `tikz-pane`, diagram-runtime.py (no new file in the store) |

### M5. Citations, references, wikilinks and frames

**Inspect**: A citation, a cross reference, a footnote, a wikilink, a tag and a frame on a card show, open a tooltip and follow as in Zettlr. Budget: 31 hours.

| Task | Lands | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- | --- |
| T031 | Zettlr | 4 | Package `@dzack/citeproc`: parse of library files, attachments, style category, locale and style data. Provider and thread import it. | T004 | citeproc-library-parse-thread, database-loader, extract-bibtex-attachments, csl-style-metadata, citeproc-locale-resource |
| T032 | Zettlr | 4 | `CitationFormatter`; the provider becomes its host. | T031 | citeproc-render-invariants, citeproc-main-db-sentinel, citeproc-unreadable-style, citeproc-database-cache, citeproc-concurrent-load, citeproc-main-library-reload, export-bibliography |
| T033 | Cards | 4 | Formatter in a web worker, actions `citation-source` and `store-citation-parse`, watch of the library files. | T008, T032 | C: new citations.py (`just test-host`), citations.test.ts |
| T034 | Both | 4 | Bibliographies of the front matter, one notice for each file with a problem, attachment of a citation, action `attachment-access`. | T014, T033 | citeproc-attachments-on-disk, open-attachment, quarto-editor-citation-resolution; e2e document-bibliography. C: citations.py |
| T035 | Both | 4 | Citation widget, tooltip and menu; group `citations`. `md2html` waits for its citations. | T013, T019, T033, T034 | editor-citation-async, editor-citation-locator-prefix; e2e citation-tooltip-unknown-key, preview-citation-failure. C: `comparison` links 7 |
| T036 | Both | 4 | Link affordance, reference chips, tooltips of references and footnotes, hover closing, navigation; `references.open`. | T011, T012, T019, T035 | editor-reference-chips, reference-hover, reference-hover-project-status, editor-hover-outside; e2e cross-reference-hover. C: `comparison` links 8 and 10, `references` |
| T037 | Both | 4 | Wikilinks, tags, file preview, click listeners; `documents.wikilinks`, `wikilinks`, `tags`. | T011, T020, T035, T036 | wikilink-reading; e2e wikilinks, chip-link-affordance, follow-link-key, shift-click-widgets. C: `comparison` links 5, 6 and 11 |
| T038 | Both | 3 | Frames; group `frames` with the hosts of the settings and of `view.json`; `frame-src`. | T017, T019 | new editor-iframe-widget.spec.ts. C: `comparison` blocks 4, `offline` |

### M6. Rename, review marks and checks on cards

**Inspect**: A label rename changes all decks after a preview. A field shows the findings of Flowmark, of the TikZ compiler, of the spelling check and of LanguageTool on its own text. Budget: 38 hours.

| Task | Lands | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- | --- |
| T039 | Cards | 3 | Study: keys, focus and what a link, a reference, a wikilink and a tag do there (FR-062, FR-063). | T019, T036, T037 | C: `study-keys`, `study-interface` |
| T040 | Both | 4 | Rename of a key over all decks with preview and undo; `references.renameKey`. | T010, T011 | reference-rename-atomicity, reference-rename-authority. C: `references` (rename, Cancel, Apply, undo), organization.py |
| T041 | Cards | 4 | HTML conversion of the package for card text outside an editor. `previewHtml` and the delimiter table go. | T003, T023, T035 | C: `workspace`, `paired-cards`, `full`, organization.py |
| T042 | Both | 4 | Review chunks, annotations and collaboration controls with their feed functions. | T004, T009 | editor-review-diff, editor-review-ready, editor-review-chunk-cost, editor-annotations, editor-collaboration-controls; e2e review-diff-composite, annotation-panel. C: the type check of the commit |
| T043 | Zettlr | 2 | Table commands, offsets, widget DOM, transaction exchange, document text; SVG icons as strings. | T004 | editor-table-widget, editor-word-count |
| T044 | Zettlr | 4 | Presentation of the checks in PE: marks, gutter, tooltip, panel, counts, state of LanguageTool. Zettlr composes it with its checks. | T007, T019 | external-linter-adapter, external-linter-registry, markdown-diagnostic-plugin-registry, document-lint; e2e lint-failure, reference-diagnostics |
| T045 | Zettlr | 3 | Flowmark context, check of its output, positions and TikZ findings with a lookup in PE/checks/flowmark. | T010, T026, T037, T044 | flowmark-lint-service, document-lint, tikz-compile-lint-raw-block |
| T046 | Cards | 3 | Process `check-host` with its host test; dictionaries and `language_tool.py` as resources. | T024 as the form | C: new checks-host.py |
| T047 | Cards | 3 | Event path, end at exit, installer. | T025, T046 | C: installation.py, boundaries.py |
| T048 | Both | 4 | Group `checks` in the host interface; `markdownEditor` composes the checks. Text of the deck with both fields, findings of Flowmark and TikZ in each field, counts in the label line. | T008, T022, T028, T034, T037, T044, T045, T047 | external-linter-adapter, editor-incremental-rendering. C: new checks.test.ts, new scenario `checks` |
| T049 | Cards | 4 | Spelling with the packed dictionaries and `user.dic`; LanguageTool with its failure in the label line. | T048 | C: `checks` with a local LanguageTool server; native case: spelling, no check process after exit |

### M7. Tables, menus and one route

**Inspect**: A table on a card has cell editing, keys and menus. The text menu has the formats, insertions and transforms. `markdownEditor` has no option for a renderer. Budget: 17 hours.

| Task | Lands | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- | --- |
| T050 | Both | 4 | Handler of the content menus, text menu with the formats, insertions, clipboard items and suggestions, text commands, key bindings with the shortcuts of the settings; `menus.textItems`, `checks.suggest`. | T013, T020, T035, T036, T037, T049 | prose-completion-context-menu, annotation-context-menu; e2e editor-context-menu, user-dictionary-write-refused. C: `comparison` text-and-tables 5.4 and 24.1 to 24.3 |
| T051 | Both | 4 | Table widget, cell editor, keys and menu; `tables.cellBindings`. | T035, T036, T037, T042, T043, T050 | editor-table-widget, editor-table-cell-render, editor-widget-dom-reuse. C: `comparison` text-and-tables 2 |
| T052 | Both | 2 | Table in a read-only field. | T019, T051 | editor-read-only-widgets. C: `comparison` text-and-tables 2 with access `read`, `study-preservation` |
| T053 | Both | 4 | **Transform** and copy as HTML. | T035, T050 | transform-selected-text; e2e preview-citation-failure. C: `comparison` text-and-tables 24.3 and 24.4 |
| T054 | Both | 3 | The option `renderers` and ME/renderers/index.ts go. Unused entries of MF/vite.config.ts go. | T036 to T053 | editor-incremental-rendering, editor-widget-indent. C: the whole `comparison` |

### M8. Delivery

**Inspect**: The installed card app, next to Zettlr, shows each construct of the comparison set. Budget: 10 hours.

| Task | Lands | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- | --- |
| T055 | Both | 3 | Cases of contracts/checks.md in the comparison set, with its open points and the words for the two Hunspell versions. | T002, T006, T049 | e2e comparison-checks. C: `comparison` checks |
| T056 | Both | 3 | Final state of the documents that FR-100 and FR-102 name. | T054, T055 | reading of the diff |
| T057 | Cards | 4 | `just install` and User Story 7 in the installed app. | T055, T056 | C: native.py with the comparison text; `just install` |

## Evidence for the order

Each entry gives a capability that a task uses, and what provides it. The column "Needs" of the tables gives all of them.

| Task | Capability | Provided by |
| --- | --- | --- |
| T005 | An editor that both apps compose, with a mathematics widget | Present: `markdownEditor()` in PE, imported by `MF/src/editor.tsx` |
| T006 | A test page with the editor of the card app | Present: `MF/tests/editor.tsx`, `MF/tests/editor.py` |
| T011 | The text of all decks in the web view | Present: action `sources`, `sourceRecords` in `MF/src/App.tsx` |
| T019 | A Study screen that shows a card in a read-only editor | Present: `MF/src/study-screen.tsx` |
| T022 | A job that finds and compiles the diagrams of the decks | Present: action `compile-diagrams` of `MF/backend.py` |
| T023 | The SVG of a `.tikz` image | T022, forms of `render-diagram` |
| T024 | A long-lived process of the backend | Present: `backend.py study-host` |
| T028 | An editor that shows and edits each figure of a field | T023 (images), T026 and T027 (TikZ) |
| T030 | One compile of a text with no new file in the store | Same task: action `preview-diagram` over the renderer of T022 |
| T035 | Formatted citations in the card app | T033 (worker and parse), T034 (libraries of a deck) |
| T039 | Links, references, wikilinks and tags on a card in Study | T020, T036, T037 |
| T040 | An undo over several decks | Present: the plan and undo of `MF/src/organize.tsx`, action `organize` |
| T041 | HTML with formatted citations | T035 |
| T045 | The context of a document: references, bibliographies, TikZ | T010, T034 through T037, T026 |
| T048 | Marks and counts; findings of Flowmark; the process on a card | T044; T045; T046 and T047 |
| T050 | Suggestions for a misspelled word in the text menu | T049 |
| T051 | Text items in the menu of a table cell | T050 |
| T054 | No renderer left in ME | T036 to T053 |
| T057 | The installation of a release | Present: recipe `install` |

No task needs a later task. The open work of the card app on Study and on its editor lands before T005, because it changes the same files (`MF/src/editor.tsx`, `MF/src/study-screen.tsx`, `MF/src/App.tsx`).

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --- | --- | --- |
| A Vue component runs in the React card app (preview pane) | FR-053 asks for the pane of Zettlr, and that pane is a set of Vue components | A React copy is a second implementation of the pane; FR-002 forbids it |
| The two apps use two bindings of Hunspell | Zettlr's binding is a Node module, and the card app has no Node process | One Python process for both would replace a working part of Zettlr with no change that a person sees |
| The process side of the visual editor's edit session exists in Node and in Python | The process belongs to the host, and the hosts have different runtimes | The messages and the browser side are shared (T026). The remaining part starts a process and reads its lines |
| The card app gets two more long-lived processes | An edit session and LanguageTool live longer than one request | One process for each request loses the edit session, and starts LanguageTool again for each check |
