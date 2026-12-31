/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        askExportAnyway
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Asks whether to export documents with references that
 *                  have no target, as Visual Studio Code asks whether to
 *                  debug a program with errors ("Debug Anyway").
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import { type BrowserWindow, dialog } from "electron";

/** A native dialog does not scroll: it names this many, as in VS Code. */
const MAX_NAMED = 10;

/**
 * @param   {BrowserWindow}      win         The window to attach to
 * @param   {string[]}           references  One line for each reference
 *
 * @return  {Promise<boolean>}               Whether the author exports all the same
 */
export default async function askExportAnyway(
  win: BrowserWindow,
  references: string[],
): Promise<boolean> {
  const named = references.slice(0, MAX_NAMED);
  if (references.length > named.length) {
    named.push(trans("… and %s more", references.length - named.length));
  }
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    buttons: [trans("Export anyway"), trans("Cancel")],
    defaultId: 0,
    cancelId: 1,
    title: trans("Undefined references"),
    message:
      references.length === 1
        ? trans("One reference has no target. The export will show its key in place of it.")
        : trans(
            "%s references have no target. The export will show their keys in place of them.",
            references.length,
          ),
    detail: named.join("\n"),
  });
  return response === 0;
}
