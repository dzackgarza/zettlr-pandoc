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

1. This repository and the card app each have their own task list, and a task is one commit in one repository. The tasks of the card app are T121 to T162 of its [task list](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md), with milestones 1.0 to 1.7. Card milestone 1.0 is the work of its issue 13 and uses the package as it is now. From 1.1 on, card milestone 1.n uses the package as Zettlr milestone 1.n leaves it. The card app links the package from this checkout, `just install` updates that link (`bun update`, justfile of the card app :77), and the host has no optional member. A new member here thus stops the type check of an undelivered card milestone. For this reason each task that adds the first members of a milestone needs the task that takes the result of the card milestone before it. A card task that installs a package renews the link too, so it comes after the task that updates the dependency on the package in the same milestone. The card app installs the package as a copy (`--backend=copyfile`), so an edit in this checkout does not reach it before that.
2. In each milestone the card app updates its dependency on the package in one task, and that task gives every host member that the milestone added. Logic that a card task needs before that task moves into a package in an earlier Zettlr milestone.
3. A renderer that moves is composed in `markdownEditor()` and leaves the list of ME in the same commit. There is one implementation at each point. The option `renderers` goes in T054, when its list is empty.
4. Until T140 the card app shows its `tikzcd` figures with the widget of its issue 13, and `previewSuppression` keeps the renderers of the package out of those ranges. So no diagram shows twice.
5. The expected results of the comparison set come from Zettlr at `4080d325fa4e130389bb30911b8ce03689a26052`. A task does not change them. Where the assembled app at that revision shows something that a contract does not say, T001, T002 or T055 completes the contract.
6. The tests in the column "Acceptance" are fixed before the work on the task. A name with "(new)" does not exist now. All others exist.
7. The acceptance of a task here runs by `just test-file` and `just test-e2e-file`. The acceptance of a milestone is `just test-e2e`, which the workflow `check.yml` runs in four parts at the push of the milestone; its result is the record of the milestone. Each milestone of the card app has a delivery run of its own. That run ends with `just install`, and its result is the record of that milestone.
8. A task that does not land in its hours returns to planning. The hours of T001, T002 and T121 have no measured basis: the number of cases is not known before the work, and the browser scenarios of T121 have not run.
9. A construct comes to the cards in one milestone, and some of its gestures come later: the Mod-click with T037, the text menu and the command keys with T050. The [specification of the card app](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/spec.md), "Cases of the comparison set", says for each contract section and each gesture which card task runs its cases.

## Order of work

### Milestone 1.1. One host and one configuration in the package

**Deliverable**: `markdownEditor` of the package takes a host and the settings of Zettlr as required arguments, and Zettlr runs on it with no visible change.

**Inspect**: Run `just test-e2e-file` on `e2e/comparison-text-and-tables.spec.ts`, `e2e/comparison-tables.spec.ts`, `e2e/comparison-menu.spec.ts` and `e2e/editor-theme-mode.spec.ts`. Then change one rendering preference in Zettlr and see the construct change.

**Acceptance**: `just test-e2e`. **Budget**: 29 hours.

