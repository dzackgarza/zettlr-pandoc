# Tasks for shared rendering with the card app [dzackgarza/zettlr-pandoc#254](https://github.com/dzackgarza/zettlr-pandoc/issues/254)
<!-- GENERATED FROM plan.json — DO NOT EDIT -->

- **Feature:** `002-shared-rendering`
- **Workflow:** `owner-sdd`

<!-- itree-task-document:v1:start -->
## Milestone v1.1: Edit a document with the owner’s rendering preferences
Deliverable: The same typed host and settings govern the shared editor and the Zettlr window. The author can edit a formula, change its rendering preference and recover the same document text.
Inspect: Run `just test-e2e-file` on `e2e/comparison-text-and-tables.spec.ts`, `e2e/comparison-tables.spec.ts`, `e2e/comparison-menu.spec.ts` and `e2e/editor-theme-mode.spec.ts`. Then change one rendering preference in Zettlr and see the construct change. Compare selection, source reveal and editing with the fixed comparison set.
Acceptance: just test-e2e

### Unit U01: T001
Paths: packages/pandoc-editor/comparison/**, e2e/comparison-text-and-tables.spec.ts, e2e/comparison-tables.spec.ts, e2e/comparison-menu.spec.ts, e2e/support/comparison.ts, test/**
Budget: 4h
Agent: standard
- [x] T001 id = "T001"
    order = 0
    prerequisites = []
    requirements = ["FR-004", "FR-090", "FR-091"]
    evidence = {"resolved": {"set": "just test-file test/comparison-set.spec.ts: 7 of 7 pass", "app": "just test-file e2e/comparison-text-and-tables.spec.ts on the packaged app: 159 of 159 pass in 53.7 s"}}
    goals = []
    description = "Comparison set: form, check, interpreter `e2e/support/comparison.ts`, texts and cases of contracts/text-and-tables.md. Expected results come from the application at the reference revision."
    acceptance = "test/comparison-set.spec.ts (new), the schema check of the set; e2e comparison-text-and-tables (new), comparison-tables (new), comparison-menu (new)"

### Unit U02: T002
Paths: packages/pandoc-editor/comparison/**, e2e/comparison-blocks.spec.ts, e2e/comparison-links.spec.ts, e2e/comparison-diagrams.spec.ts
Budget: 4h
Agent: standard
- [x] T002 id = "T002"
    order = 1
    prerequisites = ["T001"]
    requirements = ["FR-004", "FR-090", "FR-091"]
    evidence = {"resolved": {"set": "just test-file test/comparison-set.spec.ts: 9 of 9 pass", "app": "just test-file on the packaged app: e2e/comparison-blocks.spec.ts 87 of 87 in 53.6 s, e2e/comparison-links.spec.ts 90 of 90 in 40.4 s, e2e/comparison-text-and-tables.spec.ts 159 of 159 in 55.3 s", "repeat": "the three comparison files on the packaged app at 91ab6be3b, with the code of T003, T004, T007 and T010, three lanes at once: 336 of 336 pass in each of three runs", "forms": "with a text for each syntax form and a case for each table key that the reviews found absent, just test-file on the packaged app, 373 of 373 pass: comparison-text-and-tables 96 in 46 s, comparison-tables 55 in 30 s, comparison-menu 32 in 26 s, comparison-blocks 67 in 44 s, comparison-diagrams 24 in 51 s, comparison-links 99 in 53 s"}}
    goals = []
    description = "Texts and cases of contracts/blocks.md and contracts/links.md, with the open points of the three contracts."
    acceptance = "e2e comparison-blocks (new), comparison-links (new), comparison-diagrams (new)"

### Unit U03: T003
Paths: packages/pandoc-editor/**, source/**, test/**
Budget: 3h
Agent: standard
- [x] T003 id = "T003"
    order = 2
    prerequisites = []
    requirements = ["FR-001", "FR-002", "FR-005"]
    evidence = {"resolved": {"unit": "editor-math-environments, nested-inlines, editor-latex-delimiters and mathtex-to-html pass; the 31 specs that name a moved module: 478 of 478 pass", "types": "vue-tsc --noEmit: exit 0"}}
    goals = []
    description = "`markdown-utils` (without `plain-link-highlighter`), `parse-pandoc-attributes`, `raw-latex-block`, `sanitize-html`, `css-safe-string`, `shorten-url-visually` and `sha256` move into PE. `md2html` gets its mathematics as an argument."
    acceptance = "editor-math-environments, nested-inlines, editor-latex-delimiters, mathtex-to-html"

### Unit U04: T004
Paths: packages/pandoc-editor/**, packages/tikz-render/**, scripts/package-tikz-render.sh, source/**, test/**
Budget: 4h
Agent: standard
- [x] T004 id = "T004"
    order = 3
    prerequisites = ["T003"]
    requirements = ["FR-001", "FR-002", "FR-005"]
    evidence = {"resolved": {"unit": "extract-references, resolve-references, wikilink-resolution, wikilink-export, pandoc-quick-reference-lst and tikz-live-preview pass in the run of the specs that name a moved module", "types": "vue-tsc --noEmit: exit 0", "package": "scripts/package-tikz-render.sh OUTPUT LOCAL packs three archives; a project that installs the archive of tikz-render loads the source block, the live preview and the compiler"}}
    goals = []
    description = "Reference types and logic, `pandoc-div-model`, `resolve-references`, `wikilink-target`, `unrendered-preview`, citation, review and annotation types, TikZ source blocks and types move into PE. The whole of `wikilink-resolution` moves too (`WikilinkIndex`, `fragmentHeadingIndex`), with `hasMarkdownExt`; its path functions come from `path-browserify`, so it runs in a web view. The packing script of tikz-render packs what the archive needs."
    acceptance = "extract-references, resolve-references, wikilink-resolution, wikilink-export, pandoc-quick-reference-lst, tikz-live-preview"

### Unit U05: T065
Paths: specs/002-shared-rendering/plan.md
Budget: 1h
Agent: standard
- [x] T065 id = "T065"
    order = 4
    prerequisites = []
    requirements = ["FR-003"]
    evidence = {"resolved": {"commit": "math-flashcards 15995aa5f, with the corrections up to 91b326197, is on main", "install": "one just install at math-flashcards 02685a1f4 passes: 51 records in its test-history, 20261224T162940.896097Z-boundaries to 20261224T165501.508566Z-installed-study"}}
    goals = []
    description = "Check the single-document card editor delivered by [math-flashcards#13](https://github.com/dzackgarza/math-flashcards/issues/13) at T121 before changing its host interface. Use the [math-flashcards revision on main](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) containing T121."
    acceptance = "Verify the T121 commit on the card app’s main branch and its successful just install at 02685a1f4. Its original delivery record is card milestone 1.0. Record the exact source commit and verify its named tasks against their original checks. Recheck any changed input."

### Unit U06: T005
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**, source/win-main/MainEditor.vue
Budget: 3h
Agent: standard
- [x] T005 id = "T005"
    order = 5
    prerequisites = ["T003", "T065"]
    requirements = ["FR-001", "FR-002", "FR-003"]
    evidence = {"resolved": {"unit": "editor-math-widget and host-services.spec.ts pass; the three capture-scene specs that check.yml run 51617057070 at 1334ca85d failed pass at 3776cb0ea: 25 of 25", "types": "vue-tsc --noEmit: exit 0", "app": "check.yml run 51617057070 at 1334ca85d, complete e2e suite: pass, with math-click-to-edit"}}
    goals = []
    description = "`PE/host.ts` with `ui`, `math` and `menus.show`, as a required argument. Host file in ME."
    acceptance = "editor-math-widget; e2e math-click-to-edit; host-services.spec.ts (new)"

### Unit U07: T007
Paths: packages/pandoc-editor/**, source/app/service-providers/config/**, test/**
Budget: 3h
Agent: standard
- [x] T007 id = "T007"
    order = 6
    prerequisites = ["T003"]
    requirements = ["FR-040", "FR-042", "FR-043"]
    evidence = {"resolved": {"unit": "settings.spec.ts, config-validation, safe-assign and editor-configuration-ownership: 20 of 20 pass", "types": "vue-tsc --noEmit: exit 0", "app": "e2e preferences-refused-value on the packaged app at 91ab6be3b: 1 of 1 passes"}}
    goals = []
    description = "`PE/settings.ts`: schema, defaults, checks. The configuration of Zettlr takes these defaults and checks from it."
    acceptance = "config-validation, safe-assign, editor-configuration-ownership; e2e preferences-refused-value; settings.spec.ts (new)"

### Unit U08: T009
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 3h
Agent: standard
- [x] T009 id = "T009"
    order = 7
    prerequisites = ["T005", "T007"]
    requirements = ["FR-001", "FR-040", "FR-048"]
    evidence = {"resolved": {"unit": "editor-configuration-ownership and the 9 specs of the rendering configuration: 54 of 54 pass", "types": "vue-tsc --noEmit: exit 0", "app": "check.yml run 51617057070 at 1334ca85d, complete e2e suite: pass, with markdown-rendering and editor-theme-mode"}}
    goals = []
    description = "Rendering configuration, themes, preview and raw switch and heading gutter in PE. `previewConfig` goes."
    acceptance = "editor-configuration-ownership; e2e markdown-rendering, editor-theme-mode"

### Unit U09: T010
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, source/app/service-providers/references/**, source/app/service-providers/commands/rename-reference.ts, source/app/util/workspace-edit-proposal.ts, source/win-main/**, test/**
Budget: 4h
Agent: standard
- [x] T010 id = "T010"
    order = 8
    prerequisites = ["T004"]
    requirements = ["FR-026", "FR-027"]
    evidence = {"resolved": {"unit": "compute-reference-edits, extract-references, resolve-references, reference-create-label, workspace-edit-proposal, snapshot-of-part (new) and the specs that name a moved module: 109 of 109 pass", "types": "vue-tsc --noEmit: exit 0", "app": "e2e reference-rename-preview on the packaged app at 91ab6be3b: 3 of 3 pass"}}
    goals = []
    description = "Index of references, rename, preview of a rename and `snapshotOfPart` move into PE/references. The rename offer stays in ME until T040."
    acceptance = "compute-reference-edits, extract-references, resolve-references, reference-create-label, workspace-edit-proposal; e2e reference-rename-preview"

## Milestone v1.2: Navigate a structured document in Preview and Raw
Deliverable: The author can label a theorem, fold a heading and switch views while preserving divs, spans, front matter, references and Mermaid figures.
Inspect: Run `just test-e2e-file e2e/titled-fenced-divs.spec.ts`, then `e2e/yaml-frontmatter-card.spec.ts` and `e2e/window-statusbar.spec.ts`. Then open a document with a labelled theorem and fold a heading. Switch to Raw and back. Verify the same label, selection and source.
Acceptance: just test-e2e

### Unit U10: T058
Paths: specs/002-shared-rendering/plan.md
Budget: 1h
Agent: standard
- [ ] T058 id = "T058"
    order = 9
    prerequisites = []
    requirements = ["FR-003"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Card milestone 1.1 is delivered: [milestone 1.1](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. Use the [math-flashcards revision on main](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) containing T125."
    acceptance = "The commits of card milestone 1.1 are on `main` of the card app, and the record of its `just install` shows that it passed. Record the exact source commit and verify its named tasks against their original checks. Recheck any changed input."

### Unit U11: T012
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 3h
Agent: standard
- [ ] T012 id = "T012"
    order = 10
    prerequisites = ["T009", "T010", "T058"]
    requirements = ["FR-001", "FR-027"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Reference data field and definition badges; `documents.references`, `references.showUses`."
    acceptance = "editor-reference-badges, editor-incremental-rendering"

### Unit U12: T013
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 3h
Agent: standard
- [ ] T013 id = "T013"
    order = 11
    prerequisites = ["T005", "T012"]
    requirements = ["FR-001", "FR-026"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Label creation, label item, equation menu; `references.createLabel`. The collision check uses the index."
    acceptance = "reference-create-label-confirm, reference-create-label-equation; e2e editor-context-menu"

### Unit U13: T014
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 4h
Agent: standard
- [ ] T014 id = "T014"
    order = 12
    prerequisites = ["T004", "T009", "T013"]
    requirements = ["FR-001", "FR-021"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Attributes, divs, spans and the front-matter card."
    acceptance = "editor-pandoc-div-widget, editor-pandoc-div-multiline-citation, editor-pandoc-span-attributes, editor-pandoc-attributes, editor-yaml-frontmatter-widget; e2e titled-fenced-divs, yaml-frontmatter-card"

### Unit U14: T015
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 4h
Agent: standard
- [ ] T015 id = "T015"
    order = 13
    prerequisites = ["T009", "T058"]
    requirements = ["FR-001", "FR-044", "FR-047"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Folding, contents field, footnote gutter and background, line numbers, whitespace, typewriter, muted lines, readability, tag classes, highlighted ranges."
    acceptance = "editor-heading-folding, editor-footnote-background, editor-line-number-gutter, move-section; e2e distraction-free-restart; editor-view-modes.spec.ts (new), editor-tag-classes.spec.ts (new)"

### Unit U15: T016
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**, source/win-main/MainStatusbar.vue, source/win-main/MainEditor.vue
Budget: 3h
Agent: standard
- [ ] T016 id = "T016"
    order = 14
    prerequisites = ["T015", "T058"]
    requirements = ["FR-044", "FR-047"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "`PE/view-mode.ts`: mode functions, their keys, texts of the two controls. A toggle of readability redraws the marks."
    acceptance = "editor-view-modes; e2e window-statusbar"

### Unit U16: T018
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 2h
Agent: standard
- [ ] T018 id = "T018"
    order = 15
    prerequisites = ["T009"]
    requirements = ["FR-001", "FR-048"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Mermaid with the dark value of the view."
    acceptance = "editor-mermaid-widget.spec.ts (new)"

## Milestone v1.3: Inspect links and images without editing a read-only document
Deliverable: Link previews, images and captions use shared gestures. A reader can inspect them safely in a read-only field.
Inspect: Run `just test-e2e-file e2e/image-context-menu.spec.ts` and `just test-e2e-file e2e/comparison-links.spec.ts`. Then open the menu of a link and of an image. Compare the editable and read-only versions. Trying a change in the latter must leave the source intact.
Acceptance: just test-e2e

### Unit U17: T059
Paths: specs/002-shared-rendering/plan.md
Budget: 1h
Agent: standard
- [ ] T059 id = "T059"
    order = 16
    prerequisites = []
    requirements = ["FR-003"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Card milestone 1.2 is delivered: [milestone 1.2](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. Use the [math-flashcards revision on main](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) containing T129, T130."
    acceptance = "The commits of card milestone 1.2 are on `main` of the card app, and the record of its `just install` shows that it passed. Record the exact source commit and verify its named tasks against their original checks. Recheck any changed input."

### Unit U18: T019
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 3h
Agent: standard
- [ ] T019 id = "T019"
    order = 17
    prerequisites = ["T012", "T013", "T014", "T015", "T018", "T059"]
    requirements = ["FR-060", "FR-061", "FR-064"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "`access`: read-only field, filter of the menus, first the task box and the widgets of milestone 1.2. Each later task adds its construct to the read-only test."
    acceptance = "editor-read-only-widgets.spec.ts (new)"

### Unit U19: T020
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 3h
Agent: standard
- [ ] T020 id = "T020"
    order = 18
    prerequisites = ["T005", "T019"]
    requirements = ["FR-001", "FR-056"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Links: open, removal, tooltip, menu of links and images. `links.describe`, `links.open`; `images.open`, `copy`, `reveal`. The handlers of the application call them until the click listener moves (T037) and the handler of the content menus moves (T050)."
    acceptance = "editor-hyperlink-tooltip.spec.ts (new); e2e image-context-menu"

### Unit U20: T021
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**, source/common/util/fetch-link-preview.ts, source/app/service-providers/commands/fetch-link-preview.ts
Budget: 3h
Agent: standard
- [ ] T021 id = "T021"
    order = 19
    prerequisites = ["T020"]
    requirements = ["FR-056"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "`fetchLinkPreview` in PE with the page fetch of the host; `links.preview`."
    acceptance = "fetch-link-preview"

### Unit U21: T023
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 4h
Agent: standard
- [ ] T023 id = "T023"
    order = 20
    prerequisites = ["T004", "T019", "T020"]
    requirements = ["FR-001", "FR-008", "FR-055"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "The TikZ render client moves into PE as `tikz.render`. Image widget with `images.source`, `htmlSource`; caption and size edits; `.tikz` images with `tikz.render`."
    acceptance = "editor-image-widget.spec.ts (new), editor-tikz-widget; e2e preview-image-paths"

## Milestone v1.4: Edit a TikZ figure with a live preview
Deliverable: A writer can move between figures and edit the one at the cursor. The inline figure and preview pane follow the same source and show compilation errors.
Inspect: Run `just test-e2e-file e2e/tikz-live-preview.spec.ts`. Edit a TikZ block with the pane open, then move to a second block and check which drawing updates.
Acceptance: just test-e2e

### Unit U22: T060
Paths: specs/002-shared-rendering/plan.md
Budget: 1h
Agent: standard
- [ ] T060 id = "T060"
    order = 21
    prerequisites = []
    requirements = ["FR-003"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Card milestone 1.3 is delivered: [milestone 1.3](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. Use the [math-flashcards revision on main](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) containing T135."
    acceptance = "The commits of card milestone 1.3 are on `main` of the card app, and the record of its `just install` shows that it passed. Record the exact source commit and verify its named tasks against their original checks. Recheck any changed input."

### Unit U23: T026
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**, source/win-main/MainEditor.vue
Budget: 4h
Agent: standard
- [ ] T026 id = "T026"
    order = 22
    prerequisites = ["T004", "T023", "T060"]
    requirements = ["FR-001", "FR-052"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "TikZ recognition, edit client and sessions in PE; `tikz.openEditor`, `closeEditor`, `onEditEvent`, `editorName`."
    acceptance = "tikz-edit-sessions, editor-tikz-widget"

### Unit U24: T027
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 3h
Agent: standard
- [ ] T027 id = "T027"
    order = 23
    prerequisites = ["T026"]
    requirements = ["FR-001", "FR-050", "FR-051", "FR-054"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "TikZ figure with size, errors, actions and extraction; `tikz.extract`, `onRendersChanged`; result form `not-compiled`."
    acceptance = "editor-tikz-widget, tikz-display-size"

### Unit U25: T029
Paths: packages/tikz-preview/**, packages/tikz-render/package.json, scripts/package-tikz-render.sh, source/win-main/**, packages/pandoc-editor/**, test/**
Budget: 3h
Agent: standard
- [ ] T029 id = "T029"
    order = 24
    prerequisites = ["T004", "T026"]
    requirements = ["FR-053"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Package `tikz-preview`: controller, Vue components, mount function; target at the cursor in PE. The packing script packs it for the archive."
    acceptance = "tikz-live-preview, tikz-compiler-log; mount.spec.ts (new); e2e tikz-live-preview"

## Milestone v1.5: Trace a citation or reference to its source
Deliverable: The author can complete a label, preview a citation or footnote and open its source. Wikilinks, tags, file previews and permitted frames lead to the same material in the shared editor.
Inspect: Run `just test-e2e-file` on `e2e/document-bibliography.spec.ts`, `e2e/cross-reference-hover.spec.ts` and `e2e/wikilinks.spec.ts`. Point at a citation, follow a wikilink and verify the destination against the named document.
Acceptance: just test-e2e

### Unit U29: T061
Paths: specs/002-shared-rendering/plan.md
Budget: 1h
Agent: standard
- [ ] T061 id = "T061"
    order = 25
    prerequisites = []
    requirements = ["FR-003"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Card milestone 1.4 is delivered: [milestone 1.4](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. Use the [math-flashcards revision on main](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) containing T141."
    acceptance = "The commits of card milestone 1.4 are on `main` of the card app, and the record of its `just install` shows that it passed. Record the exact source commit and verify its named tasks against their original checks. Recheck any changed input."

### Unit U26: T031
Paths: packages/citeproc/**, source/app/service-providers/citeproc/**, package.json, bun.lock, test/**
Budget: 4h
Agent: standard
- [ ] T031 id = "T031"
    order = 26
    prerequisites = ["T004"]
    requirements = ["FR-030"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Package `@dzack/citeproc`: parse of library files, attachments, style category, locale and style data. Provider and thread import it."
    acceptance = "citeproc-library-parse-thread, database-loader, extract-bibtex-attachments, csl-style-metadata, citeproc-locale-resource"

### Unit U27: T032
Paths: packages/citeproc/**, source/app/service-providers/citeproc/**, test/**
Budget: 4h
Agent: standard
- [ ] T032 id = "T032"
    order = 27
    prerequisites = ["T031"]
    requirements = ["FR-030"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "`CitationFormatter`; the provider becomes its host."
    acceptance = "citeproc-render-invariants, citeproc-main-db-sentinel, citeproc-unreadable-style, citeproc-database-cache, citeproc-concurrent-load, citeproc-main-library-reload, export-bibliography"

### Unit U28: T034
Paths: packages/pandoc-editor/**, packages/citeproc/**, source/**, test/**
Budget: 3h
Agent: standard
- [ ] T034 id = "T034"
    order = 28
    prerequisites = ["T014", "T032"]
    requirements = ["FR-031", "FR-033", "FR-034"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Bibliographies of the front matter, one notice for each file with a problem, and the attachment of a citation, in `@dzack/citeproc`."
    acceptance = "citeproc-attachments-on-disk, open-attachment, quarto-editor-citation-resolution; e2e document-bibliography"

### Unit U30: T035
Paths: packages/pandoc-editor/**, source/**, test/**, docs/agents/**
Budget: 3h
Agent: standard
- [ ] T035 id = "T035"
    order = 29
    prerequisites = ["T013", "T019", "T032", "T034", "T061"]
    requirements = ["FR-001", "FR-030", "FR-031", "FR-033", "FR-034"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Citation widget, tooltip and menu; group `citations`. `md2html` waits for its citations."
    acceptance = "editor-citation-async, editor-citation-locator-prefix; e2e citation-tooltip-unknown-key, preview-citation-failure"

### Unit U31: T036
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 4h
Agent: standard
- [ ] T036 id = "T036"
    order = 30
    prerequisites = ["T012", "T019", "T023", "T035"]
    requirements = ["FR-001", "FR-021", "FR-023"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Link affordance, reference chips, tooltips of references and footnotes, hover closing, navigation; `references.open`."
    acceptance = "editor-reference-chips, reference-hover, reference-hover-project-status, editor-hover-outside; e2e cross-reference-hover"

### Unit U32: T066
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, source/win-main/MainEditor.vue, source/common/commands/**, source/common/util/shortcuts.ts, test/**, docs/agents/**
Budget: 3h
Agent: standard
- [ ] T066 id = "T066"
    order = 31
    prerequisites = ["T004", "T007", "T036", "T061"]
    requirements = ["FR-001", "FR-022"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Completion of the labels: the source for `@`, its panel with the rendered definition, the presentation of the options and the keys of the list; `documents.labels` and group `completion`. The lookup of a shortcut in the settings, with the names and the default keys of the commands `autocomplete-invoke` and `autocomplete-accept`. Zettlr gives its citations and its other sources."
    acceptance = "editor-reference-completion, editor-reference-completion-help, editor-reference-completion-project-status, completion-presentation; e2e reference-completion, autocomplete-language-sources"

### Unit U33: T037
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 4h
Agent: standard
- [ ] T037 id = "T037"
    order = 32
    prerequisites = ["T004", "T020", "T035", "T036"]
    requirements = ["FR-001", "FR-024", "FR-025"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Wikilinks, tags, file preview, click listeners; `documents.wikilinks`, `wikilinks`, `tags`."
    acceptance = "wikilink-reading; e2e wikilinks, chip-link-affordance, follow-link-key, shift-click-widgets"

### Unit U34: T038
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 2h
Agent: standard
- [ ] T038 id = "T038"
    order = 33
    prerequisites = ["T019", "T061"]
    requirements = ["FR-001", "FR-045", "FR-056"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Frames; group `frames` with the hosts of the settings."
    acceptance = "editor-iframe-widget.spec.ts (new)"

## Milestone v1.6: Review edits and repair a document with diagnostics
Deliverable: An author can preview a key rename, review changes and locate spelling, LanguageTool, Flowmark and TikZ findings in the affected text.
Inspect: Run `just test-e2e-file e2e/reference-rename-preview.spec.ts` and `just test-e2e-file e2e/review-diff-composite.spec.ts`. Then rename a label and read the preview. Run `just test-e2e-file e2e/lint-failure.spec.ts`. Compare the finding, location and suggested repair with the edited text.
Acceptance: just test-e2e

### Unit U36: T062
Paths: specs/002-shared-rendering/plan.md
Budget: 1h
Agent: standard
- [ ] T062 id = "T062"
    order = 34
    prerequisites = []
    requirements = ["FR-003"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Card milestone 1.5 is delivered: [milestone 1.5](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. Use the [math-flashcards revision on main](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) containing T147, T162, T148, T149."
    acceptance = "The commits of card milestone 1.5 are on `main` of the card app, and the record of its `just install` shows that it passed. Record the exact source commit and verify its named tasks against their original checks. Recheck any changed input."

### Unit U37: T040
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, source/win-main/MainEditor.vue, test/**
Budget: 3h
Agent: standard
- [ ] T040 id = "T040"
    order = 35
    prerequisites = ["T010", "T012", "T062"]
    requirements = ["FR-026"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "The rename offer moves into PE; `references.renameKey`. The dialog stays in the host."
    acceptance = "reference-rename-atomicity, reference-rename-authority, reference-create-label; e2e reference-rename-preview"

### Unit U38: T042
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**, source/win-main/editor-collaboration/**
Budget: 4h
Agent: standard
- [ ] T042 id = "T042"
    order = 36
    prerequisites = ["T004", "T009"]
    requirements = ["FR-001", "FR-070"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Review chunks, annotations and collaboration controls with their feed functions."
    acceptance = "editor-review-diff, editor-review-ready, editor-review-chunk-cost, editor-annotations, editor-collaboration-controls; e2e review-diff-composite, annotation-panel"

### Unit U35: T044
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, source/common/diagnostics/**, test/**, docs/agents/**
Budget: 4h
Agent: standard
- [ ] T044 id = "T044"
    order = 37
    prerequisites = ["T007", "T019"]
    requirements = ["FR-083", "FR-085"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Presentation of the checks in PE: marks, gutter, tooltip, panel, counts, state of LanguageTool. Zettlr composes it with its checks."
    acceptance = "external-linter-adapter, external-linter-registry, markdown-diagnostic-plugin-registry, document-lint; e2e lint-failure, reference-diagnostics"

### Unit U40: T045
Paths: packages/pandoc-editor/**, source/app/util/**, source/app/service-providers/document-lint/**, test/**
Budget: 3h
Agent: standard
- [ ] T045 id = "T045"
    order = 38
    prerequisites = ["T004", "T010", "T034", "T044"]
    requirements = ["FR-083", "FR-087"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Flowmark context, check of its output, positions and TikZ findings with a lookup in PE/checks/flowmark."
    acceptance = "flowmark-lint-service, document-lint, tikz-compile-lint-raw-block"

### Unit U41: T048
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 3h
Agent: standard
- [ ] T048 id = "T048"
    order = 39
    prerequisites = ["T044", "T045", "T062"]
    requirements = ["FR-083", "FR-084", "FR-085", "FR-087"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Group `checks` in the host interface; `markdownEditor` composes the checks."
    acceptance = "external-linter-adapter, editor-incremental-rendering"

### Unit U47: T055
Paths: packages/pandoc-editor/comparison/**, e2e/comparison-checks.spec.ts
Budget: 3h
Agent: standard
- [ ] T055 id = "T055"
    order = 40
    prerequisites = ["T002"]
    requirements = ["FR-090", "FR-091"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Cases of contracts/checks.md in the comparison set, with its open points and the words for the two Hunspell versions."
    acceptance = "e2e comparison-checks (new)"

## Milestone v1.7: Edit tables and text the same way in both installed apps
Deliverable: The writer can use the same menus, commands and cell gestures in Zettlr and on a card. Each construct in the inventory has one presentation in the shared editor and the maintained documents describe it.
Inspect: Run every `e2e/comparison-*.spec.ts` with `just test-e2e-file`. Follow [quickstart.md](quickstart.md) in both installed apps, including part 7. Check the four original journeys for text and tables, blocks, links and checks, the additional table, menu and diagram cases, and the removal of ME/renderers and the renderer override.
Acceptance: just test-e2e

### Unit U42: T063
Paths: specs/002-shared-rendering/plan.md
Budget: 1h
Agent: standard
- [ ] T063 id = "T063"
    order = 41
    prerequisites = []
    requirements = ["FR-003"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Card milestone 1.6 is delivered: [milestone 1.6](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. Use the [math-flashcards revision on main](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) containing T155."
    acceptance = "The commits of card milestone 1.6 are on `main` of the card app, and the record of its `just install` shows that it passed. Record the exact source commit and verify its named tasks against their original checks. Recheck any changed input."

### Unit U39: T043
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, webpack.rules.js, test/**
Budget: 2h
Agent: standard
- [ ] T043 id = "T043"
    order = 42
    prerequisites = ["T004"]
    requirements = ["FR-001", "FR-005"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Table commands, offsets, widget DOM, transaction exchange, document text; SVG icons as strings."
    acceptance = "editor-table-widget, editor-word-count"

### Unit U43: T053
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**, source/win-main/**, source/common/commands/**, source/common/util/shortcuts.ts
Budget: 4h
Agent: standard
- [ ] T053 id = "T053"
    order = 43
    prerequisites = ["T004", "T007", "T035", "T066"]
    requirements = ["FR-081"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "The transform commands, the items of **Transform**, and copy as HTML move into PE, with the names, default keys and accelerators of the commands that these items show. They use the lookup of T066."
    acceptance = "each file of the directory test/transform-selected-text, navigation-shortcut-config; e2e preview-citation-failure"

### Unit U44: T050
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, source/common/commands/**, test/**, docs/agents/**
Budget: 4h
Agent: standard
- [ ] T050 id = "T050"
    order = 44
    prerequisites = ["T013", "T016", "T020", "T035", "T037", "T043", "T048", "T053", "T063"]
    requirements = ["FR-040", "FR-080", "FR-081", "FR-082"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Handler of the content menus, text menu with the formats, insertions, clipboard items and suggestions, text commands, key bindings with the shortcuts of the settings; `menus.textItems`, `checks.suggest`."
    acceptance = "prose-completion-context-menu, annotation-context-menu; e2e editor-context-menu (with the entries of **Transform** and copy as HTML), user-dictionary-write-refused"

### Unit U45: T051
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 4h
Agent: standard
- [ ] T051 id = "T051"
    order = 45
    prerequisites = ["T019", "T035", "T036", "T037", "T042", "T043", "T050", "T053"]
    requirements = ["FR-001", "FR-060", "FR-080"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Table widget, cell editor, keys and menu; `tables.cellBindings`. The table in a read-only field."
    acceptance = "editor-table-widget, editor-table-cell-render, editor-widget-dom-reuse, editor-read-only-widgets"

### Unit U46: T054
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
Budget: 2h
Agent: standard
- [ ] T054 id = "T054"
    order = 46
    prerequisites = ["T014", "T015", "T018", "T023", "T027", "T035", "T036", "T037", "T038", "T042", "T051", "T055"]
    requirements = ["FR-001", "FR-002"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "The option `renderers` and ME/renderers/index.ts go."
    acceptance = "editor-incremental-rendering, editor-widget-indent"

### Unit U48: T064
Paths: specs/002-shared-rendering/plan.md
Budget: 1h
Agent: standard
- [ ] T064 id = "T064"
    order = 47
    prerequisites = []
    requirements = ["FR-004"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Card milestone 1.7 is delivered: [milestone 1.7](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app. Use the [math-flashcards revision on main](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) containing T160."
    acceptance = "The commits of card milestone 1.7 are on `main` of the card app, and the record of its `just install` shows that it passed. Record the exact source commit and verify its named tasks against their original checks. Recheck any changed input."

### Unit U49: T056
Paths: docs/agents/**, packages/pandoc-editor/README.md
Budget: 3h
Agent: standard
- [ ] T056 id = "T056"
    order = 48
    prerequisites = ["T054", "T055", "T064"]
    requirements = ["FR-100"]
    evidence = {"pending": "The task is not started."}
    goals = []
    description = "Final state of the documents of this repository that FR-100 names."
    acceptance = "reading of the diff; SC-005: each entry of inventory.md, sections 1.1 to 1.3, is read in the source, and the shared editor holds its one implementation (quickstart.md, part 7) Final delivery also requires the T156 release evidence. The commits of Zettlr milestone 1.7 are on `develop` of Zettlr-Pandoc, and the record of its `just test-e2e` shows that it passed."

<!-- itree-task-document:v1:end -->
