/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Statistics Field
 * CVM-Role:        Extension
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The word and character counts of a Markdown document, which
 *                  the language server counts.
 *
 * END HEADER
 */

import { serverValue } from "./server-value";

// The amount of time in milliseconds to wait before triggering word counting
const WORD_COUNT_DELAY = 750;

export const textStatistics = serverValue(
  async (document) => await document.statistics(),
  WORD_COUNT_DELAY,
);
