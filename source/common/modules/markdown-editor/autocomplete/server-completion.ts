/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        serverCompletion
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     An autocomplete plugin whose entries the language server
 *                  knows. The editor asks once at a place, and filters the
 *                  answer while the author types.
 *
 * END HEADER
 */

import type { Completion } from "@codemirror/autocomplete";
import { LanguageServerEnded } from "@common/modules/language-client/language-server-ended";
import { reportError } from "@common/util/error-reporting";
import { languageDocument } from "../plugins/language-document";
import type { AutocompletePlugin } from ".";
import type { CompletionSourceName } from "./completion-presentation";

/**
 * @param   {CompletionSourceName}  source    The name of the entries in the list
 * @param   {Function}              startOf   Where the text to complete starts in a line before the cursor
 * @param   {RegExp}                validFor  The texts for which the answer has every entry
 */
export function serverCompletion(
  source: CompletionSourceName,
  startOf: (lineBefore: string) => number | null,
  validFor: RegExp,
): AutocompletePlugin<Promise<Completion[]>> {
  return {
    source,
    applies(ctx) {
      const { text, from } = ctx.state.doc.lineAt(ctx.pos);
      const start = startOf(text.slice(0, ctx.pos - from));
      return start === null ? false : from + start;
    },
    async entries(ctx) {
      try {
        return (await ctx.state.facet(languageDocument)()?.completions(ctx.pos)) ?? [];
      } catch (error) {
        // The author's next letter asks the next server.
        if (!(error instanceof LanguageServerEnded)) {
          reportError(`Could not complete (${source})`, error);
        }
        return [];
      }
    },
    validFor,
    fields: [],
  };
}
