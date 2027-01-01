# Shared Markdown editor

`packages/pandoc-editor` owns the reusable CodeMirror presentation and Pandoc parser.
Both Zettlr and math-flashcards consume its `markdownEditor` factory. The package
imports no application modules. The factory requires a host (`EditorHost`,
`packages/pandoc-editor/src/host.ts`), and each service of it is required: texts and
failures (`ui`), context menus (`menus.show`) and mathematics (`math`). The host of
Zettlr is `source/common/modules/markdown-editor/zettlr-host.ts`. An editor without a
host, or with two, raises an error. Proof: `test/host-services.spec.ts`. The
factory also requires the settings of the editor and its view mode, and one field of
the package (`renderingField`) holds the rendering configuration that comes from them.
Zettlr gives the ranges that must remain source text, and adds the renderers that are
not in the package through `hostRenderers`. See `packages/pandoc-editor/README.md`.

A fenced div that the author did not close goes to the end of its
container, as Pandoc reads it. It is a state of the document: its source
stays visible, Flowmark reports it (`pandoc/unclosed-fenced-div`), and the
renderer records no application error for it (`divIsUnclosed`,
`packages/pandoc-editor/src/util/pandoc-div-model.ts`). Proof:
`test/editor-pandoc-div-widget.spec.ts`.

A renderer asks `rangeInPreviewSuppression` whether a node shows its source, and
`previewSuppressionChanged(update)` whether that can have changed. Neither
reads `state.selection`: while a press of the pointer makes the selection, the
nodes under it stay drawn, and the release shows their source
(`revealingSelection`, `util/revealing-selection.ts`). A node that turned into
its source in the middle of a drag moves the text that the author selects.
Page Up and Page Down leave it as it was too, until the next act of the author
in the text: who turns pages reads, and the caret comes along to wherever the
page ends, so a formula, a figure or a panel that opened there would move the
text at each page. In Vim the text stays as it is under such a caret. The live
pane of a TikZ figure opens for the block that shows its source
(`activeTikzBlock`), not for the block that has the caret. Proof:
`test/editor-paging-keeps-layout.spec.ts`.
A display equation that shows its source is also drawn below it
(`equationPreviewField`, `renderers/render-math.ts`), after the frame of the
key, so that no key waits for MathJax. Proof:
`test/editor-math-widget.spec.ts`.
The page keys of the Vim and Emacs input modes are bound to the same commands
(`plugins/vim-mode.ts`, `plugins/emacs-mode.ts`), because those packages bring
commands of their own that say nothing of a page.

