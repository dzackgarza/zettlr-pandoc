<!-- GENERATED FROM plan.json — DO NOT EDIT -->

# Tasks for shared rendering with the card app (dzackgarza/zettlr-pandoc#254)

- **Feature:** `002-shared-rendering`
- **Workflow:** `owner-sdd`

## Milestone v1.1: One host and one configuration in the package
- **Deliverable:** `markdownEditor` of the package takes a host and the settings of Zettlr as required arguments, and Zettlr runs on it with no visible change.
- **Inspect:** `Run `just test-e2e-file e2e/comparison-text-and-tables.spec.ts` and `just test-e2e-file e2e/editor-theme-mode.spec.ts`. Then change one rendering preference in Zettlr and see the construct change.`
- **Acceptance:** ``just test-e2e`, run by the workflow `check.yml` at the push of the milestone. Budget: 29 hours.`
- **Budget:** 29h

### U01 (T001) — 4h [standard]
Paths: packages/pandoc-editor/comparison/**, e2e/comparison-text-and-tables.spec.ts, e2e/support/comparison.ts, test/**
- [ ] T001 Comparison set: form, check, interpreter `e2e/support/comparison.ts`, texts and cases of contracts/text-and-tables.md. Expected results come from the application at the reference revision.
  - Acceptance: test/comparison-set.spec.ts (new), the schema check of the set; e2e comparison-text-and-tables (new)

### U02 (T002) — 4h [standard]
Paths: packages/pandoc-editor/comparison/**, e2e/comparison-blocks.spec.ts, e2e/comparison-links.spec.ts
- [ ] T002 Texts and cases of contracts/blocks.md and contracts/links.md, with the open points of the three contracts. *(after: T001)*
  - Acceptance: e2e comparison-blocks (new), comparison-links (new)

### U03 (T003) — 3h [standard]
Paths: packages/pandoc-editor/**, source/**, test/**
- [ ] T003 `markdown-utils` (without `plain-link-highlighter`), `parse-pandoc-attributes`, `raw-latex-block`, `sanitize-html`, `css-safe-string`, `shorten-url-visually` and `sha256` move into PE. `md2html` gets its mathematics as an argument.
  - Acceptance: editor-math-environments, nested-inlines, editor-latex-delimiters, mathtex-to-html

### U04 (T004) — 4h [standard]
Paths: packages/pandoc-editor/**, packages/tikz-render/**, scripts/package-tikz-render.sh, source/**, test/**
- [ ] T004 Reference types and logic, `pandoc-div-model`, `resolve-references`, `wikilink-target`, `unrendered-preview`, citation, review and annotation types, TikZ source blocks and types move into PE. The whole of `wikilink-resolution` moves too (`WikilinkIndex`, `fragmentHeadingIndex`), with `hasMarkdownExt`; its path functions come from `path-browserify`, so it runs in a web view. The packing script of tikz-render packs what the archive needs. *(after: T003)*
  - Acceptance: extract-references, resolve-references, wikilink-resolution, wikilink-export, pandoc-quick-reference-lst, tikz-live-preview

### U05 (T065) — 1h [standard]
Paths: specs/002-shared-rendering/plan.md
- [ ] T065 Card milestone 1.0 is delivered: [milestone 1.0](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app, which delivers its [issue 13](https://github.com/dzackgarza/math-flashcards/issues/13).
  - Acceptance: The commit of card milestone 1.0 is on `main` of the card app, and the record of its `just install` shows that it passed.

### U06 (T005) — 3h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**, source/win-main/MainEditor.vue
- [ ] T005 `PE/host.ts` with `ui`, `math` and `menus.show`, as a required argument. Host file in ME. *(after: T003, T065)*
  - Acceptance: editor-math-widget; e2e math-click-to-edit; host-services.spec.ts (new)

### U07 (T007) — 3h [standard]
Paths: packages/pandoc-editor/**, source/app/service-providers/config/**, test/**
- [ ] T007 `PE/settings.ts`: schema, defaults, checks. The configuration of Zettlr takes these defaults and checks from it. *(after: T003)*
  - Acceptance: config-validation, safe-assign, editor-configuration-ownership; e2e preferences-refused-value; settings.spec.ts (new)

### U08 (T009) — 3h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T009 Rendering configuration, themes, preview and raw switch and heading gutter in PE. `previewConfig` goes. *(after: T005, T007)*
  - Acceptance: editor-configuration-ownership; e2e markdown-rendering, editor-theme-mode

### U09 (T010) — 4h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, source/app/service-providers/references/**, source/app/service-providers/commands/rename-reference.ts, source/app/util/workspace-edit-proposal.ts, source/win-main/**, test/**
- [ ] T010 Index of references, rename, preview of a rename and `snapshotOfPart` move into PE/references. The rename offer stays in ME until T040. *(after: T004)*
  - Acceptance: compute-reference-edits, extract-references, resolve-references, reference-create-label, workspace-edit-proposal; e2e reference-rename-preview

## Milestone v1.2: Document structure, labels and view modes in the package
- **Deliverable:** Divs, spans, front matter, folds, labels, Mermaid and the view modes come from the package.
- **Inspect:** `Run `just test-e2e-file e2e/titled-fenced-divs.spec.ts`, then `e2e/yaml-frontmatter-card.spec.ts` and `e2e/window-statusbar.spec.ts`. Then open a document with a labelled theorem and fold a heading.`
- **Acceptance:** ``just test-e2e`, run by the workflow `check.yml` at the push of the milestone. Budget: 20 hours.`
- **Budget:** 20h

### U10 (T058) — 1h [standard]
Paths: specs/002-shared-rendering/plan.md
- [ ] T058 Card milestone 1.1 is delivered: [milestone 1.1](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app.
  - Acceptance: The commits of card milestone 1.1 are on `main` of the card app, and the record of its `just install` shows that it passed.

### U11 (T012) — 3h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T012 Reference data field and definition badges; `documents.references`, `references.showUses`. *(after: T009, T010, T058)*
  - Acceptance: editor-reference-badges, editor-incremental-rendering

### U12 (T013) — 3h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T013 Label creation, label item, equation menu; `references.createLabel`. The collision check uses the index. *(after: T005, T012)*
  - Acceptance: reference-create-label-confirm, reference-create-label-equation; e2e editor-context-menu

### U13 (T014) — 4h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T014 Attributes, divs, spans and the front-matter card. *(after: T004, T009, T013)*
  - Acceptance: editor-pandoc-div-widget, editor-pandoc-div-multiline-citation, editor-pandoc-span-attributes, editor-pandoc-attributes, editor-yaml-frontmatter-widget; e2e titled-fenced-divs, yaml-frontmatter-card

### U14 (T015) — 4h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T015 Folding, contents field, footnote gutter and background, line numbers, whitespace, typewriter, muted lines, readability, tag classes, highlighted ranges. *(after: T009, T058)*
  - Acceptance: editor-heading-folding, editor-footnote-background, editor-line-number-gutter, move-section; e2e distraction-free-restart; editor-view-modes.spec.ts (new), editor-tag-classes.spec.ts (new)

### U15 (T016) — 3h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**, source/win-main/MainStatusbar.vue, source/win-main/MainEditor.vue
- [ ] T016 `PE/view-mode.ts`: mode functions, their keys, texts of the two controls. A toggle of readability redraws the marks. *(after: T015, T058)*
  - Acceptance: editor-view-modes; e2e window-statusbar

### U16 (T018) — 2h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T018 Mermaid with the dark value of the view. *(after: T009)*
  - Acceptance: editor-mermaid-widget.spec.ts (new)

## Milestone v1.3: Links, images and read-only fields in the package
- **Deliverable:** Links and images come from the package, and a read-only field changes no text.
- **Inspect:** `Run `just test-e2e-file e2e/image-context-menu.spec.ts` and `just test-e2e-file e2e/comparison-links.spec.ts`. Then open the menu of a link and of an image.`
- **Acceptance:** ``just test-e2e`, run by the workflow `check.yml` at the push of the milestone. Budget: 14 hours.`
- **Budget:** 14h

### U17 (T059) — 1h [standard]
Paths: specs/002-shared-rendering/plan.md
- [ ] T059 Card milestone 1.2 is delivered: [milestone 1.2](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app.
  - Acceptance: The commits of card milestone 1.2 are on `main` of the card app, and the record of its `just install` shows that it passed.

### U18 (T019) — 3h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T019 `access`: read-only field, filter of the menus, first the task box and the widgets of milestone 1.2. Each later task adds its construct to the read-only test. *(after: T012, T013, T014, T015, T018, T059)*
  - Acceptance: editor-read-only-widgets.spec.ts (new)

### U19 (T020) — 3h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T020 Links: open, removal, tooltip, menu of links and images. `links.describe`, `links.open`; `images.open`, `copy`, `reveal`. The handlers of the application call them until the click listener moves (T037) and the handler of the content menus moves (T050). *(after: T005, T019)*
  - Acceptance: editor-hyperlink-tooltip.spec.ts (new); e2e image-context-menu

### U20 (T021) — 3h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**, source/common/util/fetch-link-preview.ts, source/app/service-providers/commands/fetch-link-preview.ts
- [ ] T021 `fetchLinkPreview` in PE with the page fetch of the host; `links.preview`. *(after: T020)*
  - Acceptance: fetch-link-preview

### U21 (T023) — 4h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T023 The TikZ render client moves into PE as `tikz.render`. Image widget with `images.source`, `htmlSource`; caption and size edits; `.tikz` images with `tikz.render`. *(after: T004, T019, T020)*
  - Acceptance: editor-image-widget.spec.ts (new), editor-tikz-widget; e2e preview-image-paths

## Milestone v1.4: Figures, preview pane and citation formatter as packages
- **Deliverable:** TikZ figures, the preview pane and the citation formatter come from packages.
- **Inspect:** `Run `just test-e2e-file e2e/tikz-live-preview.spec.ts` and `just test-e2e-file e2e/document-bibliography.spec.ts`. Then edit a TikZ block with the pane open.`
- **Acceptance:** ``just test-e2e`, run by the workflow `check.yml` at the push of the milestone. Budget: 22 hours.`
- **Budget:** 22h

### U22 (T060) — 1h [standard]
Paths: specs/002-shared-rendering/plan.md
- [ ] T060 Card milestone 1.3 is delivered: [milestone 1.3](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app.
  - Acceptance: The commits of card milestone 1.3 are on `main` of the card app, and the record of its `just install` shows that it passed.

### U23 (T026) — 4h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**, source/win-main/MainEditor.vue
- [ ] T026 TikZ recognition, edit client and sessions in PE; `tikz.openEditor`, `closeEditor`, `onEditEvent`, `editorName`. *(after: T004, T023, T060)*
  - Acceptance: tikz-edit-sessions, editor-tikz-widget

### U24 (T027) — 3h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T027 TikZ figure with size, errors, actions and extraction; `tikz.extract`, `onRendersChanged`; result form `not-compiled`. *(after: T026)*
  - Acceptance: editor-tikz-widget, tikz-display-size

### U25 (T029) — 3h [standard]
Paths: packages/tikz-preview/**, packages/tikz-render/package.json, scripts/package-tikz-render.sh, source/win-main/**, packages/pandoc-editor/**, test/**
- [ ] T029 Package `tikz-preview`: controller, Vue components, mount function; target at the cursor in PE. The packing script packs it for the archive. *(after: T004, T026)*
  - Acceptance: tikz-live-preview, tikz-compiler-log; mount.spec.ts (new); e2e tikz-live-preview

### U26 (T031) — 4h [standard]
Paths: packages/citeproc/**, source/app/service-providers/citeproc/**, package.json, bun.lock, test/**
- [ ] T031 Package `@dzack/citeproc`: parse of library files, attachments, style category, locale and style data. Provider and thread import it. *(after: T004)*
  - Acceptance: citeproc-library-parse-thread, database-loader, extract-bibtex-attachments, csl-style-metadata, citeproc-locale-resource

### U27 (T032) — 4h [standard]
Paths: packages/citeproc/**, source/app/service-providers/citeproc/**, test/**
- [ ] T032 `CitationFormatter`; the provider becomes its host. *(after: T031)*
  - Acceptance: citeproc-render-invariants, citeproc-main-db-sentinel, citeproc-unreadable-style, citeproc-database-cache, citeproc-concurrent-load, citeproc-main-library-reload, export-bibliography

### U28 (T034) — 3h [standard]
Paths: packages/pandoc-editor/**, packages/citeproc/**, source/**, test/**
- [ ] T034 Bibliographies of the front matter, one notice for each file with a problem, and the attachment of a citation, in `@dzack/citeproc`. *(after: T014, T032)*
  - Acceptance: citeproc-attachments-on-disk, open-attachment, quarto-editor-citation-resolution; e2e document-bibliography

## Milestone v1.5: Citations, references, wikilinks, frames and marks of checks in the package
- **Deliverable:** Citations, references, footnotes, wikilinks, tags, frames and the marks of the checks come from the package.
- **Inspect:** `Run `just test-e2e-file e2e/cross-reference-hover.spec.ts`, then `e2e/wikilinks.spec.ts` and `e2e/lint-failure.spec.ts`. Then point at a citation and follow a wikilink.`
- **Acceptance:** ``just test-e2e`, run by the workflow `check.yml` at the push of the milestone. Budget: 21 hours.`
- **Budget:** 21h

### U29 (T061) — 1h [standard]
Paths: specs/002-shared-rendering/plan.md
- [ ] T061 Card milestone 1.4 is delivered: [milestone 1.4](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app.
  - Acceptance: The commits of card milestone 1.4 are on `main` of the card app, and the record of its `just install` shows that it passed.

### U30 (T035) — 3h [standard]
Paths: packages/pandoc-editor/**, source/**, test/**, docs/agents/**
- [ ] T035 Citation widget, tooltip and menu; group `citations`. `md2html` waits for its citations. *(after: T013, T019, T032, T034, T061)*
  - Acceptance: editor-citation-async, editor-citation-locator-prefix; e2e citation-tooltip-unknown-key, preview-citation-failure

### U31 (T036) — 4h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T036 Link affordance, reference chips, tooltips of references and footnotes, hover closing, navigation; `references.open`. *(after: T012, T019, T023, T035)*
  - Acceptance: editor-reference-chips, reference-hover, reference-hover-project-status, editor-hover-outside; e2e cross-reference-hover

### U32 (T066) — 3h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, source/win-main/MainEditor.vue, source/common/commands/**, source/common/util/shortcuts.ts, test/**, docs/agents/**
- [ ] T066 Completion of the labels: the source for `@`, its panel with the rendered definition, the presentation of the options and the keys of the list; `documents.labels` and group `completion`. The lookup of a shortcut in the settings, with the names and the default keys of the commands `autocomplete-invoke` and `autocomplete-accept`. Zettlr gives its citations and its other sources. *(after: T004, T007, T036, T061)*
  - Acceptance: editor-reference-completion, editor-reference-completion-help, editor-reference-completion-project-status, completion-presentation; e2e reference-completion, autocomplete-language-sources

### U33 (T037) — 4h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T037 Wikilinks, tags, file preview, click listeners; `documents.wikilinks`, `wikilinks`, `tags`. *(after: T004, T020, T035, T036)*
  - Acceptance: wikilink-reading; e2e wikilinks, chip-link-affordance, follow-link-key, shift-click-widgets

### U34 (T038) — 2h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T038 Frames; group `frames` with the hosts of the settings. *(after: T019, T061)*
  - Acceptance: editor-iframe-widget.spec.ts (new)

### U35 (T044) — 4h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, source/common/diagnostics/**, test/**, docs/agents/**
- [ ] T044 Presentation of the checks in PE: marks, gutter, tooltip, panel, counts, state of LanguageTool. Zettlr composes it with its checks. *(after: T007, T019)*
  - Acceptance: external-linter-adapter, external-linter-registry, markdown-diagnostic-plugin-registry, document-lint; e2e lint-failure, reference-diagnostics

## Milestone v1.6: Rename, review marks and checks in the package
- **Deliverable:** The rename offer, the review marks and the context of the checks come from the package.
- **Inspect:** `Run `just test-e2e-file e2e/reference-rename-preview.spec.ts` and `just test-e2e-file e2e/review-diff-composite.spec.ts`. Then rename a label and read the preview.`
- **Acceptance:** ``just test-e2e`, run by the workflow `check.yml` at the push of the milestone. Budget: 16 hours.`
- **Budget:** 16h

### U36 (T062) — 1h [standard]
Paths: specs/002-shared-rendering/plan.md
- [ ] T062 Card milestone 1.5 is delivered: [milestone 1.5](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app.
  - Acceptance: The commits of card milestone 1.5 are on `main` of the card app, and the record of its `just install` shows that it passed.

### U37 (T040) — 3h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, source/win-main/MainEditor.vue, test/**
- [ ] T040 The rename offer moves into PE; `references.renameKey`. The dialog stays in the host. *(after: T010, T012, T062)*
  - Acceptance: reference-rename-atomicity, reference-rename-authority, reference-create-label; e2e reference-rename-preview

### U38 (T042) — 4h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**, source/win-main/editor-collaboration/**
- [ ] T042 Review chunks, annotations and collaboration controls with their feed functions. *(after: T004, T009)*
  - Acceptance: editor-review-diff, editor-review-ready, editor-review-chunk-cost, editor-annotations, editor-collaboration-controls; e2e review-diff-composite, annotation-panel

### U39 (T043) — 2h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, webpack.rules.js, test/**
- [ ] T043 Table commands, offsets, widget DOM, transaction exchange, document text; SVG icons as strings. *(after: T004)*
  - Acceptance: editor-table-widget, editor-word-count

### U40 (T045) — 3h [standard]
Paths: packages/pandoc-editor/**, source/app/util/**, source/app/service-providers/document-lint/**, test/**
- [ ] T045 Flowmark context, check of its output, positions and TikZ findings with a lookup in PE/checks/flowmark. *(after: T004, T010, T034, T044)*
  - Acceptance: flowmark-lint-service, document-lint, tikz-compile-lint-raw-block

### U41 (T048) — 3h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T048 Group `checks` in the host interface; `markdownEditor` composes the checks. *(after: T044, T045, T062)*
  - Acceptance: external-linter-adapter, editor-incremental-rendering

## Milestone v1.7: Tables and menus in the package, with one route
- **Deliverable:** Tables and the text menu come from the package, and `markdownEditor` has no option for a renderer.
- **Inspect:** `Run the four journeys `e2e/comparison-text-and-tables.spec.ts`, `e2e/comparison-blocks.spec.ts`, `e2e/comparison-links.spec.ts` and `e2e/comparison-checks.spec.ts` with `just test-e2e-file`. Then see that the directory ME/renderers does not exist.`
- **Acceptance:** ``just test-e2e`, run by the workflow `check.yml` at the push of the milestone. Budget: 18 hours.`
- **Budget:** 18h

### U42 (T063) — 1h [standard]
Paths: specs/002-shared-rendering/plan.md
- [ ] T063 Card milestone 1.6 is delivered: [milestone 1.6](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app.
  - Acceptance: The commits of card milestone 1.6 are on `main` of the card app, and the record of its `just install` shows that it passed.

### U43 (T053) — 4h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**, source/win-main/**, source/common/commands/**, source/common/util/shortcuts.ts
- [ ] T053 The transform commands, the items of **Transform**, and copy as HTML move into PE, with the names, default keys and accelerators of the commands that these items show. They use the lookup of T066. *(after: T004, T007, T035, T066)*
  - Acceptance: each file of the directory test/transform-selected-text, navigation-shortcut-config; e2e preview-citation-failure

### U44 (T050) — 4h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, source/common/commands/**, test/**, docs/agents/**
- [ ] T050 Handler of the content menus, text menu with the formats, insertions, clipboard items and suggestions, text commands, key bindings with the shortcuts of the settings; `menus.textItems`, `checks.suggest`. *(after: T013, T016, T020, T035, T037, T043, T048, T053, T063)*
  - Acceptance: prose-completion-context-menu, annotation-context-menu; e2e editor-context-menu (with the entries of **Transform** and copy as HTML), user-dictionary-write-refused

### U45 (T051) — 4h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T051 Table widget, cell editor, keys and menu; `tables.cellBindings`. The table in a read-only field. *(after: T019, T035, T036, T037, T042, T043, T050, T053)*
  - Acceptance: editor-table-widget, editor-table-cell-render, editor-widget-dom-reuse, editor-read-only-widgets

### U46 (T054) — 2h [standard]
Paths: packages/pandoc-editor/**, source/common/modules/markdown-editor/**, test/**, docs/agents/**
- [ ] T054 The option `renderers` and ME/renderers/index.ts go. *(after: T014, T015, T018, T023, T027, T035, T036, T037, T038, T042, T051)*
  - Acceptance: editor-incremental-rendering, editor-widget-indent

### U47 (T055) — 3h [standard]
Paths: packages/pandoc-editor/comparison/**, e2e/comparison-checks.spec.ts
- [ ] T055 Cases of contracts/checks.md in the comparison set, with its open points and the words for the two Hunspell versions. *(after: T002)*
  - Acceptance: e2e comparison-checks (new)

## Milestone v1.8: Both apps on one rendering
- **Deliverable:** The two installed apps show the same constructs, and the documents state it.
- **Inspect:** `Follow [quickstart.md](quickstart.md) in both installed apps.`
- **Acceptance:** ``just test-e2e`, run by the workflow `check.yml` at the push of the milestone. Budget: 4 hours.`
- **Budget:** 4h

### U48 (T064) — 1h [standard]
Paths: specs/002-shared-rendering/plan.md
- [ ] T064 Card milestone 1.7 is delivered: [milestone 1.7](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md) of the card app.
  - Acceptance: The commits of card milestone 1.7 are on `main` of the card app, and the record of its `just install` shows that it passed.

### U49 (T056) — 3h [standard]
Paths: docs/agents/**, packages/pandoc-editor/README.md
- [ ] T056 Final state of the documents of this repository that FR-100 names. *(after: T054, T055, T064)*
  - Acceptance: reading of the diff; SC-005: each entry of inventory.md, sections 1.1 to 1.3, is read in the source, and the shared editor holds its one implementation (quickstart.md, part 7)
