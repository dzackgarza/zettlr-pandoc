/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Paste without style
 * CVM-Role:        Utility Functions
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Paste without style of the editor. Cut, Copy and Paste are
 *                  the clipboard events of the editor (the Edit menu roles,
 *                  the keys of the platform).
 *
 * END HEADER
 */

import { type EditorView } from "@codemirror/view";
import { reportError } from "@common/util/error-reporting";
import { documentOf } from "../plugins/editor-document";
import { keepSelection } from "./kept-selection";

/**
 * Explicitly paste the plain text from the clipboard.
 *
 * @param   {EditorView}  view  The view
 */
export function pasteAsPlain(view: EditorView): void {
  const place = keepSelection(documentOf(view));
  navigator.clipboard.readText().then(
    (text) => {
      if (text === "") {
        place.release();
      } else {
        place.replace(text, { userEvent: "input.paste", scrollIntoView: true });
      }
    },
    (err) => {
      place.release();
      reportError(err);
    },
  );
}
