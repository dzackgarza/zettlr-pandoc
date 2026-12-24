/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The place of the reveal.js of a deck export
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The reveal.js template of Pandoc reads reveal.js, its
 *                  styles, its themes and its plugins under the Pandoc
 *                  variable `revealjs-url`. Without that variable Pandoc
 *                  names a server of the network, and an export that embeds
 *                  its resources reads reveal.js from that server while it
 *                  exports. The application brings a copy of reveal.js
 *                  (`scripts/export-revealjs.js`) and names its folder, so
 *                  a deck export needs no network: Pandoc embeds the files
 *                  of that folder, and a deck that embeds nothing loads
 *                  them from it.
 *
 * END HEADER
 */

import { parseReaderWriter } from "@common/pandoc-util/parse-reader-writer";
import { pathToFileURL } from "url";
import { variablesOf } from "./export-math";

/** The writer of Pandoc whose template reads reveal.js. */
export const REVEALJS_WRITER = "revealjs";
/** The Pandoc variable under which the reveal.js template reads reveal.js. */
export const REVEALJS_URL_VARIABLE = "revealjs-url";

/**
 * Names the reveal.js of the application in the defaults of a reveal.js
 * export. The defaults of another writer stay as they are.
 */
export function setRevealJsPlace(
  defaults: Record<string, unknown>,
  revealJsDirectory: string,
): void {
  const writer = parseReaderWriter(defaults.writer as string).name;
  if (writer !== REVEALJS_WRITER) {
    return;
  }
  defaults.variables = {
    ...variablesOf(defaults),
    [REVEALJS_URL_VARIABLE]: pathToFileURL(revealJsDirectory).href,
  };
}
