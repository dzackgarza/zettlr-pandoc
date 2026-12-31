/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Citation and cross-reference Autocomplete
 * CVM-Role:        Autocomplete Plugin
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Completes what the author cites after an `@`: a work of the
 *                  bibliography of the document, or a label of the workspace.
 *                  The language server knows both and gives them in one answer.
 *
 * END HEADER
 */

import { CITATION_KEY, citationStart } from "@common/language-server/completion-start";
import { workEntry } from "./citations";
import { labelEntry } from "./references";
import { serverCompletion } from "./server-completion";

export const citing = serverCompletion(
  "Ref",
  citationStart,
  CITATION_KEY,
  (option, { view }, document) => {
    if (option.zettlrSource === "Cite") {
      return workEntry(option);
    }
    // Only a label has data. In a wikilink, the answer has the documents too.
    const { data } = option.item;
    return data === undefined ? null : labelEntry(option, data, view, document);
  },
);
