# 31. The workspace service

- **What it is.** A utility process of Electron with the program
  `source/workspace-service`. It does the work on the data of a workspace
  that needs no window and no authority over a document, as the extension
  host and the shared process of Visual Studio Code do for that editor. The
  main process keeps the windows, menus, dialogs, the configuration, the
  updates, the agent HTTP socket and the documents. A message to the main
  process waits while that process computes, and so does each key; so work
  whose cost follows the size of a document or of the workspace has no place
  there (#260).
- **The main bundle has no Markdown parser and no module of the service.** A
  rule of `webpack.main.config.js` fails the build when a module of the main
  process imports `packages/pandoc-editor/src/parser` or
  `source/workspace-service`, directly or through another module. An import of
  a type, such as the contract of a channel, leaves no module and passes. A
  command that needs something from a text asks the service: the
  front matter and the first lines of a file (`get-document-preview`), the
  texts that a tag rename changes (`workspace-tags`, `rename-tag`), the links
  that a move changes. A helper that needs no parser stays in a module without
  one (`references/source-hash.ts`, `tikz/source-block.ts`,
  `util/wikilink-target.ts`).
- **A window talks to the service without the main process.** A window asks
  the main process for a port (`workspace-service-port`), and the main
  process gives one end of a new message channel to the window and the other
  end to the service. `workspaceService`
  (`source/common/modules/workspace-service`) is the client of a window, and
  `WorkspaceServiceProvider` (`app.workspaceService`) is the client of the
  main process. Both have `invoke(channel, message, signal?)` and
  `on(event, listener)`.
- **The contract is one pair of tables.**
  `source/types/workspace-service/contract.ts` has each command with its
  request and its response, and each event with its arguments. A provider of
  the service gives a handler for each command of its channel
  (`ServiceRegistry.handle`), and a command without a handler does not
  compile. `source/types/workspace-service/host.ts` has the messages between
  the main process and the service alone: the start, the configuration, the
  log, a data file that refused a write, a path to open, the shutdown.
- **The messages are JSON-RPC** (`vscode-jsonrpc`) over the port, as
  objects. A request can be cancelled: abort its `signal`, and the handler
  sees `context.signal` aborted. An answer that supersedes an earlier one
  aborts the earlier request; it needs no generation number of its own. A
  command with `progress` in its contract sends parts of its work before the
  answer (`context.sendProgress`), and `invoke` gives them to `onProgress` of
  that one request. The
  language server protocol uses the same port with messages that are strings
  ([§32](language-server.md)).
- **A failure keeps its message.** The error of a handler reaches the caller
  with its own message, and with its name and code in `data`.
- **The service gets what it needs from Electron at its start.** A utility
  process has no `app`, `dialog`, `shell` or `BrowserWindow`. The paths of
  `app.getPath` and the configuration arrive with the first message, each
  change of the configuration follows as a notification, and a handler that
  opens a file or shows an error asks the main process (`MainProcess`).
- **A process that ends starts again.** The requests that wait for it
  reject, each client takes a port of the next process, and its listeners
  stay. After five ends within three minutes the service stays down and the
  author gets a message, the rule of `vscode-languageclient`. The log has
  what the process wrote to its error output. The main process tells each
  window that the process at the other side of its port ended
  (`workspace-service-ended`): the port alone tells it only when no program
  that the app started holds the pipe any longer, which can be a LaTeX run
  later, and until then a request waits for a dead process.
- **The shutdown reaches each provider.** The main process asks for it, and
  the process ends after the answer. `answerShutdown`
  (`source/workspace-service/service-provider.ts`) shuts the providers down
  in their order, also after one failed, and the answer has the message of
  each failure for the author. A `shutdown()` with several steps, one of
  them a write, runs them with `runEachStep`, so a watcher that does not
  close keeps no change from the disk; it settles after a write that
  already ran.
- **Move a provider with its state.** State that the main process keeps
  beside the service is a second copy that goes stale. A provider that moves
  takes its files, caches and watchers along, and its old code goes.
- **The index of the workspaces is in the service.** `WorkspaceIndex`
  (`source/workspace-service/workspace-index`) owns the descriptor of each
  path of the open roots, the parser, the descriptor cache, the ignore rules
  and the watchers of the roots. No other code parses a file of a workspace
  to know what it holds. A window reads through `workspace-index` and hears
  over its own port which folders changed (`folders-changed`), which paths
  came or went (`listing-changed`) and that a project changed
  (`projects-changed`). A notification carries no descriptor: the window reads
  again what it shows ([§24](missing-workspace.md)).
- **The index and the watcher of a root leave no gap between them.** A
  watcher hears a change only from the moment at which it watches the path,
  so a file that another program adds, writes or removes behind the walk of
  the index and before that moment is in neither. The watcher therefore
  starts behind the walk (`findPaths`) and reports each path of its first
  scan, and the index compares these with its list: a path that it does not
  know, or knows with another modification time, is handled as an event
  (`receiveFoundPath`), and a listed path that the scan did not meet and
  that is gone is dropped (`dropVanishedPaths`). Follows Watchman, which
  watches a directory before it reads it. chokidar reads first, so
  `patches/chokidar@5.0.0.patch` turns the two around in `_handleDir`
  (#316). So the list of a watched root is complete. The scan does not run
  beside the walk: both read the same folders, and the walk of a large
  folder takes ten times as long beside it, which "Go to file" waits for
  (#332). A later index reads only the roots that were opened since
  (`indexedRoots`): a file that the author opens beside large folders costs
  the read of this file, and no search waits for the folders. Proof:
  `test/fsal-watcher-events.spec.ts`, `test/fsal-reindex.spec.ts`.
- **The watchers of the roots run on a thread of their own.** The first
  scan of a watcher looks at each path of a root, which for a large folder
  takes an event loop for seconds, and the event loop of the service answers
  the windows. `RootWatchers` (`workspace-index/root-watchers.ts`) starts
  `watcher-thread.ts`, holds the watcher of each root there and hears the
  events, up to 500 in one message, as Visual Studio Code does with its
  watcher process (#332). The thread imports nothing of Electron. Proof:
  `test/fsal-watcher-events.spec.ts`, which runs the thread.
- **A new or a changed file is reported when it has settled.** Another
  program empties a file and then writes it, in one or in many steps, and
  chokidar reports one `change` of a path in 50 ms and drops the others
  (`FSWatcher._emit`). `FSALWatchdog` reports a file 200 ms after its last
  event, as Kate does (`m_modOnHdTimer`), so the index and the documents
  provider read the text that the program leaves. The paths that the first scan
  finds are reported at once. A new reader of files that
  other programs write takes its events from `FSALWatchdog`, or gives chokidar
  `awaitWriteFinish`. Proof: `test/fsal-watcher-events.spec.ts`.
- **What another process gets of a file is its descriptor**, which has the
  facts that a row, a title or a sort needs. The links, the references and the
  parser of a file stay in the service (`IndexedMarkdownFile`, `describe` in
  `workspace-index/indexed-file.ts`): a definition can hold a long text, and a
  window asks the language server about the one document that it shows.
- **The search is in the service.** `WorkspaceSearch`
  (`source/workspace-service/search`) takes its files from the index, and it
  reads and matches each one there. The window that asked gets the results as
  the progress of its request, and it aborts the request when the author
  changes the query or leaves the view. A search of an open document is a
  search of what its editor shows: the request has the texts that
  differ from their files (`unsavedTexts`), and the service reads each other
  file itself. The document authority alone knows these texts: a document
  can be closed in every window before its save. The main process applies a replace
  ([§28](multi-document-edits.md)) and runs the search of the agent API
  through the same command.
- **The main process keeps the file operations.** `FSAL`
  (`service-providers/fsal`) reads the text of a document, writes, moves and
  removes, because a dialog, a save or an edit transaction decides about
  them. After a change that a watcher cannot tell apart (a write, a move, a
  removal, the settings of a folder) it tells the index (`file-written`,
  `path-moved`, `path-removed`, `directory-changed`). The answer to
  `path-moved` and `path-removed` comes when the index lists the files as they
  are now, because the next request of the command reads the index; the
  watcher reports the same change later. A document has the text
  and the modification time of its file (`DocumentFile`), not a descriptor.
- **The start of the app does not wait for the index.** A request for one path
  is answered from that path. An answer about all files is complete after
  `workspace-indexed`. The service sends that event after each index: at its
  start, which includes the start after a crash, after a change of the open
  paths, and after a change of `zkn.idRE` or `zkn.linkFormat`.
- **Nothing is missing while the index reads** (`WorkspaceIndex.isReading`).
  A file that is not read yet can have the label, the title or the name that
  somebody asks for, and a large workspace is read for many seconds. So an
  answer that says what does not exist waits for the whole index, or says
  that it is unfinished and goes on with each batch of files that is read
  (`workspace-index/growing-answer.ts`), as Quick Open of Visual Studio Code
  shows its results while the search goes on:
  - "Go to file", the search for references and the list of the uses of a
    label send partial results. The launcher shows them and says that files
    are still being read; "No results" is for the whole answer only. Each
    batch ranks its own files, so the cost of the answer does not grow with
    the number of batches.
  - The name of a file needs none of its text, so "Go to file" waits for
    the walk of the folders and for no file (`find-files` awaits
    `WorkspaceIndex.discovered`). Its first answer holds the names of all
    files, as the first results of Quick Open and of the quick open of Kate
    do. The title of a file joins the search when the file is read.
  - Enter opens the marked row as soon as there is one, also while files are
    still being read. Only a list without a row, or one that is not yet
    asked for the text that stands in the field, holds the key
    (`source/win-main/launcher/held-enter.ts`). Until the answer to the
    present text is there, the launcher filters the rows of the last answer
    with that text, so no row is shown that does not match it. The line that
    says that files are still being read stands below the list and does not
    scroll with it (#332).
  - The sidebar search shows its matches as they come, and the rename and the
    links wait for the index.
  - The related files of a document are listed as far as the files are read,
    and the section says that files are still being read. It asks again at
    `workspace-indexed`, which the index sends each time the answer "still
    reading" becomes wrong (#349).
  - `DocumentLint` gives Flowmark no label and no link as missing, and looks
    at those documents again after the index
    (`document-lint/lint-inputs.ts`, the input `workspace`).
  *Proof.* `test/language-server.spec.ts`, `test/document-lint-cache.spec.ts`,
  `test/reference-search-overlay.spec.ts`.
- **The citation engine is in the service** with its libraries
  ([§12](citations.md)), and so is the answer to which libraries a document
  cites from (`document-bibliographies`). The agent API, the attachment command and Zotero ask
  it through `app.workspaceService`.
- **A provider of the service hears of the files from the index.**
  `WorkspaceIndex.onEvents` gives it an event for each path that an index
  lists, lists as another file or no longer lists, and `onIndexed` tells the
  end of each index. `DocumentLint` takes its documents from these two.
- **A request whose answer is the same from each process** goes through
  `askWorkspaceService`: when the process ends before it answers, the next
  one gets the request.
- **Whoever keeps an answer drops it with `onChange`**, which names the events
  that change the answer and also tells the end of the process. A window gets
  the port of the next process a moment after that process started, and an
  event of that moment never arrives. A copy that only its event removes is out
  of date from then on: the completion list stayed without the author's new
  phrase until the window closed. A store that takes the state from the
  arguments of an event reads it again with `onReconnect`.
- **A request can carry a text.** The service has the text of a document that
  a window has open. The document authority alone can have an unsaved text that
  no window and no file has, so a request that depends on it brings it: a
  search, the bibliography of a document, the links that a move changes, a tag rename, the
  lint and the search in one document that an agent asks for (`lint-text`,
  `search-text`), and a Fix All plan (`plan-fixes`).
- **Proof:** `test/workspace-service-connection.spec.ts`,
  `test/fsal-reindex.spec.ts`, `test/fsal-watcher-events.spec.ts`,
  `e2e/user-dictionary-write-refused.spec.ts`,
  `e2e/global-search-dispatch-failure.spec.ts`, `e2e/search-replace.spec.ts`,
  `e2e/autocomplete-language-sources.spec.ts`.
