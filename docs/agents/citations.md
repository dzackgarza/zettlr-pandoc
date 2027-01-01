# 12. Citations and attachment files

- **The citation engine is in the workspace service.** `Citations`
  (`source/workspace-service/citations`) owns the CSL engine, the style, the
  libraries with their watchers and parse cache, and the citation forms
  ([§31](workspace-service.md)). A window and the main process ask the channel
  `citeproc-provider` (`citations/ipc-contract.ts`); no other code reads a
  library. The main process names the open documents
  (`synchronize-databases` of the channel `document-bibliographies`), with
  the text of each one that is not saved, and names them again to a service
  that started again. The service finds the libraries of these documents and of
  the Quarto books and has the engine keep them.

- **Authored citation forms.** Pandoc owns the rules in
  `~/.pandoc/filters/citation-forms.json`. Its Lua filter
  (`citation-forms.lua`) resolves them in each export: the PDF recipe runs it,
  and `syntaxFiltersOf` (`exporter/index.ts`) gives it to each other Pandoc
  export beside `wikilinks.lua`, whatever `export.filters` holds.
  The engine loads the catalog at startup and watches it for
  changes. If a new catalog fails validation, the engine reports the
  error and keeps the last valid version. Look up the work in the selected
  database, retain the identifier links on the citation, and list the work once in the
  bibliography. The lint key covers the catalog, so a change of it lints
  each document again. An
  installation without a catalog uses ordinary literal citekeys.
  See `test/citeproc-render-invariants.spec.ts`.

- A citation hover shows the work key, the path of the selected record and
  any other loaded paths that contain it. The engine returns these paths
  with the bibliography in one `get-citation-preview` request. The editor
  treats paths as plain text. See `test/editor-citation-async.spec.ts`.

- **Terms of a definition.** A definition block declares its terms in its
  `defines` attribute, separated by `;`, each `selector|display` or plain
  text. `@{term:def:key/selector}` names one; it is an occurrence of
  `def:key`, so a rename of the key keeps the selector. The editor shows it as
  a chip with the display text and its math, as the export prints it, not as a citation
  (`packages/pandoc-editor/src/references/semantic-term.ts`). See
  `test/editor-reference-chips.spec.ts`.

