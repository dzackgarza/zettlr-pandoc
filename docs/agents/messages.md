# 33. Messages and the keyboard

- **The keyboard follows an act of the author.** A window, a dialog or a
  panel takes the keyboard when the author asked for it with the key or the
  click just before. Work that ends later (an export, an index search, a
  delayed write, a review that arrives) takes nothing: letters go on into the
  text, and Ctrl+S saves it. VS Code has the same rule for its notifications,
  and the desktops have it for the windows of an application
  (`_NET_WM_USER_TIME`, Extended Window Manager Hints).
- **A result or a failure of the main process is a message.**
  `WindowProvider.showErrorMessage(title, message, details)` and
  `showMessage` (`windows/author-messages.ts`) show it beside the text. They
  have the contract of `window.showErrorMessage(message, ...items)` of VS
  Code: the promise gives the button that the author pressed, or `undefined`
  for a message that the author dismissed. A message that nobody answers
  waits, and so does the work behind it (`askExportAnyway`).
- **Each message reaches the notification center.** It goes to the main
  window that the author used last, when that window listens; one that loads,
  or loads again after a crash, gets the messages that it has not answered.
  A toast folds into the center, which keeps the title, the text, the
  `details` (the errors of TeX, a list of files), Copy and the buttons until
  the author dismisses it. When another window of the application has the
  keyboard, such as the preferences, that window shows the message too.
- **A failed export stays on the screen.** Other toasts leave it after some
  seconds. The message of an export with an error has `requireInteraction`,
  as the Notifications API of the web names it and as the sticky
  notifications of VS Code do it: it stays until the author closes it, and
  takes no keyboard. Its `tag` is the path of the document or the Project;
  the next export of the same one withdraws it
  (`WindowProvider.withdrawMessage`).
- **An error in a document has its place.** `errors` of a message are lines
  of their own, before the `details`. A click on `chapter.md:12` goes to that
  line, as a click in the problems panel of VS Code does
  (`setPlaceOpener`; a window without documents has only the text).
- **No new window for an error.** `dialog.showErrorBox` and a message box
  without an act before them stop the author, and `showErrorBox` stops the
  main process as well. A native dialog stays for a question that an act of
  the author asks (close with unsaved text, delete, rename onto a file), and
  where no window can show a message: the start, the end, and a window
  without a renderer ([§17](renderer-recovery.md)).
- **The result of an act comes to the front only for an author who waits for
  it.** `WindowProvider.authorActs` counts the keys and mouse buttons that go
  down; `authorActedSince` says whether there was one since the act, or
  whether the author went to another application. The exported file and the
  Project folder (`showResult`, `app/util/show-result.ts`) and the preview of
  a workspace edit (`CommandProvider.propose`) open by themselves until then.
  After that they wait in a message with a button.
- **The keyboard always has a place.** Chromium leaves it nowhere when the
  element that has it is removed, hidden or disabled, and after a press of the
  mouse on something that takes no keys, such as a tab or a row of the
  outline. Every later key is lost then. One place in the code repairs that
  for all windows: `common/util/keyboard-place.ts`, which
  `window-register/register-keyboard-place.ts` tells of each move. The
  keyboard goes back to the last element that had it since it was in a
  document, as at the end of an HTML dialog, and else to the document that the
  author used last (`setKeyboardHome` of the main window). It waits for the
  release of the mouse, for a change that runs in `holdKeys`, and for text
  that the author selects outside the documents. In a window without
  documents, such as the preferences, only an element that goes away gives the
  keyboard back. So a dialog, a menu, a
  popover or a command gives nothing back by itself: a repair in one of them
  leaves the next one broken (#274, #324, #347). `ModalFocus` around a dialog
  with a layout of its own keeps the Tab key inside it and holds the keys
  while it opens and closes.
- **Proof:** `test/author-messages.spec.ts`, `test/show-toast-action.spec.ts`,
  `test/show-result.spec.ts`, and in the assembled app
  `e2e/pdf-export.spec.ts` (the author types while an export ends with TeX
  errors), `e2e/project-export-failure.spec.ts` and
  `e2e/keyboard-returns-to-text.spec.ts`.
