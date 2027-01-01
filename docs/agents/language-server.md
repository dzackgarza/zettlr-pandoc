# 32. The language server

- **What it is.** The one owner of what the application derives from the
  texts of the workspace, on the language server protocol: `LanguageServer`
  (`source/workspace-service/language-server`) in the workspace service
  ([§31](workspace-service.md)), and `languageClient`
  (`source/common/modules/language-client`) in each window. The server is
  `vscode-languageserver`, the client is `@codemirror/lsp-client`, and the
  structure of the server is that of the Markdown language service of VS Code
  (`vscode-markdown-languageservice`). The analysis is the Pandoc parser of
  this repository (#261).
- **The server has the text that the author sees.** A window opens each of its
  documents at the server (`MarkdownEditor.loadDocument`), also one that a
  pane does not show, and closes it with the document. It sends the changes
  half a second after the last one, and at once before a request
  (`LanguageDocument.sync`). No text goes to the main process for this, and
  the main process relays none.
- **Which text counts.** A request is answered from the text that its window
  has. A document that the window does not have open has the open text of
  another window, the one that changed last, and otherwise the text of its
  file (`DocumentTexts`). Code of the service that reads a document reads it
  there too, so an unsaved text counts for it.
- **Two panes with one document are one file at the server.** The server gets
  the text of the document that the author changed last or that a request is
  about. The other document gets the same changes from the authority.
- **A value is computed when a request needs it, and kept for that text**
  (`TextDocument`). An edit makes a new `TextDocument`; it parses only what the
  edit changed. Do not compute at an edit, and do not send a result that no
  window asked for.
- **A request ends with its answer or with the connection.** It has no time
  limit. After the end of the service process, the client opens its documents
  at the next one, and a request made in between waits for it.
- **The outline is `textDocument/documentSymbol`.** A symbol has the fields of
  the standard only. `source/common/language-server/heading-symbols.ts` makes
  it from the headings and makes the headings from it.
- **The wikilinks are `textDocument/documentLink`** (`DocumentLinks`). Each
  wikilink is a link with the range of its target; the link has no `target`
  when it names no document or several. The names come from `WorkspaceLinks`
  ([§8](wikilinks.md)).
- **A completion is `textDocument/completion`.** The client asks only at a
  place that the source of that completion knows (`wikilinkStart` for a link,
  `tagStart` for a tag, `citationStart` for a work or a label,
  `texCommandStart` for a TeX command;
  `source/common/language-server/completion-start.ts`),
  and one time for that place: the answer holds every entry, and CodeMirror
  filters it as the author types (`validFor`). An extension reaches the
  document through the facet `languageDocument`. The answer has the default
  range and format of the list (`itemDefaults`), which
  `language-client/completions.ts` reads; no other client reads it.
  When the server ends before it answers, the next one gets the question. No
  answer is `null` and never an empty list, because an empty list stands for
  the further letters too, and the author would get no completion for the word.
  - After an `@` the answer holds the labels of the workspace and the works of
    the bibliographies of the document (`citation-completion.ts`, from
    `DocumentBibliographies`), because only the author knows which of the two
    comes. The client makes the entries (`autocomplete/citing.ts`). The item of
    a label holds in `data` what an insertion does to the Project of the
    document. The excerpt of its definition comes with
    `completionItem/resolve`, when the author selects the item.
  - After a `\` in math or raw TeX the answer holds the commands that the lint
    accepts in the document (`tex-completion.ts`): Flowmark's index for the
    packages that the document loads, and the macros that it defines.
  - The server orders the works and the commands that the text uses before the
    others (`used-first.ts`, in `sortText`), because an author repeats a
    notation more often than they look for a new one. The client puts the
    macros of the author before the rest of the index, which the server does
    not know.
  - The labels of the document come first, then those of its Project, and last
    those of another Project (`reference-completion.ts`), because an author
    refers most to what stands in the same text.
- **A list of words opens by itself only where it saves typing**
  (`autocomplete/words.ts`), after the word completion of LibreOffice Writer:
  after three letters, for a word of the prose from eight letters on. The
  syntax tree says which words are prose; an address, a key, an attribute and
  encoded data give none. A dictionary of a language has a word for nearly
  each beginning, so its words come on request, as from Vim's `dictionary`.
  In a table such a list does not take Tab or Enter
  ([Shared Markdown editor](shared-markdown-editor.md)).
- **The dialog that makes a label asks for the references first**
  (`MarkdownEditor.createReferenceLabel`): the definitions of the present text
  tell whether the target got a label while the dialog was open.
- **The references have one owner**, `WorkspaceReferences`
  (`source/workspace-service/references`): the documents that define each
  label and those that refer to it. The text of an open document counts before
  its file. A document that changes replaces its own part of the table, and
  the resolution of a document reads only the labels that it names. A block
  whose ID has a prefix that is no reference family (`#q:main` on a
  `.question`) defines no label, since no export finds it. The table keeps it
  apart (`misnamed`), so that the lint can name the block where another
  document refers to it, and not a gap in the bibliography. No code
  makes or sends the resolutions of a whole workspace.
