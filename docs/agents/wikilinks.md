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
  (`source/workspace-service/workspace-links.ts`). It follows the index of the
  files: a changed file changes the keys of that file only
  (`WikilinkIndex.set`, `delete`). The root
  of a file is the innermost open workspace that contains it. The language
  server answers the editor from it ([§32](language-server.md)).
- **The main process** still has a second index, `LinkProvider`
  (`service-providers/links`), for the consumers that are not at the language
  server yet (#261). It rebuilds that index once
  for each batch of index events that holds a Markdown file or a removal, and
  broadcasts `links` only when the links or the index entries changed.
  These consumers resolve through it: force-open (with `#heading` → `jump-to-line`),
  hover preview, backlinks, graph, autocomplete (`get-link-targets`), and
  file rename, move and directory rename (`LinkProvider.filesChangedByMove` and
  `retargetProposal` change only the links whose document the move changed;
  the author sees the edit before it is made, [§28](multi-document-edits.md)).
  `[[#heading]]` (empty target) resolves to the linking document; backlinks and
  the graph leave that self link out.
- **A line that arrives before the text waits for it.** The window gets the
  line of a `[[file#heading]]` link (`jump-to-line`) when the tab of the
  file exists; the pane gets the text of the file later. It keeps the line for
  the document that is not loaded (`pendingJumpLines`, `MainEditor.vue`) and jumps when its load ended; a jump in an editor
  without the text finds no such line and leaves the cursor on line 1.
  Proof: `e2e/jump-to-heading-while-loading.spec.ts` (a document of 15,000
  lines, by a Mod-click and by the key of "Follow link").
- **One reading of a link.** A wikilink is a `ZettelkastenLink` of the Markdown
  AST, read with the setting `zkn.linkFormat`: in `[[a|b]]` the target is `a`
  for `link|title` and `b` for `title|link`, and `[[x]]` in code is no link.
  Each reader parses with that format (`markdownToAST(text, null, linkFormat)`)
  or uses the tree of the editor, which has it: the file parser of the index, the
  editor chips, the lint context (`WikilinkReading`: the index and the
  format), the export map and the rewrite after a move. No reader finds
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
  (`flowmark-lint-context.ts`); the rules `link/missing-wikilink-target`,
  `link/ambiguous-wikilink` and `link/relative-wikilink` live in pandoc-flowmark.
  The lint cache key includes those resolutions, so a rename elsewhere refreshes
  the diagnostics of the documents it affects.
- **YAML `aliases`** is parsed by `workspace-index/file-parser.ts`. A change to what the
  parser extracts must bump `PARSER_VERSION` in that file. A descriptor keeps
  the identity of its parser (`parsedWith`: the version, `zkn.idRE` and
  `zkn.linkFormat`); a cached descriptor of another parser is parsed again.
- **Exports:** each export that runs Pandoc writes `wikilinkExportMap`
  (`common/util/wikilink-export.ts`) through `withWikilinkMap`
  (`exporter/wikilink-map-file.ts`): the heading count of each input and, per
  raw target, the input and heading it resolves to. `PANDOC_WIKILINKS` names
  that file. The PDF recipe runs `filters/wikilinks.lua` of pandoc-config
  itself; a Pandoc profile (`makeExport`: LaTeX, Word, HTML, a script) runs
  `~/.pandoc/filters/wikilinks.lua` before each other filter. The filter
  turns each resolved link into a link to that heading and any other link into
  its label; it resolves nothing itself. A link to a document outside the
  export is its label. Proof: `test/export-document.spec.ts`.
- **Renderer imports:** `wikilink-resolution.ts` takes its path functions from
  `path-browserify`, so it also runs in a web view. Node `path` is an empty
  module in the renderer bundle. In Zettlr no window holds an index: editor
  and window code import `splitWikilinkTarget`
  from `packages/pandoc-editor/src/util/wikilink-target.ts` and ask for
  resolutions.
