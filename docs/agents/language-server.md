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
  `tagStart` for a tag; `source/common/language-server/completion-start.ts`),
  and one time for that place: the answer holds every entry, and CodeMirror
  filters it as the author types (`validFor`). An extension reaches the
  document through the facet `languageDocument`. The answer has the default
  range and format of the list (`itemDefaults`), which
  `language-client/completions.ts` reads; no other client reads it.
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
- **The spelling is `textDocument/diagnostic`** (pull diagnostics). The server
  finds the words in the text of the document
  (`source/workspace-service/language-server/spelling.ts`) and looks them up
  in the dictionaries of its own process (`Dictionaries.check`, which keeps
  the result of each word until a dictionary changes). In the editor it is one
  linter as the others are (`common/diagnostics/providers/spellcheck.ts`):
  CodeMirror runs it when the document shows and after each pause.
- **An editor asks when it shows a document and after a pause in the edits**
  (`plugins/server-value.ts`), and holds the last answer in its state, so a
  tab that comes back shows its outline and counts at once. An answer about a
  text that the document does not have any more is `undefined`
  (`LanguageDocument.ask`); the next request follows the change that made it
  old. A command that needs exact positions (move a section, jump to a
  heading) asks at that time.
- **Proof:** `test/language-server.spec.ts`, `test/workspace-tags.spec.ts`,
  `e2e/reference-completion.spec.ts`.
