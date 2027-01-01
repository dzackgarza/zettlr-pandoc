# 7. TikZ figures and the external visual editor

Zettlr compiles a diagram and shows the figure. It holds no graphical diagram
editor. The graphical editor is the separate application Visual TikZ Editor
(`dzackgarza/visual-tikz-editor`, installed by its `just install-desktop`), and
Zettlr starts it on one diagram.

- **Render package:** `packages/tikz-render` (Bun workspace package
  `@dzack/tikz-render`) owns the TeX compiler (`src/tikz-render.ts`), the
  compiler log, the preview state and the preview pane
  (`src/ui/TikzPreviewPane.vue`). It must import nothing from `source/`. The
  application gives the pane a `TikzPreviewHost` (`src/host.ts`) and the
  controller of the preview; both are in `MainEditor.vue`. See
  `packages/tikz-render/README.md`.
- **One owner has every figure.** `TikzFigures`
  (`packages/tikz-render/src/figure-owner.ts`) runs in the workspace service
  (§31; `source/workspace-service/tikz`), and nothing else starts a compile.
  The inline widget, the captioned image, the live pane and the lint ask it.
  A figure has one key: source, directory of the document, settings and
  template. Requests of one key share one compile. The executor of
  the workspace service (`source/workspace-service/process-queue.ts`) runs the
  compiles, and a figure that a view draws (`PROCESS_PRIORITY.shown`) does not
  wait for the lint: neither that of the workspace nor that of the open
  documents, which can ask for hundreds of figures.
  A task of that queue does not wait for a figure: it would hold the place that
  the compile needs. A caller gives an `AbortSignal` when it goes. The end
  of a view says nothing about its figure: CodeMirror ends the widget of a
  figure that scrolls away. So a waiting compile that no caller wants leaves
  the queue, but a running one goes on to its end and its answer is kept, as
  long as its document is open or in the workspace (`documentGone`) and still
  has the figure (`replaced`): the live pane tells the owner that the author
  wrote another text in the place of the figure. The lint asks
  for all figures of its document at once, so the queue has the whole document
  and decides the order. A new caller asks this owner and holds no queue, lock
  or cache of its own. Proof:
  `test/tikz-figure-owner.spec.ts`.
- **An answered figure is valid until a file of it changes.** The owner reads
  the lookup record of the filter once and watches its directories, and the
  files of the template in the same way. A repeat request hashes nothing and
  reads no more than the stored figure. A change ends the validity of the key, and the
  event `tikz-figures-invalidated` goes to each window. A view that shows the
  key asks again; no view registers itself with the service. The lint keeps
  results longer than the owner keeps figures, also over a restart: `check`
  gives the files of a figure with what was found in each, and `input` tells
  what one is now and when that changes. Proof:
  `test/tikz-figure-owner.spec.ts`,
  `test/editor-tikz-widget.spec.ts`, `e2e/tikz-input-reload.spec.ts`.
- **A window keeps its valid figures.** `tikzFigures`
  (`markdown-editor/tikz-render-client.ts`) has them by request, and drops a
  key at the event and all keys when the service process ends. CodeMirror
  creates widgets again while the author types and scrolls: a widget shows
  the figure that the window has and sends no request.
- **The live pane belongs to a block, not to a position.** `activeTikzField`
  (`markdown-editor/plugins/active-tikz-block.ts`) names the block that shows its
  source for the caret (a caret that turns pages opens none) and maps it
  through each edit, so neither an edit above it nor a move
  of the caret out of it and back discards its last good figure. `MainEditor.vue` has one `TikzLivePreviewController`
  for its lifetime and gives it that block; the pane shows its state, and to
  open or close the pane starts nothing. The controller waits for a pause of
  the typing, as long as the Markdown preview of VS Code waits, and then asks
  for the newest source. That request replaces the one of an older source, as
  VS Code cancels the code lenses of an older text: the author waits for no
  compile of a text that is gone. Proof:
  `packages/tikz-render/test/tikz-live-preview.spec.ts`,
  `test/editor-tikz-widget.spec.ts`, `e2e/tikz-live-preview.spec.ts`.
- **The figure that the author edits finds a compile with the template read.**
  LuaLaTeX takes nearly all of the time of a figure to read the template
  (`dzg-tikz` and what it loads). So the live pane tells the owner which figure the
  author edits (`editing`, `editingEnded`), and the owner keeps one figure job
  waiting for the next text of it, as clangd keeps the preamble of the file
  that the author edits. The other figures of a document start their own job.
  A change of the template, of a file of it, of the filter or of a setting ends
  the job that waits. Why no dumped format: `packages/tikz-render/README.md`.
  Proof: `test/tikz-figure-owner.spec.ts`,
  `packages/tikz-render/test/tikz-render.spec.ts`.
