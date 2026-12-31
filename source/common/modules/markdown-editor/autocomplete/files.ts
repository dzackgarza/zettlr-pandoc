/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Files Autocomplete
 * CVM-Role:        Autocomplete Plugin
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Completes the target of a wikilink with the documents of the
 *                  workspace, which the language server knows.
 *
 * END HEADER
 */

import { wikilinkStart } from "@common/language-server/completion-start";
import { serverCompletion } from "./server-completion";

/** The answer holds every document, until the link ends. */
export const files = serverCompletion("File", wikilinkStart, /^(?:(?!\]\]).)*$/);
