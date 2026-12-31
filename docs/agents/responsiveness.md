# 9. Responsiveness contracts

The cost of a typed character, a caret move and a filesystem event must not
follow the length of the document or the size of the workspace (#132). These
rules keep that property. The measurement harness and the safe launch command
of an isolated instance are in the first comment of #132.

- **Decorations from syntax nodes** go through `incrementalNodeDecorations`
  (`packages/pandoc-editor/src/util/incremental-node-decorations.ts`). A
  transaction computes again only the top-level blocks that the parser made
  again and the ranges that the selection left or entered. `renderBlockWidgets`
  (`renderers/base-renderer.ts`) is built on it. The field has one rule for
  each cause of a change:
  - The tree changed. The Markdown parser keeps the node object of each
    top-level block that it did not parse again, so a block with the same
    node object has the same decorations. The field computes again the ranges
    between those blocks. The anonymous nodes that balance a long list of
    blocks are made again for each parse, so they are no blocks. The list of
    blocks of a tree is made once and lives as long as the tree.
  - A transaction changed a range whose decorations depend on more than their
    own nodes (the selection, a pending review change). The source names the
    ranges that changed (`changedReach`), not each such range, and the field
    computes them again, one position wider on each side, with the
    decorations that touch them.
  - A value from outside the document changed: a reference number, a
    citation reading, the resolution of a wikilink, a setting. The field
    keeps, beside the decorations, the keys of the values that each construct
    shows (`ShownValues`), also for a construct that has no widget because it
    waits for its value. The source gives the keys that changed
    (`changedValues`; a block renderer states both sides in
    `RendererOutsideValues`), and the field computes again only the
    constructs with such a key. The other decorations keep their objects. A
    widget of a construct that stays takes the new value into its element
    (`updateDOM`). A value without a key leaves stale widgets. The document,
    the tree and the selection are no such values.
  - The set of renderers changed, because the author switched one on or off.
    Only this and the creation of a state decorate the whole document.

  `decorate(state, from, to)` gives the decorations of the nodes that touch
  the range; the field keeps those that belong to it. A decoration that only
  meets a region at one end belongs to the block on that side; an empty
  decoration at such an end is what is left of a deleted block and belongs to
  the region (`inRegion`). A decoration that the field computes again and
  that is equal to the old one keeps the old object, so the element of a
  widget belongs to one widget object until another widget takes its place.
- **A widget holds no document position.** The field keeps a widget outside a
  changed block, so a stored position goes stale. A handler reads the position
  from `view.posAtDOM`. The `eq` of a widget compares what the widget shows.
  The widget decorations of `base-renderer.ts` have `Prec.high`, so a widget
  owns the whole source of its node and `view.posAtDOM` gives the start of
  that source. A replacement of lower precedence that starts at the same
  position (the hidden `$` code mark of an equation) is not drawn.
- **An inline widget states how it stays on its row.** The view puts an
  image of no width (`cm-widgetBuffer`) on each side of a widget, and a
  browser can end a row beside an image. A widget of `base-renderer.ts`
  therefore has the property `rowJoin` (`RowJoinedWidget`): `"box"` for one
  box that no row end divides (an inline equation, a wikilink chip), `"text"`
  for text with row ends of its own (a citation, a cluster of reference
  chips), `null` for a widget that fills its row (display math). The renderer
  puts a mark (`cm-row-join`) over a joined widget and the character that
  touches it on each side; no row ends in the mark, and a space is never in
  it. The mark is inclusive: a mark that is not inclusive does not hold a
  widget that starts or ends at its edge. A pill inside a widget with text
  around it goes into an element with `ATOMIC_INLINE_JOINT_CLASS`. A widget
  without `rowJoin` (an image, a task marker) is not joined. Proof:
  `e2e/inline-widget-line-breaks.spec.ts`.
- **The badges of a definition have room in the flow of its line.** The
  reference badges are an overlay (`render-reference-definitions.ts`). The
  layer puts an anchor, a widget without text, at the end of each line of a
  definition in the viewport. It gives the anchor the size of the badge
  groups of that line and puts the groups on it. An anchor without room after
  the text goes to a row of its own, so no badge covers text. A badge group
  takes at most the width of its line: a group that does not fit after
  another starts a new row on the anchor, and a long key breaks in its
  badge. A widget that replaces the line of a definition (the header of a fenced div) puts
  `referenceBadgeAnchor(view)` in its DOM and calls
  `referenceBadgeAnchorsRemoved(dom)` in its `destroy`; the layer uses that
  anchor. A line whose end another renderer replaced has no anchor: its
  badges are after the end of the line, kept inside the layer, so they add no
  horizontal scroll. Proof: `e2e/titled-fenced-divs.spec.ts`,
  `test/editor-reference-badges.spec.ts`.
- **An equal value causes no transaction.** `showDocumentReferences`,
  `showWikilinkResolutions`, `setCompletionDatabase`, the collaboration session
  store and `switchedRenderers` (`packages/pandoc-editor/src/renderers/index.ts`)
  dispatch or reconfigure only
  for a changed value. A `Compartment.reconfigure` makes the view draw its
  content again. `configField` keeps its object for a configuration update
  with equal values.
- **A change of one collaboration session costs work for its document only.**
  The window store (`pinia/document-collaboration-store.ts`) holds each
  session as the object that the main process sent: the map of sessions is
  shallow (`shallowReactive`), each session is raw (`markRaw`), and a new
  state replaces the session through `setSession`. No code changes a stored
  session in place, and no watcher is deep. A value that the store derives
  from a session (the cards, the review rows) is made one time for one
  session object. A session whose annotation set is equal to the shown one
  keeps the shown `annotations` object, so the editor watches that object by
  identity. The Annotations view reads the workspace state again only when
  its list of paths has a new member or lost one (#126). Proof:
  `test/annotations-sidebar.spec.ts`,
  `test/annotations-panel-animation.spec.ts`.
- **A text edit sends no collaboration message.** The windows have each
  edit through the update protocol. The main process sends a session when a
  record changes, or when an edit ends a record. The session has no text: it
  names the document version (`documentVersion`) that its positions are in,
  with the line of each record for a window without the document. An editor
  moves the records through the changes since that version
  (`changesSinceVersion` in `plugins/document-version.ts`); a session of a
  version that the editor has not got yet waits for it. A list of a window
  reads the places of the records from the editor that shows the document
  (`plugins/shown-documents.ts`). A command on a record names the version
  that the window has, or carries the unconfirmed edits of its editor. No
  code compares or hashes the text of the document for this (#243). Proof:
  `test/editor-review-ready.spec.ts`,
  `test/document-annotation-ipc.spec.ts`.
- **A review with many chunks costs work for the chunks that change.**
  The review field (`plugins/review-chunks.ts`) keeps each chunk in a
  range set by its extent with its decorations. A typed character maps the
  chunks that it touches and moves the others; a broadcast of the
  installed review is the effect `reviewChunksBroadcast`, not a
  reconfigure, and a suggestion that it does not change keeps its
  decorations and its control. The field states what a transaction changed
  (`delta`, and `changed` of `PreviewSuppression`); the chunk controls and
  `incrementalNodeDecorations` (`changedReach`) compute only that again. A
  new consumer of the review state reads the delta; it does not walk
  `getReviewChunks` for each transaction. The provider still maps each
  suggestion for each pushed update. Proof:
  `test/editor-review-edits.spec.ts`, `test/editor-review-diff.spec.ts`.
- **The editor takes one new width for one slide of a side pane.** A side
  pane of the main window slides for 180 ms. `paneSlide`
  (`win-main/util/pane-slide.ts`) gives the panes their final sizes in one
  step and plays the slide as an animation of `flex-grow` from the old sizes.
  For the time of the slide the frame of the editor (`.editor-frame`) has
  the width of the end state and is anchored to the side that does not move,
  so the document wraps one time. On an open, the part of the editor pane
  that the side pane did not reach yet is empty; on a close, the editor pane
  clips its frame. A new pane that
  slides beside the editor goes through `paneSlide`; no CSS transition
  changes the width of the editor. Proof: `e2e/pane-slide.spec.ts`.
- **A pane has one editor view.** `EditorPane.vue` mounts one
  `MainEditor.vue`, which registers its listeners once. A `MarkdownEditor`
  (`markdown-editor/index.ts`) is one open document of the pane: its state
  with the undo history, the selection, the folds, the review and the
  annotations, and the scroll position. `show` puts that state into the view
  of the pane (`EditorView.setState`), `hide` takes it out. This is the
  structure of upstream Zettlr and of Visual Studio Code (one editor of a
  group, one text model for each document). Code that works on a document
  takes an `EditorDocument` (`plugins/editor-document.ts`), which has the
  state and `dispatch` also while the document is hidden; only code that
  needs the DOM takes the view.
- **A hidden document takes the edits of others and no workspace
  transaction.** `DocumentConnection` (`plugins/remote-doc.ts`) pulls the
  updates of the document authority into the state, shown or hidden. The
  workspace state, the citation data and the completion databases arrive
  when the document is shown. Proof: `test/editor-tab-persistence.spec.ts`,
  `e2e/fast-tab-switch.spec.ts`.
- **Editor code reads the text of its own range.** The functions that make
  AST nodes take a `MarkdownSource`; an editor gives its document
  (`sourceOf(state)`), and each node reads its own range. No widget turns the
  document into a string, and a widget measures only in
  `view.requestMeasure`.
- **No part of the editor reads the whole document for the outline, the counts
  or the spelling.** The language server reads them
  ([§32](language-server.md)). The status bar and the sidebar show the last
  answer, which the state of the editor holds.
- **The status bar reads facts that the editor holds.** The counts of the
  diagnostics change when a linter sets its diagnostics
  (`diagnosticCountsField`), not when the caret moves.
- **A code language loads with its first code block.** The languages of
  `parser/markdown-parser.ts` are `LanguageDescription`s with a `load`
  function, except those that the parser of the document itself uses.
- **Citations are drawn again when the citation database changed.**
  `render-citations.ts` counts those changes (`citationDatabaseChanged`); a
  citation widget carries the count it was drawn at, and `syncCitationData`
  draws the citations of an editor again when the count moved. The identity of
  the `metadata` configuration object is not a signal: it changes with each
  configuration update.
- **No request makes a window wait for the main process.** The bridge of a
  window has no `sendSync`; a request is `window.ipc.invoke`. A window reads
  its settings from a copy that the preload script keeps
  (`source/common/modules/preload/config-replica.ts`): `windowRegister` waits
  for the first copy, each `config-provider` update brings the next one, and
  a setting that the window writes shows at once. Electron delivers the
  answer of an `invoke` and a message of `webContents.send` in no fixed order,
  so each copy of the configuration has a revision, and the window shows its
  own write until the revision with it arrives. `window.config.set` rejects
  and `window.config.submit` answers with the reason when the main process
  refuses the value; the window then shows the old value again. A renderer of
  Markdown asks for its citations first and converts then (`md2html`,
  `citationsOf` in `source/common/util/rendered-citations.ts`).
- **The events of the index are batches.** The index collects the events of
  50 ms. The providers of its process get them in one array, and each window
  gets one notification with the folders that changed
  ([§31](workspace-service.md)). A consumer does its work once for each batch
  and broadcasts only a changed value.
- **A window holds what it shows.** The descriptors of all files are in the
  index only. A window reads the folders that it shows, and asks the index
  for the answer to a question about all files
  ([§24](missing-workspace.md)).
- **A file that the watcher reported as changed is read again.** chokidar
  reports one `change` of a path in 50 ms and drops the others
  (`FSWatcher._emit`), so a second write of a file in that time has no event
  of its own. The index reads the modification time of each changed file
  100 ms after the change (`recheckAfterChangeWindow`) and handles a file
  that has another modification time as a new change. A failed workspace
  edit writes a file and writes its old text back at once. Proof:
  `test/fsal-watcher-events.spec.ts`.
- **One parse of one document version in a process.** `markdownToAST`
  (`markdown-utils/index.ts`) keeps the ASTs of the texts it parsed last. The
  AST is shared: a reader must not change it. The cache key holds the link
  format. Editor code passes the tree that the editor has
  (`markdownToAST(text, tree)`).
- **Pandoc reads one citation candidate once.**
  `source/workspace-service/references/pandoc-citations.ts` keeps the reading of each candidate source;
  an edit that changes no citation starts no Pandoc process.
- **One probe of an external tool in a session** (`probeTool`, [§25](external-tools.md);
  `flowmarkToolPython`).
- **Background work does not wait for a pause in the editor.** It has the
  lowest priority of the one queue for external programs
  (`source/workspace-service/process-queue.ts`), which leaves half of the
  processors free, and it ends when no one needs its result. What the author
  waits for goes first. New background work that starts processes is a task
  of this queue. Proof: `test/document-lint-requests.spec.ts`.
- **One load of a citation database.** `Citations` shares the load that
  runs for a database path between concurrent requests.
- **`@codemirror/collab` is patched**
  (`patches/@codemirror%2Fcollab@6.1.1.patch`): a local update holds no
  transaction. Without the patch the `origin` of each unconfirmed update keeps
  one transaction and two editor states alive for each typed character. A
  version update of the package must keep the patch until the package has the
  change.
