# 14. Document identity and refused closes

- **The id of a document moves with its path.** `DocumentManager`
  (`service-providers/documents/index.ts`) keeps the path of each id and the
  id of each path. A rename or a move goes through `hasMovedFile` or
  `hasMovedDir`, which move the id, the loaded document, its tabs and its
  collaboration state under the document lock (`_movePathOfDocument`, then
  `renameCollaboration`). A new transition that changes the path of a
  document goes through them; it must not assign a new id to the new path.
- **An id lasts while the app can name its path.** A listing of the Agent
  API gives an id to each file of a workspace (`ensureDocumentId`). The id
  goes when the index reports the removal of a file that no loaded document
  and no tab holds, when the last holder of a removed file closes
  (`syncWatchedFilePaths`), and when its workspace closes
  (`closeDocumentsInside`). The maps of ids follow the files that exist.
  Proof: `test/document-id-lifetime.spec.ts`.
- **The review state of a document is in rows of one database.**
  `CollaborationStore` (`documents/collaboration-store.ts`) keeps the review,
  the proposals, the annotations and the working text of each document in
  `userData/collaboration.sqlite`. The main process is its one writer. The
  path, the review id and the proposal id are keys, so a lookup by id is a
  query. A text edit of the author appends its change sets
  (`appendEdits`); a read maps the last written text and anchors through
  them. Every other change of the state stores the records that changed
  (`write`). A new operation adds or changes rows; it does not write the
  state of a document, or a list of all documents, again. "Stored state"
  below is these rows. Proof: `test/collaboration-store.spec.ts`.
- **Unsaved text of each document is backed up in the same rows.** A
  document with neither a review nor an annotation has a row while its text
  is not the text of its file (`holdsUnsavedText`). The first unsaved edit
  writes the row one second later, also while the author goes on to type
  (`scheduleBackup`), and each later edit appends its change set. An
  appended edit survives the end of the process; a pause of one second
  flushes it to the disk, so that it survives a loss of power too
  (`CollaborationStore.flush`). A save, a discard and an undo back to the
  file remove the row (`removeBackup`). Visual Studio Code does this with its
  backups of dirty working copies and Vim with its swap file. A failed
  backup refuses no edit and no save: the window names the document and the
  cause one time (`BACKUP_FAILED_CHANNEL`). The lists of the Annotations view
  and of the Agent API have no such row.
- **A start restores unsaved text.** `boot` keeps or opens the tab of each
  document with unsaved text (`documentsWithUnsavedText`), also when its file
  is gone. When a window asks for its tabs, the provider loads each such
  document of the window (`_loadUnsavedDocuments`), so that its tab is
  modified before an editor shows it. The load attaches the stored text as
  it attaches a review (`reattachCollaboration`); the file is not written.
  Proof: `test/documents-unsaved-text-backup.spec.ts`,
  `e2e/unsaved-text-after-crash.spec.ts`.
- **The files of earlier versions are imported one time.** Earlier versions
  kept a JSON file for each document in `userData/review-sidecars`. The first
  operation of the store imports each file in one transaction, reads it back
  and compares it, and removes the file only after the commit is on the
  disk (`importLegacyFiles`).
- **The stored state follows the file.** The stored state of a closed
  document moves with the file too: `hasMovedDir` reads the paths in the
  store for the documents that are not loaded. A document whose file a move
  replaced is dropped with its tabs, its state in memory and its stored
  state (`_dropReplacedDocument`).
- **Collaboration state in memory belongs to a loaded document.** A document
  that a refused proposal loaded and released has no state in memory.
- **No close and no reload is refused without an action.** A close of a
  tab, a window close, a quit and a reload from disk (`notifyRemoteChange`)
  detach the collaboration state through `_detachForClose`. When the stored state
  cannot be written, it records how to repeat that action and sends
  `save-refused` with `refused: { documentId, action }`. The window shows
  the cause with the action "Close anyway", "Load from disk anyway" or
  "Quit anyway" (`win-main/util/refused-action-text.ts`), which sends
  `close-without-review`. `closeWithoutReview` drops the state in memory,
  leaves the stored state as it was last written, and repeats the action. A new
  path that closes or reloads a document detaches through
  `_detachForClose`.
