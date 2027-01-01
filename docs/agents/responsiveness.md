# 9. Responsiveness contracts

**Typing and moving through a text respond as in Vim with the same file on
the same screen, whatever the size of the file.** Nothing that the
application adds stands between a key and its letter, or between a movement
of the page and its text. The text is painted first. Parsing, decorations,
completion, checks, previews and the save follow it, and they give way to the
next key, also in a fast burst of keys. A formula or a figure can appear a
moment after its text. It never holds up a key or the text, and it appears
sooner than after a new compile of the same content in Overleaf (`latexmk`) or
Gummi.

- *Reason.* The author writes hundreds of pages of mathematics in a month in
  this application. An editor that makes the hands wait is not usable for
  that, whatever else it does.

**The reference decides what is fast enough, and the reference is measured
first.** A measurement of this application has a verdict only beside the
reference tool with the same file, screen, machine and pace. Without that
measurement the verdict is unknown: neither good nor bad. No test, script,
document or issue gets a limit in milliseconds from the agent that writes it.

- *Reason.* An agent that sets its own limit writes the test and the answer
  key together, and passes its own work.
- A limit of that kind that is in the repository already is marked "not
  compared with a reference". It stays with its measured values, because it
  can be right, until the reference tool is measured. A time-out that only
  stops a test that hangs is no such limit.