- **The pane shows the whole figure, or what the author put there.** Until the
  author zooms or moves the figure, each new figure and each new size of the
  pane is fitted again. After a zoom or a move the pane keeps the scale, and
  the parts that did not change stay where they were. These are the two views
  of Gummi (`update_fit_scale` in `src/gui/gui-preview.c`). An SVG is cut to
  the edges of its picture, so a figure that grows to the left moves in it:
  `figure-frame.ts` reads the origin of the picture from the SVG, and
  `TikzFigureViewer.vue` keeps that origin in its place. Reset and fullscreen
  fit the figure again. Proof:
  `packages/tikz-render/test/tikz-figure-frame.spec.ts`,
  `e2e/tikz-live-preview.spec.ts`.
- **The filter states its protocol on its first line.** The filter of
  `~/.pandoc` (`filters/tikzcd.lua` of `pandoc-config`) starts with the code
  line `local ZETTLR_TIKZ_RENDER_PROTOCOL = <n>`, and the number must be
  `TIKZ_RENDER_PROTOCOL` (`tikz-render.ts`). The start preflight
  (`tikzFilterCompatibilityFailure`, §5) and `resolveTikzDataDir` refuse
  another number. The line `local ZETTLR_TIKZ_FIGURE_JOB = <n>` does the same for
  the figure job (`TIKZ_FIGURE_JOB`). The shared parser also accepts the historical standalone
  comment declaration and spacing/CRLF variants. The filter loads no
  other Lua file. A change of the protocol changes `pandoc-config`, this
  repository and Visual TikZ Editor, which pins a release of the package
  (`packages/tikz-render/README.md`, Consumer releases). `pandoc-config`
  lands first: the hosted run clones its `main`. Proof:
  `packages/tikz-render/test/tikz-render.spec.ts`.
- **A render owns its processes and its scratch files.** The pandoc process
  of a render leads a process group; the shell and the TeX that the filter
  starts are in it. The owner stops the group at the time limit
  (`TikzRenderConfig.timeoutMs`, result `render-timeout`), when a signal ends
  pandoc, when no caller waits any longer, and when the service stops. It gives its result only when no process of
  the render is left, and it removes the temporary directory of the render
  (`TMPDIR` of the filter). The app sets the limit in
  `source/app/util/resolve-tikz-render-config.ts`.
- **A figure that was rendered starts no process.** The owner keeps the HTML
  of each good render in the cache directory. A start of the application
  finds it there. The author waits for the figure and not for the cache: no
  write of it waits until the disk has it, and a reader checks that a file is
  whole, as ccache does. The filter owns the lookup of an
  `\input` file, and Zettlr holds no copy of it: the filter writes each step
  of the lookup to the file that `TIKZ_INPUT_LOOKUPS_FILE` names (each path
  that it tests, each directory that it lists, each file that it reads with
  the SHA-1 of the content), and the owner keeps that record beside the
  HTML. A stored render is used only while each step still has the same
  result, so a changed file, and a new file that the filter would find
  first, each start a render. Rebuild reads no stored render. Details:
  `packages/tikz-render/README.md`. Proof:
  `packages/tikz-render/test/tikz-render.spec.ts`.
- **Markdown detection:** `markdown-editor/tikz-block.ts` and
  `packages/pandoc-editor/src/tikz/tikz-source-blocks.ts` turn Markdown into a `TikzSourceBlock`.
- **The pictures of a LaTeX `figure` are figures like the others.**
  `latexFigureOf` (`packages/pandoc-editor/src/util/latex-figures.ts`) reads a
  raw `figure` with TikZ pictures or images into parts: pictures, images,
  captions, labels, subfigures, and the boxes and settings around them.
  `LatexFigureWidget` (`markdown-editor/renderers/latex-figure.ts`) draws the
  parts, and `tikz-drawing.ts` draws each picture there and outside of a
  figure. `drawingBlock` (`tikz/source-block.ts`) makes the source of a
  picture: what the figure sets before it, and the widths that LaTeX has in a
  subfigure. The template makes one page of each outermost `tikzpicture` and
  of nothing else, so a picture in a box (`\scalebox`, `\resizebox`) is set as
  the text of a picture (`\pgftext`). What the reader does not know is text
  of the figure, and a block without a picture stays source. Proof: `test/latex-figures.spec.ts`,
  `test/editor-tikz-widget.spec.ts`.