- **A message about a document goes to the window that it concerns.**
  `_tellAbout` sends each message of the provider about one document (a
  refused close or save, a removed file that stays open, a change on disk
  that the editor did not take, unreadable state). The window that
  started the action gets it. When no window started it (a quit, an
  autosave, a watcher event), each main window whose panes show the
  document gets it. When no pane shows the document, the main window that
  the author used last gets it. A window that only shares the application
  with the document shows nothing. A new message about one document goes
  through `_tellAbout`; `broadcastIpcMessage` of the provider is for state
  that each window keeps (`documents-update`).
- **A `documents-update` message has what changed.** An event about the tabs
  of a leaf has its tabs (`_broadcastTabs`), an event about a new or a closed
  leaf has the panes of the window (`_broadcastPanes`), and
  `MODIFIED_CHANGED` has the path of a document and whether it has unsaved
  text, and `DISK_STATE_CHANGED` has what another program did to its file.
  `document-tree-store.ts` applies the message and asks for nothing; it
  asks for the whole state one time, when the window starts. `TEXT_CHANGED`
  goes out for each new version of a text, and `MODIFIED_CHANGED` only for the
  first unsaved change and for its end (`_broadcastModifiedStates`). A new
  change of `currentVersion`, `savedText` or the loaded documents calls
  `_broadcastModifiedStates`.
- **The message of a refused quit says what its action does.** The quit
  stops at one document, and "Quit anyway" changes that document: its
  review stays as the stored state last held it, or the document closes without
  its unsaved text. The provider writes that sentence after the cause
  (`REVIEW_NOT_SAVED`, `CHANGES_NOT_DISCARDED`).
- **A refused save has a reason and names its cause.** `SaveFileResult` is
  `{ ok: true }` or a `SaveRefusal` (`types/common/documents.ts`); no save
  answers a bare `false`. The window shows the message of the refusal
  (`save-buffer.ts`, `App.vue`). A save over a file that another program
  changed (`disk-changed`) offers "Compare", "Overwrite" and "Load from
  disk" (`common/util/disk-version-actions.ts`); a failed reload of a changed
  file offers "Load from disk". A refusal that leaves
  text which cannot reach its file (`write-failed`, `disk-unreadable`,
  `review-not-persisted`) offers "Save a copy…"
  (`common/util/save-refusal-action.ts`): the command `save-copy` writes the
  text of the document to a file that the author chooses, and the document
  stays unsaved.
- **The answer "discard" at a close prompt goes through `_discardForClose`.**
  A discard that fails (the stored state cannot be written, the file cannot be
  read) is a refused close with the same action. `closeWithoutReview` then
  closes the tabs of the document and unloads it: its buffer is the text
  that the author threw away.
  A discard goes back to the file; when another program removed the file,
  it goes back to the text that the app last read from it or wrote to it,
  and the close goes on. Proof: `test/documents-removed-file.spec.ts`.
- **A discard removes the backup and no record that is not in memory.**
  `discardCollaboration` removes only the backup of a document with no
  review and no annotations in memory. A stored review or annotation of such
  a document is of another time (the author closed the document without it,
  or this version cannot read the file), and the discard leaves it as it is.
  When the discard cannot be written and the author closes the document
  anyway, the next load drops the text that the author discarded
  (`dropCollaboration`).
- **A delete in the application moves the review state aside.**
  `file-delete` and `dir-delete` close each document at or inside the path
  (`closeDocumentsForDelete`; a refused close keeps the file), remove the
  path, and then set the stored state of each such document aside
  (`setAsideStateOfDeleted`): a new file at the path of a deleted document
  opens without its annotations and its review, and the rows stay in the
  database with no path (`document.former_path` names the document). A new command that deletes authored files does the
  same. Proof: `test/collaboration-state-of-no-document.spec.ts`.
- **State whose document has no file is named.** A document that another
  program removed keeps its stored state: a file that comes back at the
  path can be the same document (a checkout). A move that cannot write the
  state at the new path leaves it at the old one.
  `WorkspaceCollaborationListing.ownerless` names each such document: its
  path is inside an open workspace that is there, the application reaches no
  file at it and no loaded document has it. The Annotations view shows it
  with the action "Set the state aside" (`set-aside-collaboration-state`).
  State of a path outside every open workspace is not named.
