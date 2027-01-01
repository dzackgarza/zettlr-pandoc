# 26. Commands, keys and menu items

- **The command registry owns each key.** `common/commands/command-registry.ts`
  gives each command its default key; `config.shortcuts` changes it. The
  application menu (`withRegisteredAccelerators`,
  `menu/registered-accelerators.ts`), the editor keymaps, the context menus
  (`context-menu/menu-accelerator.ts`), the launcher rows and the Shortcuts
  table of the Preferences read the configured key
  (`getConfiguredShortcut`). A menu template that states a key that no
  command owns is refused. A new item that runs a command takes its key
  from the registry; no surface types a key.
- **A command can have further keys.** `secondaryKeybindings` of a
  registration are keys that run the command beside its default key, as
  `secondary` does in Visual Studio Code: Zoom in has `Mod-+` and `Mod-=`, one
  key of a US keyboard (#359). The menus and the Preferences show the default
  key. A menu item has one key in Electron, so each further key is an item
  that is not shown and keeps its accelerator
  (`acceleratorWorksWhenHidden`); the main window runs all of them itself
  (`window-keys.ts`). The conflict check knows these keys. A key
  that the author binds stands for all of them. Proof:
  `test/command-registry.spec.ts`, `test/menu-file-navigation.spec.ts`.
- **One table says what an editor command does.**
  `markdown-editor/commands/registered-commands.ts` maps each id of an editor
  command to its handler, and the compiler refuses an id without one. The
  keymaps, the menus and the launcher all run a command by its id, so a command
  cannot work from one of them and be missing in another (#301). A new command
  needs its entry in the registry and in this table.
- **The launcher lists every command, and a setting never acts.** It shows the
  items of the menu, then the editor commands that no menu item runs (folding,
  transformations), then the settings. Of equal matches the shorter name comes
  first, as in fzf. Capitals never decide a match, as in Kate: fzf's own default
  hides "Fold all" from "Fold All", so every fuzzy list goes through
  `common/util/fuzzy-search.ts`, which has no such option (#313). A shortcut setting opens the table of the Preferences with
  its search field filled and focused, as "Configure Keybinding" of Visual Studio
  Code does. A key records only after the author chose Edit: the row must not
  focus the Edit button, because the Enter that opened it would press it. Proof:
  `test/command-launcher.spec.ts`, `e2e/command-launcher.spec.ts`.
- **No two commands share a key.** `getCommandConflicts` compares keys in
  the normal form of CodeMirror (`Mod-C` and `Mod-Shift-c` are one key)
  across the scopes.
- **The window runs the command of a key at the key.** The main window gets a
  key before the application menu does, so it runs the command itself
  (`listenForWindowKeys`, `win-main/util/window-keys.ts`), as Visual Studio
  Code does, whose menu only shows the keys (`registerAccelerator: false`). A
  command whose menu item sends a name to the window has that name in the
  registry (`shortcut`), and each listener takes the name from
  `onWindowShortcut` (`common/util/window-shortcuts.ts`), whether a key, a menu
  item or a gesture sent it. A key that went through the menu would come back
  from the main process while the next letters are already in the old document
  (#297). Other windows keep the keys of the menu. Proof:
  `test/menu-file-navigation.spec.ts`.
- **From the key on, no letter reaches the place that the author left.** A
  change that gives the keyboard to another document, field or dialog runs in
  `holdKeys` (`common/util/type-ahead.ts`): the keys pressed until it ended go,
  in their order, to the place that then has the keyboard, as in the typeahead
  of Vim. A request to the main process that can make another document the
  active one goes through `changeDocuments`
  (`common/util/change-documents.ts`), which also waits for the messages that
  the main process sent before its answer and for a window that the request
  opened. What must come before the first
  letter (the focus of a pane, a jump to a line) belongs inside the change. A
  new panel or dialog that takes the keyboard after an answer or a timer does
  the same, with `keyboardIn` for the field that takes it. The author ends a
  wait for a field or an answer with Escape or a press of the mouse. Proof:
  `e2e/typed-letters-after-switch.spec.ts`.
- **The document that the author opened has the keyboard.** The message about
  the active document says whether the author opened it or went to it
  (`takesKeyboard` of ACTIVE_FILE: `openFile`, `navigateBack`,
  `navigateForward`), and then its pane takes the keyboard (`focusPane`),
  whatever field had it. This is `preserveFocus` of Visual Studio Code from
  the other side. A document that comes to the front because another one
  closed or lost its file leaves a field alone that the author types in.
  Escape in a side bar gives the keyboard to the document (`leaveSideBar`), as
  in the IDEs of JetBrains, unless a field or a menu has its own use for the
  key. A side bar, or a view of it, that goes away with the keyboard in it does
  the same. Find, Replace, Go to line and Save act on the active document when no
  editor has the keyboard (`isForThisDocument`). Proof:
  `e2e/typed-letters-after-switch.spec.ts`.
- **One action, one handler, from each entry point.**
  - The Insert, Format and Edit items of the context menus of the editor
    and of a table cell are the items of the application menu
    (`common/commands/editing-menu-items.ts`): the same id, label, command
    and table size. Copy during a review gives the CriticMarkup of Edit →
    Copy.
  - "Close all tabs" and "Close other tabs" are main-process commands
    (`close-all-tabs`, `close-other-tabs`). They close one tab after the
    other through `closeFile`, so the author answers about one document at
    a time and a cancel stops the rest. `closeFile` refuses a pinned tab
    before it asks or unloads. "Close other tabs" keeps the pinned tabs;
    "Close all tabs" closes them too.
  - A split is a command: `split-right` (Mod-\) and `split-down`, in the View
    menu, the menu of a tab and the launcher. It shows the active document in
    the new pane too, at the same place, and the keyboard goes there, as in
    Visual Studio Code. A tab dropped on the edge of a pane moves there.
  - A press of the mouse on a button leaves the keyboard in the text
    (`register-keyboard-place.ts`), as the actions of Visual Studio Code do: it
    prevents the default of `mousedown`. Tab still reaches the button. What
    needs the keyboard, a field or a list, takes it itself. The same holds for a
    field of a document and the buttons and options beside it (the search bar,
    the note of a proposed change), and for the workspace search, which is a
    `role="search"`: as in the search of Visual Studio Code, the next letters go
    on in the field (#362). Such a field is not blurred by the press, so a
    button that needs its text takes it along. The chrome of the
    window (toolbar, menu bar, status bar, activity bar, notifications)
    prevents the default on its whole surface, so a field keeps the keyboard
    too.
  - A press beside the text of an editor leaves the keyboard in the text too
    (`plugins/press-beside-text.ts`). CodeMirror makes its scrolled element
    focusable, so that element would take the keys. A press on a gutter keeps
    the caret; a press on the empty margin puts it into the line beside it, as
    in Visual Studio Code.
  - What is drawn in place of source and edited there is made of the lines of
    the document, with decorations and block wrappers
    (`renderers/render-yaml-frontmatter.ts` for the Properties card), not of an
    editor of its own. Another editor has another caret, undo history and
    keymap, so the status bar, Page Down, Vim and Undo miss the text in it. The
    title of the card folds its lines with the fold state of CodeMirror, as the
    arrow in the gutter does, and the caret stays where it is. The cells of a
    table are the exception: their editors share the document and its keys.
  - A closed tab gives its pane to the tab that the author used last before
    it (`focusRecentEditorAfterClose` of Visual Studio Code).
  - New file and New directory ask for the name in the name field of the
    row, in the list and in the tree. A name field is keyed by the path of
    its row (`file-manager/util/name-fields.ts`), so it stays with its row
    while the rows change. The key of "Rename file" opens the field of the
    row of the active document (`openRowRenameField`).
  - New file… of the application menu starts in the folder that the author
    works in, as the actions "here" do (`resolveDirectoryHere`): the folder of
    the open file, or the one of the file manager when the author went there
    after the file (#358).
  - Reveal in the file browser goes through the command `reveal-path`
    (`revealPath`, `app/util/open-path.ts`): it opens the folder with the
    application of the desktop and rejects with the cause.
  - "Rescan directory" runs `rescan-dir` ([§24](missing-workspace.md)); Window → New directory…
    opens the name field of the selected folder only
    (`newDirectoryRequest`).
  - Previous file and Next file go through `navigatePaneHistory`
    (`markdown-editor/util/reference-navigation.ts`) from each entry
    point: the keys in the editor, the application menu, the mouse
    buttons and the swipe (`navigateHistory` in `App.vue`). The request
    carries the place of the caret in the editor that the pane shows, so
    the opposite move restores it, and a refusal shows one message. Proof:
    `e2e/menu-navigation-auxiliary-window.spec.ts`.
  - Follow link goes through `followLinkAt`
    (`markdown-editor/plugins/click-listeners.ts`) for a Mod-click and for
    the command `nav-follow-link` (`followLinkAtCursor`: the key F12 and
    File → Follow link). It follows a plain address, a Markdown link, a
    wikilink, a tag, a cross-reference and a footnote. The command takes
    the link around the caret, else the link that starts at the caret,
    else the link that ends at it; a caret on no link leaves the key to
    the next binding. An editor gives its openers of a wikilink and a tag
    as facets (`wikilinkOpener`, `tagOpener`); an editor without them (a
    table cell) follows no such link. Proof:
    `e2e/follow-link-key.spec.ts`.
  - A chip shows that it is a link. A chip that follows a link on a
    Mod-click (a reference chip, a wikilink chip) has the pointer cursor and
    a stronger tint under the pointer. While the Mod key is down and the
    pointer is in the editor, the editor has the class `cm-link-modifier`
    (`linkModifier`, `markdown-editor/plugins/link-modifier.ts`), and the
    chip under the pointer has an underline and the link colour of the
    theme. The hover tooltip of the link names its gestures
    (`linkGestureLine`, `tooltips/link-gesture.ts`): the Mod-click, and the
    click that shows the source while the chip is drawn. A new chip that
    follows a link has the same three things. Proof:
    `e2e/chip-link-affordance.spec.ts`.
- **The contract types each command and its handler.**
  `ApplicationIPCContract` (`commands/index.ts`) names each command of the
  `application` channel with its payload and its answer. The invoke of a
  window and `CommandProvider.run` in the main process check a call
  against it. The handler map of `CommandProvider` (`ApplicationHandlers`)
  has one handler for each command of the contract. A handler takes
  `ApplicationPayload<K>` and gives the answer of the contract, so the
  contract, the callers and the handler name one set of fields. Each other
  invoke channel registers its handlers through `handleInvokeChannel`,
  `handleFixedChannel` or `handleBareChannel`
  (`app/util/handle-ipc-channel.ts`), which take their types from the
  channel tables of `ipc-bridge.ts`. A handler map without a command of the
  contract, with a command that the contract does not name, or with a
  wrong answer does not compile. A message whose command has no handler is
  an error that names the channel and the command. A new invoke channel
  goes into a table and registers through one of these functions;
  `CommandProvider` registers `application` itself, because main-process
  code runs the same handlers through `run`. A command that a provider
  channel receives as a sent message (`get-citation-sync`,
  `abort-task`) is no invoke command, and the invoke handler of that
  channel throws for it. Proof: `e2e/file-duplicate.spec.ts`,
  `test/ipc-invoke-channels.contract.ts` and
  `test/ipc-invoke-handlers.contract.ts` (the typecheck).
- **The contract types each broadcast.** `IpcBroadcastContracts`
  (`source/types/renderer/ipc-bridge.ts`) names each channel on which the
  main process sends a window a message, with the arguments of the
  message. The table imports each type from its sender. `window.ipc.on`,
  `broadcastIPCMessage`, `sendIPCMessage`, `replyIPCMessage` and
  `tellMainWindows` check a channel and its arguments against it. A new
  sender uses one of these functions, not `webContents.send`. A new
  listener takes the arguments that the table declares, without an
  annotation. A channel with more than one message declares the union of
  its messages; `insert-table` is a channel of its own, as a shortcut is
  its name only. Proof: `test/ipc-broadcast-channels.contract.ts` (the
  typecheck).
- **The contract types each message that a window sends.**
  `IpcSendContracts` (the same file) names each channel of
  `window.ipc.send` with the arguments of its message.
  The table imports each type from the listener of its channel, and
  `window.ipc.send` checks a channel and its message against it. The main
  process registers such a listener with `onSendChannel` or
  `onceSendChannel` (`source/app/util/handle-ipc-channel.ts`), not with
  `ipcMain.on`: the listener takes the message that the table declares,
  without an annotation. Proof:
  `test/ipc-send-channels.contract.ts` (the typecheck).
- **The context menu of a word leaves nothing selected.** It selects the word
  under the pointer for its commands (Copy, Bold, Transform), unless the author
  pressed inside a selection. Escape, "Add to dictionary" and the other items
  that are about the word and not about the selection end it, with the caret
  where the author pointed. A correction puts the caret behind the corrected
  word. A selected word would be replaced by the next letter. The corrections
  lead the menu and the dictionary comes below them. Both follow LibreOffice
  Writer (`context-menu/default-menu.ts`, `test/spelling-context-menu.spec.ts`).
- **A context menu has the width of its labels.** `.application-menu` has
  `width: max-content`; `positionMenu` reads that width to put the menu
  where it fits, also at the right edge of the window.
- **Proof:** `e2e/window-shortcut-keys.spec.ts`,
  `e2e/editor-context-menu.spec.ts`, `e2e/tab-close-all.spec.ts`,
  `e2e/tab-close-others.spec.ts`, `e2e/file-list-create.spec.ts`,
  `e2e/rename-one-field.spec.ts`, `e2e/reveal-in-file-browser.spec.ts`.