- **The references in TeX have one reader**, `tex-references.ts` of the editor
  package, for the TeX in Markdown (raw, in a formula, in a `{=latex}` code)
  and for the LaTeX files of the workspace, those that the file list leaves out
  for their type too ([file filters](file-filters.md)). Its keys are occurrences like those
  of Pandoc (`syntaxKind: "tex"`), so the list of uses, the counts, the rename
  and the lint cannot know different forms. It takes each command that the
  completion of LaTeX Workshop takes: `\hyperref[key]`, and each command with
  `ref` in its name, with several keys. A `\label` that only TeX gives is no
  definition, since `@key` cannot find it (`texLabels`): TeX that refers to it
  is right, and a rename to its key is a collision. A LaTeX file whose own
  document has a `\label` with the key refers to that label. So it is not a use
  of the Markdown one, and the rename names it as kept. An open LaTeX file is
  read when a request needs it, not for each typed letter.
- **A copied part of a document is `zettlr/documentExcerpt`**: the blocks of
  the parts with what they take from the rest of the document, as Pandoc needs
  them ([Copy as HTML](export.md)).
- **A LaTeX document is a main file with everything it includes**, as in LaTeX
  Workshop (`references/latex-documents.ts`). The main file has
  `\documentclass`; a file names its own with `% !TeX root =` or with the
  option of `subfiles`. Every other file belongs to each main file that
  includes it. The inclusions have a direction: two papers that include one
  section do not see the labels of each other.
- **The references of a text are `zettlr/documentReferences`**: its
  definitions with their counts, the numbers and the terms of the labels that
  it cites, the cited labels whose block has a wrong prefix (`misnamed`: the
  editor must not look for them in the library), and Pandoc's reading of its
  citations. The protocol has no request for these. The definition of one label
  (`zettlr/referenceDefinition`: hover, follow), each definition
  (`zettlr/referenceDefinitions`: the launcher) and each use of a label
  (`zettlr/referenceOccurrences`: the badge) are requests of this repository
  too, because each answer has fields that a `Location` has no place for, such
  as the status of the file in the Projects. While the index reads files, the
  last two send partial results, as `workspace/diagnostic` does
  ([§31](workspace-service.md)).
- **Pandoc reads the citations of a text in a process of its own.** The answer
  comes without them while a process runs, and the server tells the client when
  it ended. A later text ends a process whose citations it does not have. The
  reading of a citation is kept by its source text
  (`references/pandoc-citations.ts`), so an edit that changes no citation
  starts no process.
- **The rename of a label is `zettlr/renameReference`** (`ReferenceRename`).
  The answer is the preview, with the lines of closed files, or the reason of a
  refusal; `textDocument/rename` has neither. The service keeps the edit of
  the last preview. A window commits it by its id, and the main process takes
  the edit from the service (`workspace-references`, `take-rename`), so
  only an edit that an author saw can be applied
  ([§28](multi-document-edits.md)).
- **Formatting is `textDocument/formatting`.** The server passes the text and
  the settings of the app on to the language server of Flowmark
  (`source/workspace-service/flowmark`), which answers with one edit of the
  whole text. The server makes the smallest edits of it, between the words
  (`formatChanges`), as VS Code does (`computeMoreMinimalEdits`). The author
  types on meanwhile: `LanguageDocument.format` moves the edits along with the
  typing, and drops all of them when the author changed a place that one of
  them changes, as `formatDocument` of `@codemirror/lsp-client` does. Only the
  line end that the format puts behind the last line stays at the end of the
  text, whatever the author types there. So the
  letters and the caret stay between the same two letters. A failure is an
  error answer that carries its kind
  (`source/common/language-server/formatting-failure.ts`).
- **The tags have one owner**, `WorkspaceTags`
  (`source/workspace-service/tags`), which also has the colours and the
  descriptions of `tags.json`. A document that changes replaces its own tags.
  The tag manager, the related files and the rename of a tag ask for what
  they show on the channel `workspace-tags`, and `workspace-tags-changed`
  tells them, without the tags, that an answer can be another one.
- **An answer that the workspace makes wrong.** The server keeps the last
  answer for each open document of a client. When the names of the workspace
  change, it compares, and it tells only a client whose answer changed
  (`source/common/language-server/refresh.ts`); that client asks again. The
  server sends no result by itself, and it does not wait for the first index:
  it answers from what it knows and tells the client later. A feature with
  answers that depend on other files does the same.
- **The counts are `zettlr/textStatistics`**, a request of this repository
  (`source/common/language-server/text-statistics.ts`), because the standard
  has none. The index of the workspace counts with the same function
  (`countAll`).