- **`closeWindow` answers whether the window may close.** The window
  provider closes the `BrowserWindow` only for `true`, and gives the
  documents provider the function that repeats the close. The window
  provider does this in `closeWithDocuments`
  (`windows/close-with-documents.ts`). A close that rejects keeps the
  window and shows "The window was not closed: <cause>" in it; the window
  is never closed without its documents. Proof:
  `test/window-close-with-documents.spec.ts` (each answer of the documents
  provider, and a rejection), `e2e/window-close.spec.ts` (the real
  provider).
- **`closeFileEverywhere` answers whether the document closed.** It
  detaches before it closes a tab, so a refused close leaves the tabs and
  the buffer. A caller that removes the file afterwards (`file-delete`, the
  overwrite of `file-new`) stops on `false`.
- **The close of a root is a close of its documents.** The command
  `root-close` takes the list of roots (workspaces and root files) that one
  action of the author closes: a row, "Close all workspaces", "Close all
  files". It calls `closeDocumentsInside` before it removes the roots. That
  asks one time about the unsaved text of the documents at or inside the
  roots that no other open root holds, as the close of a window does, and
  closes each such document and tab, also of a path that the file filters
  hide. A document of a nested workspace that stays open stays open too. A
  refused or cancelled close keeps each root. A new action that closes
  roots sends them in one `root-close`. Proof:
  `e2e/close-workspace.spec.ts`, `e2e/close-roots.spec.ts`,
  `test/documents-close-workspace.spec.ts`.
- **State that cannot be read is kept.** Two files can hold it: a file of
  an earlier version that the import refuses (a later schema, damaged bytes,
  an id that the database has), and the database itself. A file that the
  import refuses stays where it is, and each read and write of its document
  is refused, so a new annotation is refused with `PERSISTENCE_FAILED` and
  the bytes stay. `inventory()` gives the readable state and names each
  unreadable file with its cause; the Annotations view and a message at the
  open of the document show the file with the action "Move the file aside"
  (`set-aside-collaboration-file`), which renames the file in its directory
  and keeps its bytes. `list()` is the complete set or an error. A read of
  such state and `list()` reject with `CollaborationStateUnreadableError`,
  which the Agent API answers with 409 `COLLABORATION_STATE_UNREADABLE` and
  that action. The Agent API listings reject while an unreadable file
  exists; the lookup of an annotation of a loaded document and the read of
  another closed document do not need that file
  (`test/annotation-agent-api.spec.ts`).
