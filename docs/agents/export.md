# 3. PDF export → the `~/.pandoc` `compile-pandoc` recipe

- **`~/.pandoc` links to the `dzackgarza/pandoc-config` checkout.**
  The workstation restore recipe in dotfiles links the whole directory.
  `just provision-authoring` sets the export resource paths and selects
  `convert_amsthm_envs.lua` when the profile has no filter list. It respects
  an explicit list, including an empty one. The Pandoc `justfile` is the
  **authoritative contract** for PDF conventions (filters, flags, engine). Read it
  before reverse-engineering export behavior.
- **PDF export delegates** to that recipe — the app owns no pandoc/LaTeX flags:
  `source/app/service-providers/commands/exporter/recipe-exporter.ts` runs
  `just --justfile ~/.pandoc/justfile compile-pandoc <file> <title> [<template>]`
  for single files, and `compile-pandoc-project <title> <template> <files…>` for
  ordered Project exports (issue #1).
  PDF is an **export item of the application** with the engine `recipe`
  (`exporter/export-items.ts`); dispatch is in `makeExport`. The dzg templates
  require **pdflatex** (xelatex/lualatex fail).
- **Every export cites from the bibliography that the editor shows.**
  `exportBibliography` (`exporter/export-bibliography.ts`) gives the files of
  the bibliography of each input (`documentBibliography`, [§12](citations.md)):
  what the document or its Project names, as one path or as a list, relative
  to the file that names it, and else the main library
  (`export.cslLibrary`). Pandoc gets them as the `bibliography` of the
  defaults file that the app writes (`writeDefaults`), which replaces the key
  in the metadata, so the app never writes one file of its own there: that
  hides the files of the document (#336). The PDF recipe gets the same list in
  `PANDOC_BIB_SOURCE`, apart by `:`, without repeats. An empty value is an
  export without a bibliography; the recipe reads `ZOTERO_GLOBAL_BIB` only
  when the variable is not set. A file whose path holds `:` refuses the PDF
  export. A new kind of export takes its list from the same function. Proof:
  `test/export-bibliography.spec.ts` (each format with the real Pandoc; the
  real recipe, pdflatex and biber).
- **An export never writes over its own source.** `exportTarget`
  (`exporter/export-target.ts`) names the result; a Markdown export into the
  folder of a Markdown document gets its format in the name, `forms-gfm.md`,
  as Quarto names it. Proof: `test/export-bibliography.spec.ts`.
- **The templates of a Project go before the settings.** `templateOf`
  (`commands/dir-project-export.ts`) gives an export profile the LaTeX
  template of the Project when its writer is the PDF recipe or a TeX writer
  (`isTexWriter`), and the HTML template of the Project when its writer is an
  HTML writer (`isHtmlWriter`). `makeExport` gives the recipe that template;
  an export without one gets `export.latexTemplate`. Proof:
  `test/project-export.spec.ts`.
- **An export of unsaved text is an export of the document.** A
  `MinimalFile` (`exporter/types.d.ts`) has `path`, the document, and
  `textFile`, the file with the text. `exportDocument` (`commands/export.ts`)
  writes unsaved text to a directory of its own and removes it after the
  export. The recipe runs in the folder of the document and gets the text
  file by its absolute path; a textbundle takes its images from the folder of
  the document; a wikilink resolves to the document. A declared
  `pandoc_working_dir` is read from the folder of the document, and one that
  is no folder refuses the export. A citation library or style of the
  settings or of the Project that is no file refuses the export
  (`writeDefaults`). Proof: `test/export-document.spec.ts`,
  `test/project-export.spec.ts`.
- **The print window and "Copy as HTML" are the HTML export (#335).**
  `exporter/document-html.ts` runs the item `HTML.yaml` through `makeExport`
  for both, so their references, theorem heads, page links, notes and images
  are those of an exported file. No second renderer may make HTML that leaves
  the app: `md2html` has no document around its text, so it is for previews.
  - The print window (`win-print/App.vue`) shows the exported page in a frame
    (command `print-page`) and prints that frame (`print-send`) after MathJax
    has set the formulas. The page lives in a temporary folder until the
    window closes. A link in the page opens outside
    (`attach-app-navigation-handlers.ts`).
  - Copy as HTML (`markdown-editor/commands/copy-as-html.ts`) gives Pandoc
    the blocks of the selection with a mark at each end of it, as a fragment
    without the template and with MathML (`ExporterOptions.fragment`), and cuts
    the marked part out of the result. The workspace service knows the document
    already, so it adds what the blocks take from the rest
    (`language-server/document-excerpt.ts`): the definitions of their links,
    notes, examples and macros, the citations before them, which a style
    counts, and the numbers of the labels and the counters
    (`ReferenceTable.numberingContext`, the metadata field
    `numbering-context` of `cross-references.lua`). Pandoc reads only the cited
    entries of the library and the used macros
    (`source/workspace-service/fragment-sources/`, as the main process reads no
    document or library). So the time of a copy follows the
    selection and not the document, and the result is the part that an export
    of the whole document has. A part of a table takes the whole table.
  - The clipboard has the source of the selection at once and the HTML when
    Pandoc has written it, if the clipboard still holds that source: a later
    copy stays (`add-html-of-copied-text`).
  - The copy brings the notes that it refers to, and a link to a
    place that it does not have is the text of the link. A relative address
    gets the folder of the document, as in the copy of a browser. An element
    without an inside in HTML (a formula, an image, a citation) is copied
    whole.
  - Proof: `test/copied-html.spec.ts` (marks at every place of a document
    with each kind of element change nothing, and each block alone is what the
    whole document has), `test/fragment-sources.spec.ts`,
    `test/reference-numbering.spec.ts`, `e2e/document-html.spec.ts`,
    `e2e/print-images.spec.ts`.
- The Chromium "Simple PDF" export was removed; every export now goes through pandoc.
- **Proof through the window.** `e2e/pdf-export.spec.ts` exports with the real
  recipe, pandoc and pdflatex: the active document from the PDF row of the
  export launcher, and a Project from "Export Project" in the menu of its
  folder. It reads the text of each PDF (`pdftotext`), so the chapters are
  proven in the order of the Project, and it shows the message and the
  log entry of a recipe that fails. The recipe runs latexmk in force mode: a
  TeX error in a document does not fail it, so the spec forces the failure
  with a template that the recipe does not have.
- **A PDF with TeX errors is exported, and the author gets the errors.** For
  a document with a TeX error that still gives a PDF, the recipe keeps the
  PDF, prints `latexmk exited N but PDF was produced` and ends with exit
  code 0 (`_compile-pandoc-latexmk`). The recipe decides that the PDF stays,
  so the export completes and opens the file. `runRecipeExport` reads the
  errors of TeX from the output of such a run (`texErrorsOfRecipeRun`,
  `exporter/tex-errors.ts`) into `ExporterOutput.texErrors`, each error one
  time. The error that stopped TeX comes first;
  "Emergency stop" says only that TeX ended, so the error before it
  takes its line. Pandoc writes formulas and TeX as they stand, so an error
  has its line in the document when what TeX read of its line stands in the
  sources one time; otherwise the message gives the line of the TeX file. With such errors the export of a document and of a Project shows one
  message ("The PDF has TeX errors", `exporter/pdf-faults.ts`) with the
  path of the PDF and each error, and
  shows no message of a clean export; a Project names such a profile in the
  one message of a profile that did not export. An export does not read exit
  code 0 of the recipe alone as a PDF without a fault. Proof:
  `test/export-tex-errors.spec.ts`, `test/export-document.spec.ts`,
  `test/project-export.spec.ts`, and with the real recipe
  `e2e/pdf-export.spec.ts`.
- **An undefined citation or reference is named before the run.** The editor
  knows it, so an author must not wait for LaTeX to hear of it.
  `undefinedReferences` (`exporter/undefined-references.ts`) reads what the lint
  has found in each input, and `WindowProvider.askExportAnyway` names it with
  "Export anyway", as the debugger of VS Code asks for a build with errors
  ("Debug Anyway"). The question is a message that waits beside the text
  ([§33](messages.md)); dismissing it ends the export. A Project asks one time for all its profiles.
  It starts no lint and waits for none: Flowmark needs a minute for a thesis,
  and a Project has many chapters. A document that has no lint of its present
  text yet exports at once, and the recipe names what it finds (next point).
- **The recipe of an application run warns.** `compile-pandoc` fails by
  default when the PDF has an undefined citation or reference, for a check in
  a terminal or a hosted run. The application sets
  `PANDOC_UNDEFINED_REFERENCES=warn`: the author gets the PDF, with the key at
  each such place, and the list between the two marker lines of the recipe.
  One that the lint did not know gives one message with the path of the PDF.
- **An export says one thing: the file and its path, or no file.** A recipe
  that fails wrote no file; the message then has the errors of TeX first and
  the rest of the output after them. It stays until the author closes it
  ([§33](messages.md)). Proof of these three:
  `test/export-document.spec.ts`, `test/project-export.spec.ts`; of the
  recipe `tests/test-compile-pandoc.sh` of `pandoc-config`.
- **Each export has its own folder for the files that it writes on the way.**
  `makeExport` makes the folder in the temporary folder of the application,
  for the defaults file (`writeDefaults`) and the file that a command of the
  author reads (`runScriptExport`), and removes it when the export ends,
  also after a failure. Two exports can run at the same time, and with one
  fixed name each read the settings of the other. Proof:
  `test/export-document.spec.ts`.
- **One list of export items.** An export item is one thing that an author
  exports with (`exporter/export-items.ts`). It has one engine: a Pandoc
  defaults file, the PDF recipe, a bundle writer (Textbundle, Textpack), or a
  command of the author; an item with a Pandoc engine can run a command on
  the file that Pandoc wrote. `exportItems` makes the one list from the
  defaults files of `userData/defaults`, the items of the application and the
  items of the settings (`export.items`: name, base, command, extension), and
  gives each item that cannot run its reason. An item of the application
  replaces a defaults file of its name, so an old `PDF.yaml` there does not
  replace the PDF recipe. The launcher, the Project window and the
  Preferences (`list-export-items`), the Project export
  (`AssetsProvider.listExportItems`) and `just export-headless` read it.
- **A window names an item; the main process resolves it.** The command
  `export` takes `{file, item, exportTo}` with the identity of the item, and
  a Project stores identities in `project.profiles`. No window sends a
  profile object. An entry of a Project file from before the export items is
  the command line of a command; `exportItemOfProjectEntry` still finds its
  item. `makeExport` chooses the exporter by the engine of the item; a
  command runs through it as each other item does, gets the document or the
  folder of the Project as its one argument, and names no file that it wrote
  (`ExporterOutput.targetFile` is null).
- **One place decides what an export runs, and a window shows it.**
  `exporter/resolve-export.ts` decides the effective filter chain (the
  filters of the application for the settings of links and tags, the syntax
  filters of ~/.pandoc, the filters of the settings, the filters of
  the defaults file), the effective template (the Project, then the defaults
  file, then the setting for the family of the writer) and the effective
  citation style (the Project, then the setting). `writeDefaults` calls
  those functions, and `resolveExport` puts the same decisions into one
  record (`ResolvedExport`) with each stage, who gives the math, and the
  recipe or the command. The launcher shows the record on a line below each
  export item and the Project window shows it in its list with the templates
  and the style of the Project (`resolve-exports`,
  `describeResolvedExport`); each export writes it to the log
  (`[Export] <item> runs:`). `projectOverride` is what an export of a
  Project sets for an item: the export and the window use it. A new
  decision about what an export runs goes into this module, so that the
  record of a window stays what runs. Proof: `test/export-resolved.spec.ts`,
  `test/export-filters.spec.ts`, `e2e/window-header.spec.ts`,
  `e2e/pdf-export.spec.ts`.
- **The settings "Internal links" and "Remove tags" are two filters of the
  application.** `links.lua` and `tags.lua` (`static/lua-filter`) run first in
  each export of a Markdown document, before `wikilinks.lua` makes a link or a
  text of each wikilink. A Pandoc export has them in its chain
  (`settingsFilters`); the PDF recipe reads them from a defaults file that the
  application writes (`writeSettingsDefaults`) and names in `PANDOC_DEFAULTS`.
  The settings are the metadata `zettlr-strip-links` and `zettlr-strip-tags`.
  A document sets `zettlr.strip_links` and `zettlr.strip_tags`, which go
  before the settings: the two have different keys, because the metadata of a
  defaults file replaces that of the document. A filter of the settings list
  is given by its path (`pathsOfFilters`): Pandoc finds a bare name only in its
  own data directory, so the name of a filter of the application stopped each
  export. Before #356 no export applied either setting. So
  `migrateInternalLinks` takes the old default, `stripLinks: full`, as the
  value that keeps the links. Proof: `test/export-syntax-settings.spec.ts`.
- **citeproc has a place in the filter chain.** `declaredFilters` makes an
  entry of the filters from `citeproc: true` of a defaults file, which Pandoc
  would run before each filter. `citation-labels.lua` of pandoc-config runs
  immediately before it and again after it ([§12](citations.md)), so an export
  that cites needs a checkout of pandoc-config that has this filter, and under a
  label style also LaTeX with biber. Proof:
  `test/export-resolved.spec.ts`, `test/citation-labels.spec.ts`.
- **One numbering for each output.** TeX counts a PDF; HTML, Word and the
  others have no counter, and the editor shows numbers while an author writes.
  The rules are `numbering` of pandoc-config's `filters/authoring.json`, by the
  LaTeX template: how sections are numbered, which level a theorem or an
  equation counts in, the words of a reference. `filters/cross-references.lua`
  counts by them for each writer that is no TeX and leaves TeX a `\cref`;
  pandoc-config's `tests/test-cross-references.sh` holds the two outputs to each
  other. Each export of a Markdown document runs that filter and
  `convert_amsthm_envs.lua` without a setting (`syntaxFiltersOf`), and a list
  that names one of them, or `pandoc-crossref`, does not run it again.
  `numberingTemplate` gives the filter the template that the PDF of the same
  document has: an HTML export of a Project counts by its LaTeX template. The
  export also sets `number-sections` and `top-level-division`
  (`numberingDefaults`), and the shipped defaults files name neither, because a
  heading without its number, or an article with chapters, makes a reference
  wrong. Proof: `test/export-cross-references.spec.ts`,
  `test/export-resolved.spec.ts`.
- **The editor counts by the same file.** The chips and the outline
  show numbers while no Pandoc runs, so the workspace service counts
  on its own syntax tree (`packages/pandoc-editor/src/references/`:
  `extract-references.ts` finds what is numbered, `reference-numbering.ts`
  counts). Its rules are the same `authoring.json`; a rule in TypeScript alone
  would be a second numbering that differs from the PDF at the next change.
  `reference-table.ts` chooses the template as an export does: the document,
  then its Project, then the setting, and counts through the files of a Project
  in their order. Proof: `test/reference-numbering.spec.ts` holds the editor to
  Pandoc with the filter on pandoc-config's own document for each template.
- **A window offers what can read the document.** `readsFile`
  (`export-items.ts`) compares the reader of an item with the extension of the
  document, so "LaTeX to Markdown" is no export of a Markdown document. Proof:
  `test/export-items.spec.ts`.
- **The settings of an older version become items.** `migrateExportItems`
  (`config/migrate-export-items.ts`) makes items of `export.customCommands`
  (no base) and `export.scripts` (the base is the profile) when the
  configuration is read. Proof: `test/export-items.spec.ts`,
  `test/project-export.spec.ts`, `test/export-document.spec.ts`; through the
  window `e2e/pdf-export.spec.ts`, `e2e/window-header.spec.ts`, and
  `e2e/project-export-failure.spec.ts` with a configuration in the old form.