A click on a rendered widget shows its source and puts the caret into it, as a
click in text does: at the character that is now under the pointer, or at the
closest one of the source. It selects nothing, so the next key adds a
character and deletes none. The three ways there are in
`renderers/reveal-rendered-source.ts`: `placeCursorInRenderedSource` (the
listener `clickToEdit` calls it), `placeCursorFromRenderedPoint` and
`placeCursorAt`. A Shift-click keeps the anchor of the selection and moves the
head over the source of the widget, as in text; a Shift-click on a task
checkbox does not toggle the task. A new widget that handles a click calls one
of these functions on the `mousedown` of the primary button, not on `click`:
the default mousedown puts the caret at the edge of the widget, the renderer
then shows the source, and the click of a button that a person holds arrives at
that source text (#131). A press on the scroll bar of a widget that is wider
than the text scrolls the widget (`isOnScrollbar`) and leaves its source closed
(#352). CodeMirror leaves every event on a block widget to the widget, also one
on empty room in it, so that room must answer too. A block that is larger than
what it shows listens on its outer element, as a TikZ figure does, and its
controls stop their own presses there. The room around a table, where its
handles stand, is the exception of `TableWidget.ignoreEvent`: CodeMirror puts
the caret before or after the table, as for a press to the right of it. Proof:
`e2e/press-beside-block.spec.ts`, `e2e/shift-click-widgets.spec.ts`,
`e2e/math-click-to-edit.spec.ts`, `test/editor-tikz-widget.spec.ts`.

**A jump puts the caret at its target and selects nothing**, because the next
letter replaces a selected text. `jumpTo` (`plugins/jump.ts`) is the only way
there: the definition of a reference, a footnote and the arrow beside it, a
heading, a problem, a result of the workspace search. The target has the color
of a search match for a moment, as in "Go to Definition" of Visual Studio Code;
Vim puts the cursor at the start of the target too. "Find next" in the document
selects its match, as in both CodeMirror and Visual Studio Code. Proof:
`test/editor-jump.spec.ts`.

**A jump is remembered, and "Go back" returns to the place that it left**, as in
the jump list of Vim: a jump of `jumpTo`, "Go to line" (`goToLine`), the
outline, a step to a match, the matching bracket, and the start or end of the
document. A command that takes the author to another place annotates its
transaction with `jumps`; `dispatchTransactions` then gives the place to the
history of the pane. The history is one list for each pane, in the main process
(`TabManager`), of at most 100 places, with one entry for places on the same
line. Its places move with the text: the editor keeps a mark for each
(`plugins/place-marks.ts`), and the location names the mark. A place in another
document gets the mark when the editor hides that document. A step without an
entry changes nothing. Proof: `test/tab-manager-history.spec.ts`,
`test/editor-jump.spec.ts`, `test/documents-provider-navigation.spec.ts`,
`e2e/go-back-to-place.spec.ts`.

**Up and Down stop at each line of the text**, as in Vim. CodeMirror moves by
height, and a rendered formula, figure or fence has one place there for all
lines of its source, so the caret would pass lines of it.
`moveToPassedLine` (`commands/line-moves.ts`) takes it to the next line, and
the part shows its source. A folded line is passed. In a table the commands of
`table-editor/commands/caret.ts` take the caret to a cell.

**An undo takes back one step of the author**, with the steps of Visual Studio
Code. `undoHistory()` (`markdown-editor/util/undo-history.ts`) is the
`history()` of CodeMirror with that rule in `joinToEvent`: a word that is typed
is a step, and so are a run of deletions in one direction and each deletion of
a word. The history has at least 1000 steps, the `undolevels` of Vim. Each
editor of the application uses `undoHistory()`, not `history()`. An undo or a
redo of a place that is out of view shows that place in the middle and marks
its lines until the next act of the author (`plugins/reveal-undone-change.ts`).
Proof: `test/editor-undo-steps.spec.ts`.

**Every entry of the completion list with fields is inserted by `insertSnippet`**
(`autocomplete/snippets.ts`), in the snippet syntax of VS Code. A list with a way
of its own wrote `$0` into the formula, because that syntax and the one of
CodeMirror are not the same. A TeX text becomes such a snippet through
`texSnippet`, since its backslashes are TeX. After `\begin{` the list holds only
environments (`wordSource` in `autocomplete/completion-focus.ts`), and an
environment takes the closing brace that stands there; if it has an `\end`, both
names change, as in TeXstudio. Whether the author writes a formula, closed or not
closed yet, is answered by `isFormulaPosition` (`util/construct-at.ts`) for all
lists. Proof: `test/completion-inserts.spec.ts` takes every entry at each kind of
place.

**In a table, Tab and Enter move to the next cell.** A completion list that
opened by itself does not take them there: the list takes a key only after the
author asked for it, moved into it with an arrow key, or typed the character
that starts a citation or a command (`autocomplete/completion-focus.ts`; the
`selectionMode: whenTriggerCharacter` of Visual Studio Code). A list that takes
no key shows no selected row. A key binding that accepts or moves in a
completion calls `acceptFocusedCompletion`, `moveInCompletions` or
`askForCompletions`. Escape stays in the table too, so the Tab after it moves to
the next cell. Proof: `test/editor-table-completion-keys.spec.ts`.

**A table that is being typed shows its source** until the caret leaves it
(`typedTable` in `table-editor/widget.ts`), so the second row does not turn into
cells under the caret. A caret of the document beside a cell of a rendered table
goes into that cell, and a command that rewrites a table puts it back in its cell
(`caretInCell`, `dispatchWithCaretInCell`). Proof:
`test/editor-table-typing.spec.ts`.

**The editor of a table cell keeps only the keys that act on its text.** The
document runs every other key, as the document of a ProseMirror editor does for a
CodeMirror editor inside it. `tableEditorKeymap` lists the commands of the text;
an arrow key at the edge of a cell goes to the next cell or out of the table, and
a command on whole lines does nothing, as a line is a row of the table. Each
selection goes both ways between the two editors
(`table-editor/util/data-exchange.ts`), so a command of the document starts at
the caret of the cell. Give a new command to `mainEditorKeybindings`, and to
`commandsOfCell` only when it edits or moves in the text. Proof:
`test/editor-table-cell-keys.spec.ts`.

**The document and its cells have one Vim.** In Vim a row of a table is a line
of the text like all others, so the keys after a jump into a cell are commands on
that text (#315). The facet `documentKeys` (`util/document-keys.ts`) says whether
the keys are commands now. While they are, the document keeps the keyboard and the
caret that the cell shows is that of the document; in Insert mode the cell has the
keyboard and offers each key to the document's Vim first. `plugins/vim-cells.ts`
connects the two, and changes only the motions that would rest on something a
drawn table does not show: a delimiter, the spaces beside it, the row of dashes.
The cells that a selection of Vim covers are marked, and those of its two ends
show the text that it takes. A command that changes the rows leaves the table
drawn, and `caretOfCommand` puts its caret into a cell.
Do not give a cell a Vim of its own: its registers, marks and repeat would not be
those of the document. Proof: `test/editor-vim-tables.spec.ts`, with the texts that
Vim 9.1 writes for the same keys, and `e2e/vim-keys.spec.ts`.

**The editor of a cell writes in its own cell only.** It keeps the range of its
cell through the changes inside it. A change from elsewhere that reaches over an
edge of that range (an undone row, a reload, another pane) closes it
(`leavesCell`), and `updateRow` keeps an editor only while nothing but whitespace
is between its range and the delimiters of the cell. The cell that holds the
caret then gets a new editor before the next key comes. Do not repair a range
that such a change moved. While the table is out of view and the cell has no
editor, `writtenInCell` keeps what the author writes in the cell.

**The bracket that the editor inserts is a guess**
(`insertedBrackets()` in `plugins/inserted-brackets.ts`, around `closeBrackets`
of CodeMirror). It is remembered until the caret leaves the pair, on whatever
line, and what the author then types takes its place: the same bracket, the other
bracket of a half-open interval, or what follows `\right`. `\[`, `\(` and `\{`
close with `\]`, `\)` and `\}`. Use `insertedBrackets()`, not `closeBrackets()`.
Proof: `test/editor-inserted-brackets.spec.ts`.

**The search of a document** is `documentSearch()`
(`source/common/modules/markdown-editor/search-panel.ts`), for the main
editor and for each code editor of the settings and the assets. It is
`@codemirror/search` with a panel that also answers: the number of matches and
the position of the selected one, "No results", and the number of replaced
places. CodeMirror's own panel says none of this and the package does not export
it. The field reads the whole text when the query changes, and only the
changed lines after an edit, because an author can type with the panel open. A
match out of view comes to the middle of the editor, as in VS Code. Do not add
`search()` to an editor directly. Proof: `test/document-search.spec.ts`.

**The marks of the workspace search** (`plugins/workspace-search-matches.ts`)
come from the expression and the text of the editor, as in Visual Studio Code
(`FileMatch.bindModel`). The positions in the results belong to the text that
the search read. A mark at a position from outside the editor can be past the
end of the document, and then CodeMirror refuses every later change: the
letters show on the screen and are not in the text. Proof:
`test/workspace-search-matches.spec.ts`.

**A Mod-click follows the link under the pointer** (`plugins/click-listeners.ts`),
in the text, in a drawn table cell and in the editor of a cell. The editor of
the document follows it in all three, because only that one can open a wikilink
or a tag. Proof: `e2e/follow-link-key.spec.ts`.

**Decorations from syntax nodes** go through `incrementalNodeDecorations`
(`packages/pandoc-editor/src/util/incremental-node-decorations.ts`). A
transaction computes again only the blocks that the parser made again and the
ranges that the selection left or entered. `renderBlockWidgets`
(`renderers/base-renderer.ts`) is built on it. The field has one rule for
each cause of a change:

- The tree changed. The Markdown parser keeps the node object of each block
  that it did not parse again, also of one in a fenced div, a list or a quote,
  so a block with the same node object has the same decorations. The field
  computes again the ranges between those blocks. What a renderer draws for a
  node may therefore depend on the kinds of the containers around it, which
  the parser compares before it keeps a block, and not on their text. The one
  container that it does not compare is a fenced div: a block stays the same
  object when a fence puts it into a div or takes it out, so no drawing of a
  block may depend on the divs around it. What a div shows on its blocks comes
  from the wrappers of the div (`render-pandoc-div-span.ts`). The anonymous nodes that balance a long list of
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

**A code language loads with its first code block.** The languages of
`parser/markdown-parser.ts` are `LanguageDescription`s with a `load` function,
except those that the parser of the document itself uses.

**The syntax tree can end before the document does.** The parser works for
a set time after a change and goes on in the background, so on a machine
under load the tree of a state is shorter than its text, and the rest
arrives in a later update that changes no text. A decoration that is made
from the tree follows the tree:

- A view plugin or a layer that reads `syntaxTree` or
  `visitVisibleSyntaxNodes` has `syntaxTreeChanged(update)`
  (`packages/pandoc-editor/src/util/visible-syntax-nodes.ts`) in the
  condition of its update, beside `docChanged` and `viewportChanged`.
  Without it the decorations of the shorter tree stay until the next
  keystroke.
- A state field that keeps decorations per block leaves the text after
  `tree.length` as it is; it is not known yet, and it is not changed
  (`incrementalNodeDecorations`). A field that takes it as changed removes
  each widget below a typed character and makes it again.
- That field also keeps the blocks that it knew after `tree.length`,
  mapped through the change (`blocksAfterShortTree`). The tree that
  reaches the end reuses those blocks of the earlier full tree; a field
  that knows only the blocks of the short tree decorates the whole rest
  of the document again. A known block that the change touches, or that
  a region of the transaction meets, is left out: the field could not
  decorate it, so the later tree decorates it.

- Nothing in a transaction makes the tree longer. Editor code imports the
  language functions from `packages/pandoc-editor/src/language.ts`, which
  has no `ensureSyntaxTree` and no `forceParsing`, because these parse to
  the end of the document while the author waits for the key. A value of
  the whole document comes from the language server
  (`docs/agents/language-server.md`). Only the commands that the author
  starts (`source/common/modules/markdown-editor/commands`) import
  `@codemirror/language`; the bundle of a window refuses it elsewhere in
  the editor (`webpack.renderer.config.js`).

Proof: `test/editor-incremental-rendering.spec.ts`. `withParserTimePassed`
of `test/parser-clock.ts` sets the clock of the parser, so the parser stops after one
step; "... when the parser is behind after each edit" compares an edited
editor with a new one for each renderer of the production set, and a new
renderer is covered by it.

**What the editor closes itself, because CodeMirror does not.**

- A reload of a document (`loadDocument` with a document already loaded)
  closes the list of completions and each hover before it replaces the
  state. `setState` keeps a measurement that a plugin of the old state asked
  for, and that measurement places a tooltip of the old text in the new
  text ("Invalid position").
- `closeHoverOutsideEditor` (`tooltips/close-hover-outside-editor.ts`) closes
  a hover that opens while the pointer is not over the editor. The content
  of a hover can arrive after the pointer left; CodeMirror drops a waiting
  hover when the pointer moves away inside the editor and not when it
  leaves the editor. A tooltip is inside the element of the editor; a
  tooltip parent outside it would need a place in this plugin. Proof:
  `test/editor-hover-outside.spec.ts`.
- A `requestMeasure` read that uses a position of the state of its request
  measures nothing when the document of the view is another document.
  CodeMirror replaces a waiting request only with a request of the same
  key, so a request of a line that a later change removed or shortened is
  read against the new text ("Invalid position 74 in document of length
  73", #239). `plugins/visual-indent.ts` has such a read: it measures the
  left edge of the text after the list, quote or whitespace mark of a line,
  and indents the wrapped lines to it (`text-indent` of minus the width,
  `padding-left` of the width, less the 6 px left padding of `.cm-line`).
  It shows each tab as spaces, because the width of a tab changes with the
  indent and would make the line jump. Proof:
  `test/editor-visual-indent-measure.spec.ts`.

**What a widget shows and where it stands.**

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
  chips), `"row"` for a widget that fills its row (display math, a figure, a
  rule). A block element in such a widget breaks the row, and each of the two
  images then has an empty row, above and below the widget; `"row"` makes the
  widget one inline box as wide as the row. The renderer
  puts a mark (`cm-row-join`) over a joined widget and the character that
  touches it on each side; no row ends in the mark, and a space is never in
  it. The mark is inclusive: a mark that is not inclusive does not hold a
  widget that starts or ends at its edge. A pill inside a widget with text
  around it goes into an element with `ATOMIC_INLINE_JOINT_CLASS`. A widget
  without `rowJoin` (an image, a task marker) is not joined. Proof:
  `e2e/inline-widget-line-breaks.spec.ts`.
- **A picture follows its file.** Everything that shows an image file of a
  document (the image widget, the images of a raw LaTeX figure, the previews
  on hover) goes through `util/image-files.ts`. The provider `image-files` of
  the main process watches the folder of each file that is shown, once for
  all windows, and gives its version (time and size), which is the query of
  the address of the image, as Obsidian does it: a changed file has a new
  address, so no cache answers with the old picture. A file that does not
  exist is not asked for, and the picture shows when the file comes. A new
  place that shows an image file uses `showImageFile` or `showPreviewHtml`
  and sets no `src` itself. Proof: `e2e/image-file-changed.spec.ts`,
  `e2e/preview-image-paths.spec.ts`.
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
- **What a widget waits for comes to it through the state.** CodeMirror places
  the drawn caret and selection after a transaction that changed the drawing.
  It cannot see that a widget replaced the text in its own element: the caret
  then stays at the place that it had beside the raw text. An inline widget
  whose answer comes later (a citation) therefore gives the answer to a state
  field, and the transaction draws the widget again. A block widget fills its
  own rows, so its answer changes only heights: it calls
  `view.requestMeasure()` after it changed its element.
- **A widget that depends on more than its own source says so.**
  `RendererOutsideValues` of `renderBlockWidgets` and
  `incrementalNodeDecorations` names the values that a construct shows
  (`shownBy`) and those that a transaction changed (`changed`). The field then
  draws again exactly the constructs that show a changed value. A formula with
  a command of the document is such a construct. A renderer that instead
  draws everything again on such a change makes an edit cost the length of
  the document.
- **A widget measures only in `view.requestMeasure`.**

**The editor takes one new width for one slide of a side pane.** A side pane of
the main window slides for 180 ms. `paneSlide` (`win-main/util/pane-slide.ts`)
gives the panes their final sizes in one step and plays the slide as an
animation of `flex-grow` from the old sizes. For the time of the slide the
frame of the editor (`.editor-frame`) has the width of the end state and is
anchored to the side that does not move, so the document wraps one time. On an
open, the part of the editor pane that the side pane did not reach yet is
empty; on a close, the editor pane clips its frame. A new pane that slides
beside the editor goes through `paneSlide`; no CSS transition changes the width
of the editor. Proof: `e2e/pane-slide.spec.ts`.

**A review in the editor.** The review field (`plugins/review-chunks.ts`)
keeps each chunk in a range set by its extent, with its decorations, so a
transaction maps the chunks. A broadcast of the installed review is the
effect `reviewChunksBroadcast`, and a suggestion that it does not change
keeps its decorations and its control. The field states what a transaction
changed (`delta`, and `changed` of `PreviewSuppression`), and the chunk
controls and `incrementalNodeDecorations` (`changedReach`) read that. Proof:
`test/editor-review-edits.spec.ts`, `test/editor-review-diff.spec.ts`.

**`@codemirror/autocomplete` is patched**
(`patches/@codemirror%2Fautocomplete@6.20.3.patch`): the template of a snippet
may have escaped braces in a numbered field, and a field behind three or more
escaped braces starts at its place. Without the patch the caret ends one character
behind the last field of a snippet such as `\frac{…}{…}$0`, which in `$…$` is
outside the formula. A version update of the package must keep the patch until the
package has the change.

**`@codemirror/state` is patched** (`patches/@codemirror%2Fstate@6.7.6.patch`) in
two places. A change set finds the change at a position by a binary search
(`ChangeDesc.sectionAt`), and the filter of an update of a range set takes a
list of ranges (`filterRanges`). Without them, the decorations that are mapped
over a transaction with many changes walk all of its changes for each
decoration, so a replacement of all matches costs matches times decorations
(#363). And the comparison of two range sets passes over the chunks that both
have (`shareUntouchedPoints`). A version update of the package must keep the
patch until the package has the changes. Proof:
`test/changes-at-many-places.spec.ts`.

**`@codemirror/collab` is patched** (`patches/@codemirror%2Fcollab@6.1.1.patch`): a local update holds no
transaction. Without the patch the `origin` of each unconfirmed update keeps
one transaction and two editor states alive for each typed character. A
version update of the package must keep the patch until the package has the
change.

**`@lezer/common` is patched** (`patches/@lezer%2Fcommon@1.5.7.patch`): a
mixed-language parse that is stopped during its base parse names the end of what
the base parse takes over from the tree before (`parsedPos`), not 0. Without the
patch the tree that it leaves has no nested language that a later parse can take
over, and the next key looks for the languages from the start of the document.
A version update of the package must keep the patch until the package has the
change.

**`@codemirror/commands` is patched**
(`patches/@codemirror%2Fcommands@6.11.1.patch`): the option `continuesEvent` of
`history()` joins a change to the event before it, however much time has passed.
One undo of Vim takes back all that was typed in Insert mode together with the
command that started it, and the package only joins edits that follow each other
within half a second. `plugins/vim-undo-steps.ts` decides the steps through the
facet `undoStep`. A version update of the package must keep the patch until the
package has such an option.

**`@lezer/highlight` is patched** (`patches/@lezer%2Fhighlight@1.2.5.patch`):
the highlighter goes into the groups of blocks that the tree keeps
(`IterMode.IncludeAnonymous`) and passes over a group outside of its range.
Without the patch each call walks every top-level block before the visible
ones. A version update of the package must keep the patch until the package
has the change.

**`@replit/codemirror-vim-core` is patched**
(`patches/@replit%2Fcodemirror-vim-core@0.1.0.patch`): words, paragraphs and the
text that an operator takes follow Vim. Without the patch "change word" on an
empty line deletes the first word of the next paragraph (#314), because the
package looks for a word beyond the line and lets an operator act where the motion
failed. `Vim.defineMotion` returns the motion that it replaces, which
`plugins/vim-cells.ts` calls. Proof: `test/editor-vim-words.spec.ts`, with the
texts that Vim 9.1 writes. A version update of the package must keep the patch
until the package has the change.

**A command that rewrites text reads the syntax tree.** An author who changes the case or the quotes of a paragraph means its words. A
letter of a formula, of a citation key, of a label or of an address names
something, so another letter there breaks the document without a word (#300).
Patterns on the source cannot tell the two apart. So each entry of the menu
Transform gets the selection from `proseText`
(`commands/transforms/prose-text.ts`), which reads the syntax tree and puts a
sign in the place of each character that is not prose. The places stay those of
the document, and a transformation gives edits of the prose only
(`transformSelectedText`). A new command that rewrites selected text does the
same. A new node of the parser that is not prose joins `util/not-prose.ts`, which
completion and the transformations share. Proof:
`test/transform-selected-text.spec.ts`.

**A command that formats text reads the syntax tree too.** Marks that are put
around the bare selection are often no formatting: Pandoc reads `**` only beside
a letter and within one block, and four marks inside a word are text (#305).
`toggleInlineMarkup` (`commands/inline-markup.ts`) finds the words, the objects
and the marks that are there, and acts as a word processor does (LibreOffice
Writer is the reference). A new kind of formatting is one more `InlineMarkup`,
with no code of its own. Proof: `test/toggle-inline-markup.spec.ts`.
