/**
 * The Emacs input mode. Its page keys turn pages as those of the editor do, so
 * that what the caret comes to stays drawn: the package binds the commands of
 * CodeMirror itself, whatever keys the editor has.
 */

import type { Extension } from "@codemirror/state";
import { EmacsHandler, emacs } from "@replit/codemirror-emacs";
import { cursorPageDown, cursorPageUp, selectPageDown, selectPageUp } from "../commands/page-moves";

EmacsHandler.bindKey("PageDown|C-v|C-Down", {
  command: "goOrSelect",
  args: [cursorPageDown, selectPageDown],
});
EmacsHandler.bindKey("PageUp|M-v|C-Up", {
  command: "goOrSelect",
  args: [cursorPageUp, selectPageUp],
});
EmacsHandler.bindKey("S-C-Down", selectPageDown);
EmacsHandler.bindKey("S-C-Up", selectPageUp);

export function emacsPlugin(): Extension {
  return emacs();
}