| Task | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- |
| T001 | 4 | Comparison set: form, check, interpreter `e2e/support/comparison.ts`, texts and cases of contracts/text-and-tables.md. Expected results come from the application at the reference revision. | - | comparison-set.spec.ts (new), the schema check of the set; e2e comparison-text-and-tables (new), comparison-tables (new), comparison-menu (new) |
| T002 | 4 | Texts and cases of contracts/blocks.md and contracts/links.md, with the open points of the three contracts. | T001 | e2e comparison-blocks (new), comparison-links (new), comparison-diagrams (new) |
| T003 | 3 | `markdown-utils` (without `plain-link-highlighter`), `parse-pandoc-attributes`, `raw-latex-block`, `sanitize-html`, `css-safe-string`, `shorten-url-visually` and `sha256` move into PE. `md2html` gets its mathematics as an argument. | - | editor-math-environments, nested-inlines, editor-latex-delimiters, mathtex-to-html |
| T004 | 4 | Reference types and logic, `pandoc-div-model`, `resolve-references`, `wikilink-target`, `unrendered-preview`, citation, review and annotation types, TikZ source blocks and types move into PE. The whole of `wikilink-resolution` moves too (`WikilinkIndex`, `fragmentHeadingIndex`), with `hasMarkdownExt`; its path functions come from `path-browserify`, so it runs in a web view. The packing script of tikz-render packs what the archive needs. | T003 | extract-references, resolve-references, wikilink-resolution, wikilink-export, pandoc-quick-reference-lst, tikz-live-preview |
| T065 | 1 | Card milestone 1.0 is delivered: [milestone 1.0](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app, which delivers its [issue 13](https://github.com/dzackgarza/math-flashcards/issues/13). | - | The commit of card milestone 1.0 is on `main` of the card app, and the record of its `just install` shows that it passed. |
| T005 | 3 | `PE/host.ts` with `ui`, `math` and `menus.show`, as a required argument. Host file in ME. | T003, T065 | editor-math-widget; e2e math-click-to-edit; host-services.spec.ts (new) |
| T007 | 3 | `PE/settings.ts`: schema, defaults, checks. The configuration of Zettlr takes these defaults and checks from it. | T003 | config-validation, safe-assign, editor-configuration-ownership; e2e preferences-refused-value; settings.spec.ts (new) |
| T009 | 3 | Rendering configuration, themes, preview and raw switch and heading gutter in PE. `previewConfig` goes. | T005, T007 | editor-configuration-ownership; e2e markdown-rendering, editor-theme-mode |
| T010 | 4 | Index of references, rename, preview of a rename and `snapshotOfPart` move into PE/references. The rename offer stays in ME until T040. | T004 | compute-reference-edits, extract-references, resolve-references, reference-create-label, workspace-edit-proposal; e2e reference-rename-preview |

### Milestone 1.2. Document structure, labels and view modes in the package

**Deliverable**: Divs, spans, front matter, folds, labels, Mermaid and the view modes come from the package.

**Inspect**: Run `just test-e2e-file e2e/titled-fenced-divs.spec.ts`, then `e2e/yaml-frontmatter-card.spec.ts` and `e2e/window-statusbar.spec.ts`. Then open a document with a labelled theorem and fold a heading.

**Acceptance**: `just test-e2e`. **Budget**: 20 hours.

| Task | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- |
| T058 | 1 | Card milestone 1.1 is delivered: [milestone 1.1](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. | - | The commits of card milestone 1.1 are on `main` of the card app, and the record of its `just install` shows that it passed. |
| T012 | 3 | Reference data field and definition badges; `documents.references`, `references.showUses`. | T009, T010, T058 | editor-reference-badges, editor-incremental-rendering |
| T013 | 3 | Label creation, label item, equation menu; `references.createLabel`. The collision check uses the index. | T005, T012 | reference-create-label-confirm, reference-create-label-equation; e2e editor-context-menu |
| T014 | 4 | Attributes, divs, spans and the front-matter card. | T004, T009, T013 | editor-pandoc-div-widget, editor-pandoc-div-multiline-citation, editor-pandoc-span-attributes, editor-pandoc-attributes, editor-yaml-frontmatter-widget; e2e titled-fenced-divs, yaml-frontmatter-card |
| T015 | 4 | Folding, contents field, footnote gutter and background, line numbers, whitespace, typewriter, muted lines, readability, tag classes, highlighted ranges. | T009, T058 | editor-heading-folding, editor-footnote-background, editor-line-number-gutter, move-section; e2e distraction-free-restart; editor-view-modes.spec.ts (new), editor-tag-classes.spec.ts (new) |
| T016 | 3 | `PE/view-mode.ts`: mode functions, their keys, texts of the two controls. A toggle of readability redraws the marks. | T015, T058 | editor-view-modes; e2e window-statusbar |
| T018 | 2 | Mermaid with the dark value of the view. | T009 | editor-mermaid-widget.spec.ts (new) |

### Milestone 1.3. Links, images and read-only fields in the package

**Deliverable**: Links and images come from the package, and a read-only field changes no text.

**Inspect**: Run `just test-e2e-file e2e/image-context-menu.spec.ts` and `just test-e2e-file e2e/comparison-links.spec.ts`. Then open the menu of a link and of an image.

**Acceptance**: `just test-e2e`. **Budget**: 14 hours.

| Task | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- |
| T059 | 1 | Card milestone 1.2 is delivered: [milestone 1.2](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. | - | The commits of card milestone 1.2 are on `main` of the card app, and the record of its `just install` shows that it passed. |
| T019 | 3 | `access`: read-only field, filter of the menus, first the task box and the widgets of milestone 1.2. Each later task adds its construct to the read-only test. | T012, T013, T014, T015, T018, T059 | editor-read-only-widgets.spec.ts (new) |
| T020 | 3 | Links: open, removal, tooltip, menu of links and images. `links.describe`, `links.open`; `images.open`, `copy`, `reveal`. The handlers of the application call them until the click listener moves (T037) and the handler of the content menus moves (T050). | T005, T019 | editor-hyperlink-tooltip.spec.ts (new); e2e image-context-menu |
| T021 | 3 | `fetchLinkPreview` in PE with the page fetch of the host; `links.preview`. | T020 | fetch-link-preview |
| T023 | 4 | The TikZ render client moves into PE as `tikz.render`. Image widget with `images.source`, `htmlSource`; caption and size edits; `.tikz` images with `tikz.render`. | T004, T019, T020 | editor-image-widget.spec.ts (new), editor-tikz-widget; e2e preview-image-paths |

### Milestone 1.4. Figures, preview pane and citation formatter as packages

**Deliverable**: TikZ figures, the preview pane and the citation formatter come from packages.

**Inspect**: Run `just test-e2e-file e2e/tikz-live-preview.spec.ts` and `just test-e2e-file e2e/document-bibliography.spec.ts`. Then edit a TikZ block with the pane open.

**Acceptance**: `just test-e2e`. **Budget**: 22 hours.

| Task | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- |
| T060 | 1 | Card milestone 1.3 is delivered: [milestone 1.3](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. | - | The commits of card milestone 1.3 are on `main` of the card app, and the record of its `just install` shows that it passed. |
| T026 | 4 | TikZ recognition, edit client and sessions in PE; `tikz.openEditor`, `closeEditor`, `onEditEvent`, `editorName`. | T004, T023, T060 | tikz-edit-sessions, editor-tikz-widget |
| T027 | 3 | TikZ figure with size, errors, actions and extraction; `tikz.extract`, `onRendersChanged`; result form `not-compiled`. | T026 | editor-tikz-widget, tikz-display-size |
| T029 | 3 | Package `tikz-preview`: controller, Vue components, mount function; target at the cursor in PE. The packing script packs it for the archive. | T004, T026 | tikz-live-preview, tikz-compiler-log; mount.spec.ts (new); e2e tikz-live-preview |
| T031 | 4 | Package `@dzack/citeproc`: parse of library files, attachments, style category, locale and style data. Provider and thread import it. | T004 | citeproc-library-parse-thread, database-loader, extract-bibtex-attachments, csl-style-metadata, citeproc-locale-resource |
| T032 | 4 | `CitationFormatter`; the provider becomes its host. | T031 | citeproc-render-invariants, citeproc-main-db-sentinel, citeproc-unreadable-style, citeproc-database-cache, citeproc-concurrent-load, citeproc-main-library-reload, export-bibliography |
| T034 | 3 | Bibliographies of the front matter, one notice for each file with a problem, and the attachment of a citation, in `@dzack/citeproc`. | T014, T032 | citeproc-attachments-on-disk, open-attachment, quarto-editor-citation-resolution; e2e document-bibliography |

### Milestone 1.5. Citations, references, wikilinks, frames and marks of checks in the package

**Deliverable**: Citations, references, footnotes, wikilinks, tags, frames and the marks of the checks come from the package.

**Inspect**: Run `just test-e2e-file e2e/cross-reference-hover.spec.ts`, then `e2e/wikilinks.spec.ts` and `e2e/lint-failure.spec.ts`. Then point at a citation and follow a wikilink.

**Acceptance**: `just test-e2e`. **Budget**: 21 hours.

| Task | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- |
| T061 | 1 | Card milestone 1.4 is delivered: [milestone 1.4](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. | - | The commits of card milestone 1.4 are on `main` of the card app, and the record of its `just install` shows that it passed. |
| T035 | 3 | Citation widget, tooltip and menu; group `citations`. `md2html` waits for its citations. | T013, T019, T032, T034, T061 | editor-citation-async, editor-citation-locator-prefix; e2e citation-tooltip-unknown-key, preview-citation-failure |
| T036 | 4 | Link affordance, reference chips, tooltips of references and footnotes, hover closing, navigation; `references.open`. | T012, T019, T023, T035 | editor-reference-chips, reference-hover, reference-hover-project-status, editor-hover-outside; e2e cross-reference-hover |
| T066 | 3 | Completion of the labels: the source for `@`, its panel with the rendered definition, the presentation of the options and the keys of the list; `documents.labels` and group `completion`. The lookup of a shortcut in the settings, with the names and the default keys of the commands `autocomplete-invoke` and `autocomplete-accept`. Zettlr gives its citations and its other sources. | T004, T007, T036, T061 | editor-reference-completion, editor-reference-completion-help, editor-reference-completion-project-status, completion-presentation; e2e reference-completion, autocomplete-language-sources |
| T037 | 4 | Wikilinks, tags, file preview, click listeners; `documents.wikilinks`, `wikilinks`, `tags`. | T004, T020, T035, T036 | wikilink-reading; e2e wikilinks, chip-link-affordance, follow-link-key, shift-click-widgets |
| T038 | 2 | Frames; group `frames` with the hosts of the settings. | T019, T061 | editor-iframe-widget.spec.ts (new) |
| T044 | 4 | Presentation of the checks in PE: marks, gutter, tooltip, panel, counts, state of LanguageTool. Zettlr composes it with its checks. | T007, T019 | external-linter-adapter, external-linter-registry, markdown-diagnostic-plugin-registry, document-lint; e2e lint-failure, reference-diagnostics |

### Milestone 1.6. Rename, review marks and checks in the package

**Deliverable**: The rename offer, the review marks and the context of the checks come from the package.

**Inspect**: Run `just test-e2e-file e2e/reference-rename-preview.spec.ts` and `just test-e2e-file e2e/review-diff-composite.spec.ts`. Then rename a label and read the preview.

**Acceptance**: `just test-e2e`. **Budget**: 16 hours.

| Task | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- |
| T062 | 1 | Card milestone 1.5 is delivered: [milestone 1.5](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. | - | The commits of card milestone 1.5 are on `main` of the card app, and the record of its `just install` shows that it passed. |
| T040 | 3 | The rename offer moves into PE; `references.renameKey`. The dialog stays in the host. | T010, T012, T062 | reference-rename-atomicity, reference-rename-authority, reference-create-label; e2e reference-rename-preview |
| T042 | 4 | Review chunks, annotations and collaboration controls with their feed functions. | T004, T009 | editor-review-diff, editor-review-ready, editor-review-chunk-cost, editor-annotations, editor-collaboration-controls; e2e review-diff-composite, annotation-panel |
| T043 | 2 | Table commands, offsets, widget DOM, transaction exchange, document text; SVG icons as strings. | T004 | editor-table-widget, editor-word-count |
| T045 | 3 | Flowmark context, check of its output, positions and TikZ findings with a lookup in PE/checks/flowmark. | T004, T010, T034, T044 | flowmark-lint-service, document-lint, tikz-compile-lint-raw-block |
| T048 | 3 | Group `checks` in the host interface; `markdownEditor` composes the checks. | T044, T045, T062 | external-linter-adapter, editor-incremental-rendering |

### Milestone 1.7. Tables and menus in the package, with one route

**Deliverable**: Tables and the text menu come from the package, and `markdownEditor` has no option for a renderer.

**Inspect**: Run each journey `e2e/comparison-*.spec.ts` with `just test-e2e-file`. Then see that the directory ME/renderers does not exist.

**Acceptance**: `just test-e2e`. **Budget**: 18 hours.

| Task | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- |
| T063 | 1 | Card milestone 1.6 is delivered: [milestone 1.6](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. | - | The commits of card milestone 1.6 are on `main` of the card app, and the record of its `just install` shows that it passed. |
| T053 | 4 | The transform commands, the items of **Transform**, and copy as HTML move into PE, with the names, default keys and accelerators of the commands that these items show. They use the lookup of T066. | T004, T007, T035, T066 | each file of the directory test/transform-selected-text, navigation-shortcut-config; e2e preview-citation-failure |
| T050 | 4 | Handler of the content menus, text menu with the formats, insertions, clipboard items and suggestions, text commands, key bindings with the shortcuts of the settings; `menus.textItems`, `checks.suggest`. | T013, T016, T020, T035, T037, T043, T048, T053, T063 | prose-completion-context-menu, annotation-context-menu; e2e editor-context-menu (with the entries of **Transform** and copy as HTML), user-dictionary-write-refused |
| T051 | 4 | Table widget, cell editor, keys and menu; `tables.cellBindings`. The table in a read-only field. | T019, T035, T036, T037, T042, T043, T050, T053 | editor-table-widget, editor-table-cell-render, editor-widget-dom-reuse, editor-read-only-widgets |
| T054 | 2 | The option `renderers` and ME/renderers/index.ts go. | T014, T015, T018, T023, T027, T035, T036, T037, T038, T042, T051 | editor-incremental-rendering, editor-widget-indent |
| T055 | 3 | Cases of contracts/checks.md in the comparison set, with its open points and the words for the two Hunspell versions. | T002 | e2e comparison-checks (new) |

### Milestone 1.8. Both apps on one rendering

**Deliverable**: The two installed apps show the same constructs, and the documents state it.

**Inspect**: Follow [quickstart.md](quickstart.md) in both installed apps.

**Acceptance**: `just test-e2e`. **Budget**: 4 hours.

| Task | Hours | Work | Needs | Acceptance |
| --- | --- | --- | --- | --- |
| T064 | 1 | Card milestone 1.7 is delivered: [milestone 1.7](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. | - | The commits of card milestone 1.7 are on `main` of the card app, and the record of its `just install` shows that it passed. |
| T056 | 3 | Final state of the documents of this repository that FR-100 names. | T054, T055, T064 | reading of the diff; inspection of each entry of inventory.md, sections 1.1 to 1.3 (SC-005) |

### Milestones of the card app

The [specification](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/spec.md) and the [task list](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app give each task in full.

| Card milestone | Result | Hours | Taken by |
| --- | --- | --- | --- |
| 1.0 | One editor for each field | 4 | T065 |
| 1.1 | Cards use the host and the settings of Zettlr | 11 | T058 |
| 1.2 | Document structure, labels and view modes on cards | 15 | T059 |
| 1.3 | Links, images and Study | 14 | T060 |
| 1.4 | Figures inside the field, and the preview pane | 24 | T061 |
| 1.5 | Citations, references, wikilinks and frames on cards | 23 | T062 |
| 1.6 | Rename and checks on cards | 19 | T063 |
| 1.7 | Tables and menus on cards, installed | 17 | T064 |

## Evidence for the order

Each entry gives a capability that a task uses, and what provides it. The column "Needs" of the tables gives all of them.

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
| T054 | No renderer left in ME | The tasks that move one, in its column "Needs" |
| T121 | The one editor document for each field that T124 and T140 use | Issue 13 of the card app, delivered as card milestone 1.0 |
| T128, T134, T139, T146, T154, T157 | The host members of one milestone | The Zettlr milestone of the same number, through T126, T131, T136, T142, T150 and T156 |
| T127, T145, T151 | Reference logic, `WikilinkIndex` and the computation of a rename | T004 and T010, through T122 |
| T134 | The SVG of a `.tikz` image | T132, forms of `render-diagram` |
| T137 | A long-lived process of the backend | Present: `backend.py study-host` |
| T141 | One compile of a text with no new file in the store | Same task: action `preview-diagram` over the renderer of T132 |
| T143 | The citation formatter | T032, through T136 |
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
