# 8. Workspace wikilinks

- **Resolution:** `packages/pandoc-editor/src/util/wikilink-resolution.ts`
  (`WikilinkIndex`).
  A `[[target#heading|label]]` target is a relative path (`./`, `../`, absolute:
  resolved against the source file) or a name. A name matches, case-insensitively
  and in this tier order, the Zettelkasten `id`, the path relative to the file's
  workspace root, a suffix of that path, a YAML `aliases` entry, the YAML `title`. The first tier
  with a match decides; two matches in it are ambiguous, never a first match.
  The written form (`canonical`) is the shortest suffix that names the file alone.
- **Owner:** `WorkspaceLinks` in the workspace service
  (`source/workspace-service/links`). It follows the index of the
  files: a changed file changes the keys of that file only
  (`WikilinkIndex.set`, `delete`). The root
  of a file is the innermost open workspace that contains it. The language
  server answers the editor from it ([§32](language-server.md)). Each request
  that the protocol does not have is a command of the channel
  `workspace-links`: the target of a link (force-open with `#heading` →
  the `targetLine` of `open-file`, the hover preview), the related files, the graph, the
  written form of a link to a file, the map of an export, and the links that a
  move breaks. An answer waits for the first index. A resolved link is kept
  until a name of the workspace changes; `workspace-links-changed` tells a
  window that shows such an answer to ask again. `[[#heading]]` (empty target)
  resolves to the linking document; related files and the graph leave that
  self link out.
- **A move changes only the links whose document it changed.** The request
  `retarget-links` comes before the move (`LinkUpdates`,
  `app/util/link-update.ts`), as `workspace/willRenameFiles` of the language
  server protocol does: the names after the move follow from the names before
  it. It reads an open document from its text. The author sees the edit after
  the move and before it is made ([§28](multi-document-edits.md)).
  Proof: `test/workspace-links.spec.ts`.
- **Link completion** is `textDocument/completion` of the language server
  (`link-completion.ts`, [§32](language-server.md)): after `[[`, each document
  of the index by its listed name, and each target that names no document yet.
  The server writes the link by the settings (`zkn.linkFormat`,
  `zkn.linkAddFileTitle`, `zkn.linkWithIDIfPossible`), with the title as the
  part that the author can type over.
- **The line of a heading goes with the document that opens.** `force-open`
  asks for the line of `[[file#heading]]` first, and opens the file with that
  `targetLine`, in one message to the pane as the `targetRange` of a definition
  is. The pane keeps it (`pendingTarget`, `document-tree-store.ts`) until its
  editor has the text of the document, and the editor then jumps once.
  Proof: `e2e/jump-to-heading-while-loading.spec.ts` (a document of 15,000
  lines, by a Mod-click and by the key of "Follow link").
- **One reading of a link.** A wikilink is a `ZettelkastenLink` of the Markdown
  AST, read with the setting `zkn.linkFormat`: in `[[a|b]]` the target is `a`
  for `link|title` and `b` for `title|link`, and `[[x]]` in code is no link.
  Each reader parses with that format (`markdownToAST(text, null, linkFormat)`)
  or uses the tree of the editor, which has it: the file parser of the index, the
  editor chips, the lint context, the export map and the rewrite after a move. No reader finds
  wikilinks with a regular expression. A change of the setting
  reads the links of each file again: the index of the workspaces starts
  again. Proof:
  `test/wikilink-reading.spec.ts`, `e2e/wikilinks-title-first.spec.ts`.
- **Editor chips:** `WikilinkCheck` (`markdown-editor/plugins/wikilink-resolutions-field.ts`)
  asks the language server for the links of the document when the document
  opens, when its text changed, and when the server says that the answer
  changed. It stores the file of each target in
  `wikilinkResolutionsField`. The editor does not read the text for its
  wikilinks. `render-wikilinks.ts`
  draws a link that resolves to one document as a chip; an ambiguous or missing
  link stays raw text, and Flowmark reports it. Mod-click on a chip opens it.
- **Lint:** Zettlr sends `wikilinks.resolutions` in the Flowmark context
  (`flowmark-lint-context.ts`), which it asks `workspace-links` for
  (`resolve-text`) with the text that it lints; the rules `link/missing-wikilink-target`,
  `link/ambiguous-wikilink` and `link/relative-wikilink` live in pandoc-flowmark.
  A lint result records those resolutions as inputs, so a rename elsewhere refreshes
  the diagnostics of the documents it affects.
- **YAML `aliases`** is parsed by `workspace-index/file-parser.ts`. A change to what the
  parser extracts must bump `PARSER_VERSION` in that file. A descriptor keeps
  the identity of its parser (`parsedWith`: the version, `zkn.idRE` and
  `zkn.linkFormat`); a cached descriptor of another parser is parsed again.
- **Exports:** each export that runs Pandoc writes `wikilinkExportMap`
  (`source/workspace-service/links/export-map.ts`) through `withWikilinkMap`
  (`exporter/wikilink-map-file.ts`): the heading count of each input and, per
  raw target, the input and heading it resolves to. `PANDOC_WIKILINKS` names
  that file. The PDF recipe runs `filters/wikilinks.lua` of pandoc-config
  itself; a Pandoc profile (`makeExport`: LaTeX, Word, HTML, a script) runs
  `~/.pandoc/filters/wikilinks.lua` before each other filter of ~/.pandoc. The filter
  turns each resolved link into a link to that heading and any other link into
  its label; it resolves nothing itself. The setting "Internal links" acts
  before it, in `links.lua` of the application ([§3](export.md)). A link to a document outside the
  export is its label. The map waits for the index of the workspace only if a
  target can name an input (`namesAnInput`): another document could have the
  same name. An export or a copy during the first reading of large folders
  needs no other document. Proof: `test/export-document.spec.ts`,
  `test/workspace-links.spec.ts`.
- **Renderer imports:** `wikilink-resolution.ts` takes its path functions from
  `path-browserify`, so it also runs in a web view. Node `path` is an empty
  module in the renderer bundle. In Zettlr no window holds an index: editor
  and window code import `splitWikilinkTarget`
  from `packages/pandoc-editor/src/util/wikilink-target.ts` and ask for
  resolutions.