- **One owner gives the bibliography of a document.** `documentBibliography`
  (`source/workspace-service/citations/document-bibliographies.ts`) takes the
  front matter of the text of the document and the Project of its folder. The
  text is the unsaved text that the request brings, else the text that a
  window shows, else the file. Where the request brings the same text that a
  window shows, the service reads the syntax tree that it has. A front matter bibliography takes precedence. Resolve
  its relative paths from the document's directory. Otherwise,
  Zettlr uses the Quarto book's bibliographies. If the book names a
  `live-library-snapshot`, Zettlr substitutes the main library at that
  entry's position. Otherwise it appends the main library. A document
  without either bibliography uses the main library. See
  `test/quarto-project-adapter.spec.ts`.

  A window asks the command `get-document-citations` through
  `documentCitations` (`common/util/document-citations.ts`);
  the command waits until the libraries are loaded. The editor, the print
  window, the outline, the hover previews, the Annotations view, the
  References view, the attachment command, the lint, and every export ([§3](export.md)) use it. A new view that renders citations of a
  document asks it; it does not read the front matter or the Project
  itself (#198). Proof: `test/document-bibliographies.spec.ts`,
  `e2e/document-bibliography.spec.ts`, `test/export-bibliography.spec.ts`.
- **A label style prints the labels of the PDF.** biblatex and biber make the
  alphabetic labels of the PDF (`[BBS13a]`) from the options that the styles of
  pandoc-config give them, and citeproc would make others of its own. A work
  that has a `citation-label` keeps it in citeproc. So one filter,
  `filters/citation-labels.lua` of pandoc-config, lets LaTeX print the label of
  each cited work with those styles and gives it to citeproc (#357). An export
  runs it immediately before and after citeproc ([§3](export.md)).
  The app runs the same filter for the works that a document cites
  (`CitationLabels` in `citations/citation-labels.ts`). No program here has a
  rule for a label: a change in the styles changes the labels in each output and
  in the editor, with no change of code. Where LaTeX gives no label, citeproc
  prints its own, and the app reports the cause from LaTeX (`problem`, resource
  `labels`). Proof: `test/citation-labels.spec.ts`, which takes the expected
  labels from a LaTeX document of its own, and pandoc-config's
  `tests/test-citation-labels.sh`.
- **Each date of biblatex is a date for citeproc.** A range can be open
  (`date = {2001/}`, `{/2001}`), and its two ends can differ in precision
  (`{2001/2002-05}`). citeproc refused both, with the source of the citation in
  place of its text. Now it prints them as Pandoc does
  (`patches/citeproc@2.4.63.patch`), and the loader writes an open end as the
  year 0, as the CSL JSON of Pandoc has it (`closeOpenRanges` in
  `database-loader.ts`). A version update of citeproc must keep the patch
  until the package has the change. Proof: `test/citation-date-ranges.spec.ts`,
  which asks Pandoc for the same dates (#361).
- **A label belongs to a document.** Works with equal labels get a, b, … among
  the works that one document cites. So a citation is rendered from a
  `CitationSource` (`common/util/rendered-citations.ts`): the library and the
  labels by key (`labels`). `DocumentBibliographies` asks `CitationLabels` for
  them, and only for a style that prints labels (`printsLabels`). LaTeX needs
  seconds for a new set of works, so nothing that an author types waits for
  it: the language server sends its answer about the references of the document
  (`DocumentReferences.labels`) with the last labels of the document while LaTeX
  runs (`ShownLabels`, kept across starts), or without citations when these lack
  a cited work: then the editor keeps those that it has. The server sends the
  answer again when LaTeX ended, or when a library, the style or the cited keys
  change it. The filter keeps the labels of each set of works in the cache
  directory of the user.
  Code with an editor state takes `citationSourceOf(state)`; the outline takes
  the `citationSource` of the window state; each other view asks
  `documentCitations(path)`. A new view that renders a citation takes the whole
  source, not the library alone.
- **Locales.** `Citations` reads its CSL locales from the one directory
  that its owner gives: `BUNDLED_LOCALE_DIRECTORY` in the app, `static/csl-locales`
  in a spec. The working directory decides nothing. The `en-US` locale is
  required: the engine load stops with the read error when the file is absent or
  unreadable. For another language an absent file is the answer `false` of the
  citeproc-js `retrieveLocale` protocol; each other failure is an error.
- **Attachments come from the library text.** `extractBibtexAttachments`
  (`citations/util/extract-bibtex-attachments.ts`) reads the `file` field of each
  entry as Zotero's BibTeX translator writes it: records apart by an unescaped
  `;`, parts apart by an unescaped `:`. A change to what the loader keeps must
  move the parse cache version.
- **Only files on disk.** `get-attachments` gives the files that the library
  names for a citation key and that exist. The open-attachment command opens the
  first one. When the library names files and none exists, the command logs
  that and asks Zotero (the Better BibTeX JSON-RPC).
- **A library is parsed on a thread of its own.** The parse of a BibLaTeX
  library of some thousand entries takes seconds and gives the event loop no
  turn (#138). `loadDatabaseOnThread` (`citations/util/load-database-on-thread.ts`)
  starts one Node worker thread for one read; the thread program is
  `database-loader-worker.ts`, a second entry of `webpack.main.config.js`
  (`.webpack/main/database-loader-worker.cjs`, `BUNDLED_CITATION_RESOURCES`).
  The thread program and what it imports must import nothing of Electron. A
  spec gives the engine the TypeScript program (`test/citations-seam.ts`).
- **The record of a library comes to the engine one entry at a time.**
  A record that goes through `postMessage` as one object is made again on
  the thread of the service in one step, whose time follows the size of the library.
  The thread serializes each entry on its own into one buffer and transfers
  the buffer; the engine reads one entry in each turn of its event loop
  (`citations/util/database-record-transfer.ts`). A new value that a thread
  sends to the service and whose size follows a library or a workspace
  goes the same way.
- **Nothing waits for a library.** The start of the app and the open, close
  and save of a document name the libraries and do not wait for the reads
  (`startDatabaseSynchronization`). A window draws its citations again when a
  library arrives (`citeproc-database-updated`). A request for a library that the
  engine does not know starts its read and waits for it. A caller that needs the items waits:
  `synchronizeDatabases` for the libraries it names, `loadsEnded()` for each
  running read (the Agent API citation and Zotero routes, a spec after
  `boot()`).
- **A changed library keeps its items until the new read ends.** The watcher
  starts a read and stops the read that runs for that file; a stopped read
  ends its thread. A read that fails drops the items of the file and keeps
  the watch, so a file that appears or changes is read again.
- **A bibliography that does not load is a problem too.** A file that the
  front matter of a document or the manifest of a Quarto book names and that
  cannot be read is a `CitationResourceProblem` with the resource
  `bibliography`. No setting names it: its message has no "Open Preferences"
  action. It does not reject the open, close or save of the document.
- **A style or a library that does not load is a problem, not a stop.**
  The app starts when `export.cslStyle` or `export.cslLibrary` names a file
  that cannot be read or parsed. `Citations` keeps each such file as a
  `CitationResourceProblem` (resource, path, cause), answers the list on the
  command `get-problems`, and broadcasts each change of the list on
  `citeproc-problems`. A window follows the list through
  `followCitationProblems` (`common/util/citation-problems.ts`): the main
  window shows a message with the action "Open Preferences", the Preferences
  window marks the file field (`FileField.problem`), and the References view
  shows the sentence in place of a bibliography.
- **No citation in another style.** While the style of the setting is not
  loaded, a render of a citation or of a bibliography throws
  `CitationStyleError`; the bundled style and the style of the last setting
  are not used. The Agent API answers 503 `CITATION_STYLE_NOT_LOADED`. The
  cite keys of the libraries stay available. Each load of a style broadcasts
  `citeproc-database-updated`, so the windows draw their citations again.
- **A preview that cannot render shows its source and the cause.** A
  preview of Markdown through `md2html` (a cross-reference, a footnote, a
  wikilink, an outline entry, an annotation, the excerpt of a new
  annotation) that rejects shows `unrenderedPreviewHtml`
  (`packages/pandoc-editor/src/util/unrendered-preview.ts`): the source text and the cause. A
  new preview does the same; it does not only log the rejection. Copy as
  HTML shows the cause in a message. Proof:
  `e2e/preview-citation-failure.spec.ts`.
- **The Agent API names a library that did not load.** A citation route
  whose database the engine does not have answers 503
  `CITATION_DATABASE_NOT_LOADED` with `error.database`, the file and the
  cause; without it, the settings name no main library. The API reads no
  file that a caller names: a path that is not a library of the settings, of
  an open document or of a Project is not loaded. The listing
  (`target=databases`) gives the libraries that did not load in
  `notLoaded`. A render answers 404 `CITATION_NOT_FOUND` with
  `error.missingCitekeys` for each cite key that the database does not
  hold; a bibliography does not leave a key out.
- **Proof:** `test/citeproc-unreadable-style.spec.ts`, `test/agent-http-api.spec.ts`
  ("citation libraries that did not load"),
  `e2e/unreadable-citation-style.spec.ts`,
  `test/citeproc-library-parse-thread.spec.ts` (the calls that do not wait
  for a parse), and `e2e/citation-library-thread.spec.ts`
  (the thread program in the packaged app; run `just package` before it).
