/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tags Autocomplete
 * CVM-Role:        Autocomplete Plugin
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Completes a tag with the tags of the workspace, which the
 *                  language server knows.
 *
 * END HEADER
 */

import { tagStart } from "@common/language-server/completion-start";
import { serverCompletion } from "./server-completion";

/** The answer holds every tag, until the tag ends. */
export const tags = serverCompletion("Tag", tagStart, /^[^\s[\](){}]*$/);
