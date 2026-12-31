/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Table of Contents field
 * CVM-Role:        Extension
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The table of contents of a Markdown document, from the
 *                  headings that the language server reads. The identifier of
 *                  each heading is the identifier that Pandoc's Markdown reader
 *                  gives it (#203).
 *
 * END HEADER
 */

import { serverValue } from "./server-value";

/** The delay of the outline of VS Code. */
const OUTLINE_DELAY = 350;

export const tableOfContents = serverValue(
  async (document) => await document.tableOfContents(),
  OUTLINE_DELAY,
);