The structure below serves that requirement. The property follows
from the place where work is done and from the owner of each value (#132).
Each rule below states one part of that structure, with its reason, the
mature implementation that it follows, and the named parts of the code that
hold it. A change that breaks a rule has to remove one of those parts.

A slow spot is a question about this structure: which rule does the work
break, and who should own the value? A timer, a batch, a comparison before a
dispatch or one more cache at the slow spot leaves the work where it is.

## 1. Process

**The main process and the thread of a window do no work whose amount
follows the size of a document or of the workspace.** The workspace service
does that work ([§31](workspace-service.md)), and a window reaches it through
its own port.

- *Reason.* The main process passes each key to its window, and the thread of
  a window handles the key and paints. While one of them computes, the author
  waits.
- *Follows.* The process model of Visual Studio Code (extension host, shared
  process, message ports), and the performance guide of Electron (#260).
- *Held by.*
  - `webpack.main.config.js` refuses the Markdown parser and each module of
    `source/workspace-service` in the bundle of the main process
    (`scripts/refuse-module.js`), so the build fails.
  - The bridge of a window has no synchronous channel: a request is
    `window.ipc.invoke`. A window reads its settings from the copy that its
    preload script keeps ([§22](application-data-files.md)).

## 2. Workspace state

**A value that comes from the texts or the files of the workspace is the
answer to a request about one document, one range or one folder.** The
workspace service computes it from the values that it keeps for each file. The
request can be cancelled. When a change makes an answer wrong, the
service tells the windows that something changed, and a window asks again for
what it shows. No window holds the state of the whole workspace.

- *Reason.* A copy of the workspace in each window has to be sent, compared
  and stored for each change, in each window, whatever the window shows.
- *Follows.* The Language Server Protocol (pull requests, `$/cancelRequest`,
  the refresh requests) and the Markdown language server of Visual Studio Code
  (#261).
- *Held by.*
  - The language server and its owners `WorkspaceLinks`, `WorkspaceReferences`
    and `WorkspaceTags` ([§32](language-server.md)).
  - `pinia/workspace-store.ts` gives a component the children of a folder, a
    descriptor, or the paths that match a question. It has no map of all
    descriptors ([§24](missing-workspace.md)).
  - The events of the service carry names and paths, no descriptors
    (`source/types/workspace-service/contract.ts`).
  - The launcher asks the service for the files that match the typed text
    (`find-files`, `source/common/util/file-search.ts`) at each letter, and
    gets the best of them with their count. It opens before any answer, so
    the letters go into its field, and Enter waits for the answer to the text
    that is typed. No window has a list of all files, ranks one or draws one.
    The service finds every file that matches, for the count, and scores only
    those that can be among the shown ones: the score of every path took as
    long as a typed letter, and the service answers the editor too.
    This follows Quick Open of Visual Studio Code (#271). *Proof.*
    `test/go-to-file.spec.ts`, `test/command-launcher.spec.ts`.
  - The search for references and "Browse document blocks" ask the language
    server in the same way (`zettlr/searchDefinitions`,
    `launcher/typed-search.ts`): the server has the labels and the text of all
    blocks, and prepares them for the search once for each state of the
    documents (`ReferenceTable.searchDefinitions`). The window gets the best
    matches with their count (#317). *Proof.* `test/language-server.spec.ts`,
    `test/reference-search-overlay.spec.ts`.

## 3. Editor transactions

**A transaction works on the changed ranges and the viewport, with the
syntax tree that exists.** A value of the whole document (the outline, the
counts, the spelling, the links, the references) comes from the language
server; the state of the editor holds the last answer. **The work of a key
does not grow with the number of blocks of the document**: a list of all
top-level blocks is as much a walk of the document as its text is, also when
each block costs little.

- *Reason.* A transaction runs between the key and the character on the
  screen.
- *Follows.* The contracts of CodeMirror for its parser (`syntaxTree` can end
  before the document; parsing goes on in the background) and for decorations
  (`RangeSet.map`, `visibleRanges`) (#262), and the block parser of
  `@lezer/markdown`, which reads forward line by line (#266) and takes whole
  groups of blocks from the tree before the edit (1.8.1, #270).
- *Held by.*
  - `packages/pandoc-editor/src/language.ts`, the language functions of the
    editor, has no `ensureSyntaxTree` and no `forceParsing`.
    `webpack.renderer.config.js` refuses `@codemirror/language` elsewhere in
    the editor, except in the commands that the author starts.
  - The syntax tree keeps the blocks in balanced groups. The parser takes a
    group that an edit did not touch as one node (`FragmentCursor.takeNodes`),
    so the new tree has the same objects as the old one everywhere but on the
    path to the edit. Whatever follows the tree goes down that path only: the
    nested parses (`@lezer/common`), the highlighter
    (`patches/@lezer%2Fhighlight@1.2.5.patch`), the decorations
    (`changedBlockRanges`, `util/syntax-tree-reuse.ts`) and the folding of
    sections. Code that visits the children of the document for a key breaks
    this, also when it does nothing with them.
  - A container of blocks (a fenced div, a list, a quote) keeps its blocks in
    the same way, and the same rule holds in it. A key makes the containers
    around it and the block that it changed again, so `changedBlockRanges`
    goes into those containers and gives only their marks and the changed
    block. A div has no upper size: until the author has written its closing
    fence, or while a held Delete has taken it out, all that follows is in the
    div. For the same reason the model of a div (`pandoc-div-model.ts`) reads
    its first nodes and its last one, not all that it holds. And a block that
    comes into a div or goes out of it, because a fence was written or deleted,
    stays the block that it was: the lines of a div have no markup of it, so the
    parser reads the block as it did before, and does not read it again
    (`endsOpen` in `vendor/lezer-markdown-pandoc`). *Proof.*
    `test/incremental-block-reuse.spec.ts` (#270).
  - A key gives the parser a slice of time, and a held key may start the next
    parse before the last one has ended. What the parser did in a slice stays:
    the next parse takes it over. A long paste, or a
    fence that begins or ends a block of code, leaves the most to parse. Two
    things kept the result of a slice from the next one. The languages in a
    document (YAML, formulas, TikZ, code, HTML) were found by one `parseMixed`
    each, one around the other, and a `parseMixed` has no result until the parse
    inside it is through all of the text; so one `parseMixed` now asks for all
    of them (`nest` of `MarkdownConfig`, in `vendor/lezer-markdown-pandoc`), and
    an extension that brings a language adds a function there, not a `wrap`. And
    a parse that was stopped among the blocks, before it looked for languages,
    said that it had come nowhere, so the next one looked for the languages from
    the start of the document again; now it says how far it took over the tree
    before (`patches/@lezer%2Fcommon@1.5.7.patch`). *Proof.*
    `test/parse-that-is-stopped.spec.ts` (#270).
  - A key waits for the parse of the text in the window, and no further. One
    line can give all the text around it another meaning: without its
    `\begin{tikzcd}`, or without the `\end{tikzcd}` of the figure before it,
    pages of source of a figure are headings and formulas again. Vim reads what
    its window shows, and so does a key here: the text after the window belongs
    to the key only if its blocks are those of the tree before, which costs
    nothing. The slice of a key holds for the languages nested in the text too,
    not only for the blocks. What is left is work of the parse worker, which
    goes on by one window at a time and gives each of them to the view, so a key
    that comes in between finds the work done. Until then the view keeps what it
    drew. CodeMirror gave a key the slice for the blocks alone, and then ended
    the nested parses of all of them with no limit, also those that the worker
    had begun (`patches/@codemirror%2Flanguage@6.12.4.patch`). *Proof.*
    `test/parse-of-the-window.spec.ts` (#270).
  - After the window, a key takes over the blocks that a tree before has. When
    it meets a screenful of text that no tree has, it stops: the meaning of the
    text has changed, and the parse worker reads it in the idle time. VS Code
    does the same (`isCheapToTokenize` and `_beginBackgroundTokenization` in
    `textModelTokens.ts`). A key that read on to the end of its slice threw the
    unfinished piece away, and the next key began it again.
  - A nested parse is kept with its block. Several trees can lie over the same
    text after parses that were stopped, and the block parser takes a block from
    any of them. `parseMixed` looked in one of them only, so each key parsed the
    figures, the formulas and the code of the blocks from the other trees again
    (`patches/@lezer%2Fcommon@1.5.7.patch`, `test/parse-that-is-stopped.spec.ts`).
  - A rule of the parser that looks ahead reads the text once, not once for
    each place that it could begin at. What is not closed is read to the end
    of the text, and a deletion leaves many such things: the source of a figure
    without its first line is one paragraph full of brackets, and a figure
    without its last line looks for it through the rest of the document at each
    key. The rule for citations finds the ends of all brackets of a paragraph
    in one pass (`citations.ts`).
  - The search for an end that is far away or missing keeps what it learned of
    each piece of the document with the piece. The text of CodeMirror is a tree
    of pieces that do not change; a letter replaces one of them, so the search
    after it reads one piece again. Visual Studio Code finds its brackets in the
    same way (the tree of `bracketPairsTree`). Without it, a `\begin`, the
    brace of a macro or the first line of a YAML block that has no end yet made
    each key read the document to its end (`EndSearch` in `input-lines.ts`, the
    pieces in the patched `@codemirror/language`). *Proof.*
    `test/parse-of-an-open-construct.spec.ts` (#270).
  - No plugin parses text again to learn what the tree of the editor says. The
    check for a renamed label read the div around the caret with a parser of its
    own, twice for each key, and a div can hold the rest of the document
    (`plugins/reference-rename-offer.ts` reads the attribute lists in the
    tree, #270).
  - `incrementalNodeDecorations` decorates again only the blocks that the
    parser made again and the ranges that the source names
    ([Shared Markdown editor](shared-markdown-editor.md)).
  - A function that makes AST nodes takes a `MarkdownSource`. An editor gives
    its document (`sourceOf(state)`), and each node reads its own range, so no
    decoration turns the document into a string.
  - The lookahead of the vendored parser (`BlockContext.lookahead`) gives a
    block parser the next lines one at a time and records how far it looked.
    It has no function that gives the rest of the document
    (`test/pandoc-block-lookahead.spec.ts`).
  - One transaction can change thousands of places: a replacement of all
    matches, and its undo. CodeMirror maps a position by a walk over the
    changes, and updates a range set by one pass over the sorted ranges. So
    code that follows a transaction gives it all changed ranges at once
    (`filterRanges`), not one update for each change, and looks for the change at
    a place by a binary search (`patches/@codemirror%2Fstate@6.7.6.patch`).
    *Proof.* `test/changes-at-many-places.spec.ts` (#363).

  - What is drawn holds no position of the document. A widget, a block
    wrapper and a mark in the gutter are compared by their content (`eq`), so
    one that names its place, or that has no `eq`, is another one after each
    edit, and the editor takes its element, with all lines, equations and
    figures in it, out of the page and puts it back.
    A click asks the view where its element is (`EditorView.posAtDOM`).
    *Proof.* `test/editor-writing-keeps-page.spec.ts` (#270).
  - The editor reserves the width of its scrollbar (`MainEditor.vue`), as the
    editor of Visual Studio Code does. If the width depends on the height, the
    browser lays the visible text out twice for each letter.
  - No plugin asks the browser for a place or a size after a key: a layout
    before the paint is time between the key and its letter. A background is
    a decoration of the text (`plugins/code-background.ts`), as the inline
    decorations of Visual Studio Code are classes of its text. A measured
    value is kept until the thing that decides it changes: the indent of a
    line start until the font changes (`plugins/visual-indent.ts`), and the
    width of the editor until the pane changes (`plugins/editor-width.ts`), as
    Visual Studio Code computes its layout.
  - No element around the text is a size container (`container-type`). The
    browser would go through the styles of the whole text in each layout.
  - The editor draws the text in the window and the margin of CodeMirror
    around it, no more. Each key and each movement of the page works on all
    that is drawn. A page that comes late is a fault of the work that a new
    page starts, and a larger margin only moves that work into each key.
  - The lines that the view names as those of the page are the lines of the page
    (`viewportLineBlocks`). In CodeMirror 6.43.9 they went back over hundreds
    of lines wherever a figure or a displayed formula stands on its own, and
    the margin went through all of them for each key; the patch of
    `@codemirror/view` ends them at the page. *Proof.*
    `test/editor-lines-of-the-page.spec.ts` (#270).
  - The page moves together with its text. Chromium moves the last picture of
    a page by itself, before the page has been painted at the new place, so a
    scroll bar pulled beyond the drawn margin showed an empty page. The
    scroller has a background that is fixed to the window
    (`theme/editor.ts`), so that Chromium moves the page in the frame in which
    it is painted, and CodeMirror draws the lines of the new place in that
    frame. The editor of Visual Studio Code sets its scroll position itself
    and draws the lines in the same frame. *Check.* An offscreen window does not
    show the difference: pull the scroll bar of the packaged application on a
    display and look at each picture.
  - A held Page Up or Page Down turns its pages once for each picture
    (`commands/page-moves.ts`). The browser handles waiting keys before it
    paints, so an editor that draws a page for each press shows none of them
    when a page takes as long as the next press, and goes on after the release.
    Chromium gives a page the wheel and mouse events since the last frame as one
    event with their sum, in the frame that shows them; the presses of a held
    page key are the same kind of movement. The first press has no frame to wait
    for. *Proof.* `test/editor-page-moves.spec.ts` (#290).
  - A line is painted by itself (`isolation`), so that a letter does not paint
    the formulas of the whole page again.
  - The marks in the margin of a line (the fold arrow, the level of a heading,
    the way back from a footnote) move with the line and are looked for after
    the text is painted (`plugins/margin-marks.ts`). A `lineMarker` of a gutter
    asks for the mark of each visible line before each letter; so does
    `foldGutter` of `@codemirror/language`. *Proof.*
    `test/editor-margin-marks.spec.ts`.
  - What takes longer than text is drawn after the text. An equation shows
    its source, with the height that it had or is likely to have, until the
    browser has an idle period (`util/draw-after-text.ts`,
    `renderers/draw-equation.ts`). The math widget of the visual editor of
    Overleaf (on CodeMirror 6, too) works like this. An equation that was
    typeset before shows at once. *Proof.* `test/editor-math-widget.spec.ts`.
    Each widget that changes its size calls `requestMeasure`, so that a click
    finds the line under the pointer. The patched `@codemirror/view` sees the
    change in a document shorter than its window too; the height of the content
    element, which upstream compares, is never less than that of the window.
    *Proof.* `e2e/math-click-to-edit.spec.ts`. A TikZ figure puts a box of its
    exact size in place at once and its drawing, some hundred glyphs, after
    the text: the key that brings a figure into the page does not draw it.
    *Proof.* `test/editor-tikz-widget.spec.ts`.
  - The text does not move under the author. The equations around the page are
    typeset in idle periods, the near ones first, as many as the window keeps
    (`renderers/typeset-ahead.ts`), so that an equation that comes into the page
    has its height at once. The work of an idle period ends at the first key
    or scroll (`isInputPending`). When a line above the line in edit still
    changes its height, the patched `@codemirror/view` scrolls by the
    difference, so that the line in edit keeps its place (`lineInPage`);
    upstream keeps the first line of the page. The notebook editor of Visual
    Studio Code does both (`_backgroundMarkdownRendering`, and
    `NotebookCellAnchor.shouldAnchor`, which keeps the cell in edit).
    *Proof.* `test/editor-typeset-ahead.spec.ts`,
    `e2e/line-in-edit-keeps-place.spec.ts` (#270).
  - The margins of a widget lie inside its element. CodeMirror takes the height
    of the element for the height of the widget; a margin that sticks out of it
    puts everything below at another height than the page has
    (`.equation-preview` in `renderers/render-math.ts`). *Proof.*
    `e2e/line-in-edit-keeps-place.spec.ts`.
  - The box of a div is one element in each state of the div, with one place and
    one width for the text in it. Before, the cursor that entered or left a
    theorem took all lines, equations and figures of it out of the page, built
    them again in a box of another name and width, and the browser laid all of
    them out again. The patched `@codemirror/view` keeps the element of a wrapper
    whose attributes changed, as it does for a line, and does not count the lines
    in a changed wrapper as changed. *Proof.*
    `test/editor-writing-keeps-page.spec.ts` (#270).
  - The box of a div names what changes with the cursor in properties that its
    lines do not inherit. A custom property on the box is inherited by each
    element in it, so the browser computes the style of all of them again for an
    edge that changes (`ruleAtEdge` in `render-pandoc-div-span.ts`, #270).
  - A measured width belongs to the font of the text, as in `FontMeasurements`
    of Visual Studio Code, which goes by the `BareFontInfo`. The width of a
    character that CodeMirror knows is the mean of one short line of the window:
    it is another one after many deletions, and with it as the name of the font
    the indent of every visible line was taken away and measured again
    (`plugins/visual-indent.ts`). *Proof.* `test/editor-widget-indent.spec.ts`
    (#270).
  - What only a first equation needs (the font files, the first run of the
    functions of MathJax) is done in the idle time after the first page is
    shown, not at the first equation that the author types (`warmUp` of
    `EditorHost.math`).
  - Work in idle time ends with the idle period that the browser gives, and
    before it at a key, a press, a scroll or a move of the pointer. CodeMirror
    went on with the parse for 0.1 s in a period of a few milliseconds, and
    ended it for keys only, so a page that a pulled scroll bar asked for waited.
    The parse worker now follows `_backgroundTokenizeWithDeadline` of Visual
    Studio Code (`patches/@codemirror%2Flanguage@6.12.4.patch`, #290).
  - The preview of a figure beside the text opens, changes and closes after the
    text (`updateActiveTikzSource` in `MainEditor.vue`). Its panel takes its
    width from the text, and every line is laid out again. The key that brings
    the caret into a figure does not wait for that.
  - What the window keeps for later is text, not elements. Every collection of
    garbage goes through all elements that a script can reach, also through
    those that no page shows, and no key is answered meanwhile. The 2,048
    typeset equations that the window keeps were some 90,000 of them
    (`common/util/mathtex-to-html.ts`).
  - No row of a list and no element of a text asks for a layer of its own
    (`will-change`, a three-dimensional transform). After each change of the
    window, a caret that moves included, the browser compares every drawn part
    with every layer, so 34 rows with a layer each and a page of formulas cost
    more than the rest of the work of a key. A list is one layer, as in Visual
    Studio Code: its rows are placed with `top`
    (`disable-transform` of `vue-virtual-scroller`).

## 4. Outside values

**A value from outside the document that changes replaces the decorations
that show it.** Such values are a reference number, a citation reading, the
target of a wikilink and a setting.

- *Reason.* A changed number of one figure concerns the places that show it,
  not the equations of the document.
- *Follows.* The widget contract of CodeMirror (`eq`, `updateDOM`) (#262).
- *Held by.*
  - `NodeDecorationSource` has no "an input changed, decorate all": a source
    states which keys changed (`changedValues`), and the field finds the
    constructs that show them (`ShownValues`). A block renderer states both
    sides in `RendererOutsideValues`.
  - The field decorates a whole document in two cases only: the creation of
    the state, and an author who switches a kind of rendering on or off.

## 5. One view for each pane

**A pane has one `EditorView`. An open document is a state, and the pane shows
one of them.** A hidden document keeps its state current: it takes the
updates of the document authority. What comes from the workspace it takes
when it is shown. A tab opens its document when the author turns to it, and
before that when the document has unsaved text (a backup of the last session, a
change of the agent API), because the language server gets an unsaved text only
from a document of a window.

- *Reason.* A live editor for each tab does the work of each change once for
  each tab.
- *Follows.* Upstream Zettlr, and the editor groups of Visual Studio Code: one
  code editor in a group, one text model and view state for each document
  (#262).
- *Held by.*
  - `EditorPane.vue` mounts one `MainEditor.vue`. `MarkdownEditor.show` puts a
    state into the view (`EditorView.setState`), `hide` takes it out.
  - Code that works on a document takes an `EditorDocument`
    (`plugins/editor-document.ts`), which has the state and `dispatch` also
    while the document is hidden. Only code that needs the DOM takes the view.
  - `DocumentConnection` (`plugins/remote-doc.ts`) belongs to the document,
    not to the view.
  - `EditorPanes.vue` has all panes of the window as children of one element
    and places them by `win-main/util/pane-layout.ts`. A split or a closed
    pane changes places only, so no other pane is made again, and the
    documents in it keep their state.
  - The place of the author (selection, scroll position, folds) of a document
    that is closed, moved to another pane or left at a quit is in
    `DocumentPlaces` (`documents/document-places.ts`), one for each pane, as
    in the `EditorMemento` of Visual Studio Code. The document opens there.
- *Proof.* `test/editor-tab-persistence.spec.ts`,
  `test/documents-places.spec.ts`, `test/pane-layout.spec.ts`,
  `e2e/fast-tab-switch.spec.ts`, `e2e/place-in-document.spec.ts`.

## 6. External work

**Each lint run, figure compile and Pandoc read of citations is a task of one
executor** with a bound on its concurrency, a priority and an abort. The
priority says who waits: the author asked for the result, the author edits
the document, an editor shows it, no one waits. The tasks that no one waits
for have places of their own, so the author never waits for one of them to
end: the lint of a long document takes half a minute, and a program that runs is
not interrupted. None of them starts while the author waits for a task: both
kinds together would take every processor, the one of the window too. A task
whose result nobody needs ends, also when it runs: the work for a document ends
when the document closed or left the workspace. No task is held back by a clock
of the author's input.

**Each external program of the service has a lower priority of the system than
the app**, and a program that no one waits for the lowest. A bound on the
number of programs alone leaves the window in which the author types to compete
with them for each processor. With the priority the window has the processor
when a key comes, and the programs have the rest of the time.

- *Reason.* A program that starts too early or for an old text takes the
  processor from the author. A guess about when the author pauses is wrong in
  both directions: the work starts during the typing, or the author waits for
  a result that could be there.
- *Follows.* The thread pool of Chromium, which starts no more than a set number
  of best-effort tasks beside the tasks that a user waits for, and the pull
  diagnostics of the Language Server Protocol, the check runner of rust-analyzer
  (a new check ends the old one), the build scheduling of LaTeX Workshop (#242,
  #263), and the background index of clangd: it has its own thread pool and
  priority queue beside the threads of the open files, those threads run with a
  low priority of the system (`llvm::ThreadPriority`), and a task moves ahead
  when the author asks for it (`BackgroundQueue::boost` in
  `clangd/index/Background.h`).
- *Held by.*
  - `source/workspace-service/process-queue.ts` (`ProcessQueue`, two queues of
    `p-queue`, `PROCESS_PRIORITY`). The author's tasks take at most half of the
    processors, and those of the workspace at most two and half of the workers
    of `flowmark-server`. A figure that an editor shows comes first (`shown`), before
    the figures that the lint of the same document asks for.
  - `OS_PRIORITY` of the same file and `osPriority` of
    `packages/external-process`: the lowest share for every program, also for
    one that the author waits for. On Linux the package gives the priority to
    the session of the program too: the kernel compares nice values only within
    one session (`autogroup` in sched(7)), and each program leads its own. The
    kernel splits the share of a session among the processors on which it runs.
    The threads that answer a key are one session on several processors, a
    program is one on one processor: a share just below the normal one then
    takes a large part of a processor from the window (#272).
  - `TikzFigures.documentGone`, which the lint calls for a document that
    closed or left the workspace (#272).
  - The lint has no input for the last key press. The automatic lint of the
    document that the author edits is a request of its editor, after the
    `delay` of `@codemirror/lint`, as in the TypeScript extension of Visual
    Studio Code.
  - `packages/tikz-render` exports no compile call. A caller asks the figure
    owner of the service ([§7](tikz.md)).

A client can wait for a short time before it asks for a value that each key
changes: the diagnostics, the outline, the counts, the live preview of a
figure. Visual Studio Code and LaTeX Workshop do the same. That delay
belongs to the request of the client; it never decides when a task that is in
the queue may start.

## 7. Persistence

**A record is a row in a SQLite database, and each database has one owner.**
An operation writes the rows that it changes.

- *Reason.* A file that holds all records is written whole for each change of
  one.
- *Follows.* SQLite, and the storage of Visual Studio Code, which keeps its
  state in SQLite databases (#243).
- *Held by.*
  - `userData/collaboration.sqlite` with the reviews, the annotations and
    the unsaved text of each document. An edit appends its change set.
    `CollaborationStore` in the main process is its one writer
    ([§14](document-identity.md)).
  - `userData/derived-state.sqlite` with the values that can be computed
    again: the descriptors, the lint results and the last labels of the
    citations of a document. Its writers are in the
    workspace service (`app/util/derived-state-database.ts`).

The small settings files of [§22](application-data-files.md) are written
whole. They hold settings and counters of the author, not records of
documents.

## 8. Saving

**A save carries the version of the editor and its unconfirmed updates.** The
document authority takes these updates and writes the file in one operation
under the lock of the document. No time limit decides whether a save is
accepted.

- *Reason.* A save that waits until another message arrived fails or writes an
  old text when the processes are busy.
- *Follows.* The collaboration protocol of CodeMirror (`@codemirror/collab`)
  (#237).
- *Held by.* The type of the request, `EditorEdits` (`filePath`, `version`,
  `updates`; `source/types/common/documents.ts`), and `saveEditorText`
  ([§14](document-identity.md)).

## 9. Failure

**A failed computation is an answer, and the place that asked shows it.** A
service that stops starts again, and its clients connect again.

- *Reason.* A window that waits for a value that never comes looks the same as
  a slow one.
- *Follows.* The error answers of JSON-RPC, and the restart rule of
  `vscode-languageclient` (five ends within three minutes) (#260).
- *Held by.* `WorkspaceServiceProvider` (start, restart, the message to the
  author), `askWorkspaceService`, and the reconnect of the language client
  ([§31](workspace-service.md)).

## Tests

The structure holds these rules. A test states what the author sees, or a
request of this structure and its answer. The section *Tests* of `AGENTS.md`
says which tests are not written for them, and why.
