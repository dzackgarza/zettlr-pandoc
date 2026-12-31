# 24. A workspace whose folder is missing

- **A folder that does not exist leaves the configuration.** At start the
  config check (`rootPathsOnDisk`, `config/root-paths.ts`) removes a
  workspace or an open file whose path gives `ENOENT`.
- **A folder that the filesystem cannot examine stays.** A failed mount or a
  parent folder without search permission (`EACCES`) is not a removed folder.
  The workspace stays in the configuration, and the index lists it as missing
  (`deadWorkspaces`): a root descriptor with `dirNotFoundFlag`, no children,
  no watcher, no ignore rules. The other workspaces load. An open file that
  cannot be examined stays in the configuration and is not loaded.
- **A workspace whose rules file cannot be read is missing too.** Without its
  `.zettlrignore` the index does not know which paths the author hid ([§10](file-filters.md)), so
  it lists none of them. Each missing workspace keeps its causes in
  `deadWorkspaces`; its root descriptor has them in `metadataProblems`
  (source `directory` or `rules`), and the row shows them ([§19](unreadable-files.md)). A rules file
  that becomes unreadable while the app runs does the same at the next read
  of the rules (`readIgnoreSources` → `loseWorkspace`: `unlink` for each
  listed path, `change` for the root), so a rule change of another workspace
  still applies.
- **The rules file of a missing workspace is not written.** Its text is not
  known, so `editRulesFiles` refuses a change for it, and the File filters
  window shows the cause in place of its field.
- **"Check for directory …" loads it.** The context menu item
  (`menu.rescan_dir`) runs the command `rescan-dir`, which asks
  the index for `load-missing-workspace`. While the folder cannot be read, the command
  throws with the cause, and the dispatcher shows it ([§15](failed-commands.md)); so does a rules
  file that still cannot be read. When both can be read, the index watches the
  folder, applies its rules, and then publishes `addDir` and `add` for each
  listed path, so each window shows the workspace with its files and no path
  that a rule hides.
- **A window holds the folders that it shows, and nothing else of the
  workspaces.** `useFolderChildren` (`pinia/workspace-store.ts`) has the
  children of each folder that a component names: the tree names its open
  folders. The list shows a folder at every depth, which `useFolderTree`
  (`pinia/folder-tree.ts`) reads with one request. `useDescriptor` has one
  path: `undefined` before its first read, `null` when it is not on disk.
  Two components that name the same path share one read (`LiveReads`), and
  the last one that leaves drops it. A search or a decision over all files
  is a request to the index (`find-paths`, `list-files`,
  `get-project-info`), because a window cannot answer it. `find-paths`
  does not keep the author waiting for the index of a large workspace: it
  sends the matches that are known, then those that the index finds, and the
  answer ends the search (`FoundPaths.complete`). The tree says that it is
  searching until then, so an empty tree with "No results" always means that
  there are none. A query that nobody shows any longer is cancelled. Proof:
  `test/workspace-live-reads.spec.ts`, `test/workspace-index-folders.spec.ts`.
- **A notification names what changed, and the window reads that again.**
  `folders-changed` has the folder of each path that came, went or changed.
  The window reads only those of its folders. A folder that changes during
  its read is read once more, so an answer from before the change does not
  stay. `workspace-indexed` reads each value again, because an index can
  replace all of them. A read that fails is in the log, and the last good
  value stays. No row has a listener. Proof: the same specs and
  `e2e/file-tree-listeners.spec.ts` (the listener count of each channel,
  read from the `ipcRenderer` of the preload through CDP).
- **The rows of the tree and of the list are one flat array.** `explorerRows`
  (`file-manager/util/explorer-rows.ts`) gives them in order, each with its
  depth and its parent row, and `vue-virtual-scroller` holds in the document
  only the rows in view. So a row can leave the document while it is
  selected, dragged or renamed: state of a row belongs to its path and not to
  its component. A name field that opens for a row out of view asks its
  surface to show the row first (`setRowRevealer`,
  `file-manager/util/name-fields.ts`). `position: sticky` does not work on
  such a row; the tree shows the folder of the first row in view as a pinned
  row of its own. Proof: `test/explorer-rows.spec.ts`,
  `e2e/file-tree-listeners.spec.ts`, `e2e/file-list-row-children.spec.ts`.
- **The tree shows the active document at the start.** The window opens
  each folder from the workspace to the active document of a pane
  (`maybeUncollapseDirectories`, `pinia/document-tree-store.ts`). Code that
  needs the workspace of a path reads the open workspaces from the
  configuration, which a window has from its start. Proof: `e2e/tree-reveals-active-document.spec.ts`.
- **A shortcut for a row** goes through the `shortcut` listener of
  `FileManager.vue`: "New directory…" opens the name field of the selected
  folder. Proof: `e2e/file-tree-listeners.spec.ts`.
- **Proof:** `e2e/missing-workspace.spec.ts`,
  `e2e/unreadable-workspace-rules.spec.ts`,
  `test/fsal-deleted-directory.spec.ts`.