- **A figure draws with the commands of its document.** Each figure is a TeX
  job of its own, and Pandoc expands the `\newcommand` lines of a document
  only in its formulas. So the request of a figure carries `definitions`: the
  definitions before the figure that it uses, also through one another
  (`documentTexCommands`, [macro-system.md](macro-system.md)). An edit of a
  definition draws again the figures that use it and no other. An `\input`
  figure gets all of them, because the window does not read its file. The
  filter collects them itself in an export, so both draw the same figure.
- **A failure is one line.** The log of a figure is hundreds of lines and
  would push the text of the author away. The line names the first error; the
  rest is under "Compiler output". Proof: `test/editor-tikz-widget.spec.ts`.
- **Controls:** `render-tikz.ts` places a rebuild button and an "Edit in Visual
  TikZ Editor" button over each figure; the preview pane has the same edit
  button. Rebuild bypasses the compiler cache. A click on the figure places
  the caret in its source. The edit button is disabled for a diagram whose source
  is not one range of the document (a diagram in a blockquote or a list item).
- **Launch:** the window sends `tikz-edit-open` (`commands/tikz-edit.ts`) with
  a session id and the authored source. `TikzEditSessions`
  (`source/app/util/tikz-edit-session.ts`) writes the source to
  `diagram.tikz` or `diagram.tikzcd` in a temporary session directory and
  starts the command of the setting `tikz.visualEditorCommand`
  (`visual-tikz-editor`) with `--macros <central MathJax projection>
  --resources <document directory> <file>` as a detached process group. The
  session directory is also the `XDG_STATE_HOME` of that editor, so the
  recovery record of the editor stays apart from the user's own. The file
  extension decides the editor: `.tikzcd` opens in Quiver. A missing command
  is an error dialog, not a fallback.
- **Saves:** the main process watches the session file and sends each new
  content on the `tikz-edit` channel. `tikzEditSessionsField`
  (`markdown-editor/tikz-edit-sessions.ts`) follows the range of each open
  diagram through the edits of the author and keeps the source that the
  document and the editor last agreed on. A save replaces the range only while
  the range still holds that source. A save after the author changed the
  diagram in the document is refused with a message: the document is the
  authority. The document sends nothing to a running editor.
- **`\input` diagrams:** a block that is `\input{file.tikz}` opens that file
  itself. The command calls the configured Pandoc filter in plain mode
  with `TIKZ_EDIT_INPUT`, the document path and the same figure root as the
  preview. It passes the selected file and its parent directory to the
  visual editor. A missing input fails before the editor starts.
  The editor saves to that file. The Markdown stays unchanged. "Open
  <file name>" on the figure opens the same file as text in a new tab
  (`tikz-input-file` gives the path, from the same lookup).
  When Pandoc runs in a container, select a temporary directory mounted at
  the same absolute path on both sides. The test fixture, cache and lookup
  record must all be visible. On this workstation use
  `TMPDIR="$HOME/.cache" just test-e2e-file e2e/tikz-input-reload.spec.ts "External TikZ input recovers from a failed render"`.
  Select the nested save and deletion cases separately to keep each run
  within the process bound.
- **End of a session:** the editor stops when the state of its document goes
  away (a closed tab, a document loaded again: `tikz-edit-close`); it stays
  when the pane shows another tab (`TikzEditConnection`). It also stops when
  the app quits (`CommandProvider.shutdown` calls the `shutdown` of each command and
  waits until each editor is gone). The stop has a time limit: the process
  group of the editor gets SIGTERM, and an editor that still runs two seconds
  later gets SIGKILL. The session directory is removed when the editor exits.
- **Proof:** `test/tikz-edit-sessions.spec.ts` (the range and refusal rules),
  `test/tikz-edit-process.spec.ts` (the time limit of a stop),
  `e2e/tikz-live-preview.spec.ts` (the pane), and
  `e2e/desktop/tikz-external-editor.spec.ts` (the assembled app with the
  installed editor; a workstation proof, not a hosted CI job).
- **Install layout:** `bunfig.toml` pins Bun's hoisted linker. The workspace would
  otherwise select the isolated linker, and webpack/Forge resolve transitive
  dependencies from the hoisted `node_modules`.