- **State that a load cannot write is not unreadable state.** A
  load attaches the stored state to the text of the file, and that attach can
  write it (a new fence, orphaned annotations). When the write fails, the
  document opens without the stored state and its window gets
  `COLLABORATION_FILE_UNWRITABLE_CHANNEL`: a message that names the write,
  with no "Move the file aside" (the move is a write too). The next load
  attaches the stored state again. Only `CollaborationStateUnreadableError`
  is an unreadable file (`_reattachCollaborationSidecar`); any other
  rejection propagates. Proof: `e2e/review-persistence-failure.spec.ts`
  (#218).
- **A prompt for many documents does not decide a review.** A quit and a
  window close ask the author to save or discard only the documents of
  `_documentsToAskAbout`. A document whose review has an undecided proposal
  (`_holdsUndecidedProposal`) is not one of them: its working text holds the
  proposal, so a save would write the proposal to the file and a discard
  would destroy the review. Its text and its review are in the stored state, and
  the next load of the document attaches them. The quit prompt names such a
  document after the ones it asks about (`_quitPromptDetail`). Text that the
  author accepted from a review is text of the author: the quit asks about
  it, also for a document that no pane shows. A save that the author starts
  for one document is not changed by this rule.
- **Each edit of a loaded document goes through the collaboration service.**
  The update of an editor (`pushUpdatesLocked`) and a workspace edit
  (`applyWorkspaceTextEdits`) commit through `applyWorkingTextEditLocked`,
  which maps the annotations and the review through the change and stores
  the change before the buffer takes the text. A new path that changes the
  text of a loaded document commits through it. The rollback of a workspace
  edit transaction applies the inverse of its edits (`inverseEdits`), so an
  annotation and a review return to their places; it does not replace the
  buffer with the old text.
- **A stopped workspace edit is undone in the stored state too.** A workspace
  edit writes a journal before it changes a file or a buffer
  (`workspace-edit-transaction.ts`). The removal of the journal is the
  commit: an edit that cannot remove its journal is rolled back and
  rejects. When the app stops before the journal is removed, the next start
  (`WorkspaceEditProvider.boot`) gives the original back to each closed file of
  the journal that holds the text of the edit; a file with other text is
  text of the author and stays. It gives the document authority the inverse
  of the edits of each open document (`restoreStoredWorkingText`). The
  authority applies it to the working text of the stored state and maps the
  review and the annotations through it, so the document loads with the
  text, the proposals and the anchors that it had before the edit. Proof:
  `test/documents-edit-collaboration.spec.ts`,
  `test/reference-rename-atomicity.spec.ts`.
- **A text edit sends no collaboration message.** The windows have each edit
  through the update protocol. The main process sends a session when a record
  changes, or when an edit ends a record. The session has no text: it names
  the document version (`documentVersion`) that its positions are in, with the
  line of each record for a window without the document. An editor moves the
  records through the changes since that version (`changesSinceVersion` in
  `plugins/document-version.ts`); a session of a version that the editor has
  not got yet waits for it. A list of a window reads the places of the records
  from the editor that shows the document (`plugins/shown-documents.ts`). A
  command on a record names the version that the window has, or carries the
  unconfirmed edits of its editor. Proof: `test/editor-review-ready.spec.ts`,
  `test/document-annotation-ipc.spec.ts`.
- **A window replaces a session and does not change it.** The store of a
  window (`pinia/document-collaboration-store.ts`) holds each session as the
  object that the main process sent (`markRaw`), and `setSession` puts a new
  one in its place. The cards and the review rows are made from one session
  object. A session with an equal set of annotations keeps the shown
  `annotations` object, which the editor watches by identity. Proof:
  `test/annotations-sidebar.spec.ts`.
- **A restored session goes out after the buffer has its text.**
  `reattachCollaboration` broadcasts nothing. `_reattachCollaborationSidecar`
  applies the working text of the stored state and then broadcasts the state. The
  session names the version of the document that its positions are in, and an
  editor draws its records once it has that version.
- **A late removal closes no other document.** A rename over a file moves
  that file to the trash and then renames; when more than 100 ms pass
  between the two, the watcher reports `unlink` for the replaced path
  before the rename, and `hasMovedFile` can put the renamed document at the
  path while the close of the replaced one writes its stored state.
  `closeFileEverywhere` closes the tabs and the buffer under the lock of the
  document that it closes, and only while the path still names that
  document. Proof: `test/documents-removed-file.spec.ts`.
- **A move of the application is not a removal.** The watcher can report
  `unlink` for the old path between the rename on disk and `hasMovedFile`.
  A command that renames or moves runs both inside
  `DocumentManager.duringMove`, and a removal reported in that time closes
  nothing. When the move ends, a reported path that still has no file is a
  removed file. Proof: `test/documents-removed-file.spec.ts`.
- **No save writes over a text that the author did not see.** Each save
  reads the file first (`_checkFileBeforeSave`) and compares it with the text
  that the application last read from it or wrote to it, as Kate compares the
  digest of the file. Another text refuses the save with `disk-changed`, also
  before the watcher reports the change; "Overwrite" (`overwrite-disk-version`)
  is the word of the author. This holds for each save: the key, save all, the
  autosave, a close, a quit. The event of the application's own save finds the
  text that the save recorded, so no list of expected events exists.
- **What another program did to a file is a state, not a message.**
  `_diskStates` has `changed` or `removed` for the file of an open document,
  and each window keeps it (`document-tree-store.ts`, `diskStates`). While it
  holds, the pane of the document shows a bar with the actions
  (`win-main/DiskStateBar.vue`, as Kate and GNOME Text Editor do), a changed
  file is not autosaved over (as in VS Code), and the tab of a removed file is
  struck through. It ends when the document is saved or loaded, or when the
  file has its text again. A toast tells of it only when no pane of the window
  shows the document. Proof: `test/documents-remote-change-kept.spec.ts`,
  `e2e/changed-on-disk-save.spec.ts`.
- **A part of a file never replaces a document.** The watchdog reports a file
  when it has settled ([§31](workspace-service.md)), and
  `handleRemoteChange` drops a text whose file was written during the read:
  that write has its own event. A file that is empty then, of a document
  that had text, is a kept change (`changed`), also with `alwaysReloadFiles`:
  a slow program can still write the file, or a failed command emptied it and
  the editor has the only copy. The text that the program writes next is
  taken, while the author has typed nothing. Proof:
  `test/documents-remote-change-taken.spec.ts`,
  `test/fsal-watcher-events.spec.ts`, `e2e/rewritten-outside.spec.ts`.
- **A removed file closes nothing.** The watcher reports the removal of the
  file of a tab (`unlink`): another program removed or renamed it. The tab,
  the pane and the text stay, as in VS Code (`workbench.editor.closeOnFileDelete`
  is off there), with the state `removed`: a save writes the file again, or,
  for a document with a review, the save is refused and the bar offers
  "Save a copy…". The close of such a document is the author's, and asks only
  about unsaved text. The watcher follows the path through the removal: a
  file that is written again arrives as `add`, which the provider handles
  as a change. A rename of a folder above the file gives that watcher no
  event; the workspace index lists the folder, and its `listing-changed`
  message shows the removal and the return of each file that a tab or a
  loaded document holds. "Delete" in the application still closes the tabs.
  Proof: `test/documents-removed-file.spec.ts`,
  `test/fsal-watcher-events.spec.ts`.
- **Unsaved text of the author stays when its file changes.** The stored
  state holds the text that the author typed, or accepted from a review of a
  document that is closed now, and did not save. When another program changed
  the file before the next load (`driftedCollaboration`), the document loads
  with that text, as an open document keeps its text
  (`REMOTE_CHANGE_KEPT_CHANNEL`): the file has the state `changed`, or
  `removed` when it is gone, a review is frozen, the annotations keep their
  anchors, and a save is refused with `disk-changed`, or under a review with
  `disk-changed-under-review`,
  until the author loads the file or reapplies or discards the review. A
  review with a proposal opens on the file. A kept change of a document with
  a review (`RemoteChangeKeptBroadcast.frozenReview`) offers "Load from
  disk", "Show the review" and "Save a copy…". While the document is closed,
  the Annotations view names it (`WorkspaceCollaborationListing.unsaved`: state
  with a review whose working text is not the text of its fence) and
  offers to open it. Proof: `test/documents-quit-with-review.spec.ts`,
  `e2e/accepted-text-of-closed-document.spec.ts`.
- **The provider watches the file of each loaded document.** The watcher of
  the documents provider follows the paths of the tabs and of each loaded
  document (`syncWatchedFilePaths`, called at each load and unload). It
  states the whole list (`FSALWatchdog.watchOnly`), and the watchdog holds
  that list itself: the `getWatched` of chokidar gives the entries of
  chokidar, folders among them, and is no answer to what was asked for. A
  review loads a document that no tab shows, and a change of its file
  freezes the review and sends the message of a kept change as for a
  document in a tab. Proof: `e2e/accepted-text-of-closed-document.spec.ts`.
- **A change of the file goes into the open document as an edit.** When
  another program writes the file of a document without unsaved text,
  `_takeFileText` replaces the text of the loaded document through the same
  updates as an edit of an editor, under the lock under which it saw that no
  text is unsaved. It does not drop the document and load a new one: an
  editor sends a letter for the text that it has, and a document that begins
  at version 0 again has no place for that letter. The provider cannot know
  of a letter that is still on its way; as an edit, the outside change and
  the letter are both in the document, which then has unsaved text. The undo
  steps, the caret and the scroll position of each editor stay too. "Load
  from disk" is the same edit for a document with unsaved text, and one step
  of the undo history ([§35](undo-steps.md)): an undo brings the text of the
  author back, and the document is changed on disk again. Proof:
  `test/documents-remote-change-taken.spec.ts` (#309),
  `test/undo-load-and-review.spec.ts` (#345).
- **A reload keeps the place of the author.** A load into an editor that
  shows its document (`MarkdownEditor.loadDocument`: a setting that makes the
  extensions again) maps the caret, the
  scroll position and the folds through the changes from the shown text to
  the new text, and leaves the focus where it is. `boundedChangesBetween`
  (`common/util/text-changes.ts`) gives the changes: a line diff, then a
  character diff in each replaced run of lines, each with a fixed limit of
  edits; above the limit of the line diff each place goes to the start of
  the text. A program that writes an open document again and again (a
  recorder of a conversation) therefore does not move the view and does not
  take the keys of the author. Only the first load of an editor takes the
  focus. Proof: `e2e/remote-change-keeps-place.spec.ts`,
  `test/text-changes.spec.ts`.
- **"Close anyway" at a window close offers no proposal for a save.** The
  buffer of a document with an undecided proposal takes the text of the
  file; the review and its working text stay in the stored state. `pullUpdates`
  tells only an editor whose pane shows the path to load its document
  again, so the editor of a closing window does not load the document a
  second time. `closeWindow` removes a window only when none of its
  documents is loaded.
- **A move finishes when its review state cannot follow.** A rename, a move
  and a folder rename move each document id and offer the link update when
  the stored state cannot be written at the new path. The author gets one message
  that names the file and the cause; the state stays at the old path, where
  the Annotations view names it.
- **A save whose file cannot be read again is refused.** The reason is
  `saved-not-refreshed`: the text is on disk, the document keeps the
  modification time of its last read, and the message names the cause.
- **A message has a list of actions.** `showToast` takes each action of a
  message (`ToastAction`), and the notification center shows the same list.
  A save that is refused because the file changed on disk under a review
  offers "Load from disk" and "Show the review", which opens the
  Annotations view (`common/util/save-refusal-action.ts`).
- **The window owns the message of a changed file that cannot be read.**
  `App.vue` shows one message with "Load from disk" for the document, not
  one for each pane or tab that shows it.
- **A save always has a document.** The editor that holds the focus saves.
  When no editor of the window holds it (the focus is on a message, in the
  file manager or in a sidebar), the save is for the active document of the
  pane that the author used last (`isForThisDocument` in `MainEditor.vue`).
- **A save holds the edits of its editor.** The request has the confirmed
  version of the editor and its unconfirmed updates (`unconfirmedEdits`), as
  a push has. The document takes them and the file is written under one hold
  of the document lock (`saveEditorText`), so a save does not wait for a
  push. The authority follows the CodeMirror collaboration example: it moves
  updates made at an earlier version over the later ones and drops those
  that it took before (`rebaseUpdates`), so the same update can arrive in a
  push and in a save, in either order. An editor confirms its updates only
  when it pulls them. A version that the document has no history for is a
  lost session (`session-lost`): nothing is written, and the editor loads
  the document again. A command that acts on open documents without one
  editor that sends it (save all, the closes of tabs, print, export, Fix
  all) has the edits of each editor of its window (`windowEdits`), and the
  main process takes them first (`takeWindowEdits`), so it acts on the text
  that the author sees. Proof: `test/document-edit-protocol.spec.ts`,
  `e2e/save-after-typing.spec.ts`.
- **A refused action of the Annotations view is shown.** An action of the
  view on one document ("Resolve all", "Clear resolved", "Accept all", the
  recovery of a review) that the main process rejects shows the cause with
  the name of the document. An action on each document of the workspace
  goes on after a refused document and shows each refusal
  (`WorkspaceBulkOutcome`, `pinia/document-collaboration-store.ts`). Proof:
  `e2e/annotation-bulk-refused.spec.ts`.
- **Proof:** `test/documents-move-identity.spec.ts`,
  `test/documents-removed-file.spec.ts`,
  `e2e/external-delete-unsaved.spec.ts`,
  `test/documents-quit-with-review.spec.ts`,
  `test/documents-edit-collaboration.spec.ts`,
  `e2e/quit-with-open-review.spec.ts`,
  `test/documents-refused-close.spec.ts`,
  `test/documents-refused-save.spec.ts`, `test/save-refusal-toast.spec.ts`,
  `test/unreadable-collaboration-state.spec.ts`,
  `test/collaboration-state-of-no-document.spec.ts`,
  `test/collaboration-store.spec.ts`,
  `e2e/rename-annotated-document.spec.ts`,
  `e2e/review-persistence-failure.spec.ts`, `e2e/refused-save.spec.ts`,
  `e2e/refused-save-changed-on-disk.spec.ts`, `e2e/window-close.spec.ts`,
  `e2e/reload-failure.spec.ts`, `e2e/move-with-unwritable-review-state.spec.ts`,
  `test/fsal-watcher-events.spec.ts`.