- **The findings are `textDocument/diagnostic`** (pull diagnostics), one
  request for each source, which the `identifier` names
  (`source/common/language-server/diagnostics.ts`): `spellcheck`,
  `flowmark` and `language-tool`. The client has no dynamic registration, so both sides read the
  sources from that file. In the editor each source is one linter
  (`common/diagnostics/providers/language-server.ts` and `language-tool.ts`):
  it runs when the document shows and after each pause in the edits, with a
  pause of its own. An answer replaces the findings of its source only, as a
  `DiagnosticCollection` of Visual Studio Code does; the findings of the other
  sources stay and move with the text (`diagnostics/external-linter-adapter.ts`).
  CodeMirror's own runner replaces the findings of all sources with each
  answer, so the editor uses only its marks and tooltips. The edits that repair
  a finding are in its `data`.
  - *Spelling.* The server finds the words in the text of the document
    (`source/workspace-service/language-server/spelling.ts`) and looks them up
    in the dictionaries of its own process (`Dictionaries.check`, which keeps
    the result of each word until a dictionary changes).
  - *Flowmark.* `DocumentLint` answers from its kept result or from a run of
    `flowmark-server` (`language-server/lint-diagnostics.ts`). A failed lint
    is one finding on the document with its cause.
  - *Flowmark, in a LaTeX file.* `LatexLint` (`document-lint/latex-lint.ts`)
    lints the LaTeX files that an editor has open, and only their references:
    Flowmark gets the references of the file and the labels of its document.
    `LatexLabels` gives no labels while a file of the document is not read,
    and when the labels cannot be known: a file with no main file, an
    inclusion whose name is a macro, or an external document that is not
    there. Then no reference is called missing. The labels are an input of the
    result (`latex`), so a change of another file lints an open one again.
    The Problems view has these findings for as long as the file is open.
  - *LanguageTool.* The server checks the text with a server of LanguageTool
    ([Debugging entry points](debugging-entry-points.md)). The request has one more field, the
    `language` that the author chose for the document in the status bar;
    without one the `lang` of the front matter decides. The report has
    `languageTool`, with the language of the check, the detected language and
    the languages to choose from: the standard has neither. A failed check is a failed request.
  - *The end of a request.* An edit or a closed document makes the answer
    useless: the client cancels the request (`$/cancelRequest`), and a run
    that nobody else waits for ends, in Flowmark, Pandoc and LanguageTool too.
  - *A result that a change elsewhere makes outdated*, such as a file that the
    lint read, a dictionary or the settings of LanguageTool. The server sends
    `workspace/diagnostic/refresh`; the client asks for each open document
    again with the `resultId` that it has, and an editor lints again only
    when it gets another result.
- **A finding shows by its severity** (`diagnostics/problems-panel.ts`), as in
  VS Code. An author looks for the one undefined reference among the remarks,
  so the panel, "Next problem" (F8), the tooltips and the Problems view go from
  errors to remarks and then by the place in the text. A *hint* offers a choice
  and names no fault, such as a macro that also writes this formula: a paper
  has one at most of its formulas. So a hint is not counted, has no mark in the
  gutter, is no stop of "Next problem", and is one row that opens in the panel;
  the Problems view lists hints when the author asks for them. Flowmark decides
  what is a hint, in its rule registry, and the editor keeps no list of rules.
  The panel is not the one of CodeMirror, which can only list in the order of
  the text. A tooltip or a panel with some findings shows the actions of the
  chosen one, because the actions of all cover the text that they are about.
- **The Problems view is `workspace/diagnostic`.** The request stays open while
  the view shows, and its partial results have the reports of the documents
  that are new or changed since the `previousResultIds` of the request. The
  report of a document has one more field, `lint`, with its state: a result
  that is outdated, a lint that waits and a lint that failed have no field in
  the standard.
- **An editor asks when it shows a document and after a pause in the edits**
  (`plugins/server-value.ts`), and holds the last answer in its state, so a
  tab that comes back shows its outline and counts at once. What it shows of
  other files (the resolved wikilinks and the references) it asks for also
  when the server says that the answer is another, and for a document that no
  pane shows (`plugins/server-answer.ts`). An answer about a
  text that the document does not have any more is `undefined`
  (`LanguageDocument.ask`); the next request follows the change that made it
  old. A command that needs exact positions (move a section, jump to a
  heading) asks at that time.
- **Proof:** `test/language-server.spec.ts`, `test/language-tool.spec.ts`,
  `test/workspace-tags.spec.ts`,
  `test/workspace-references.spec.ts`,
  `test/reference-rename-atomicity.spec.ts`,
  `e2e/reference-completion.spec.ts`, `e2e/reference-unsaved-text.spec.ts`,
  `e2e/reference-rename-preview.spec.ts`.
