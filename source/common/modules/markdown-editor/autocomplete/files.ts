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

import type { Completion } from "@codemirror/autocomplete";
import { wikilinkStart } from "@common/language-server/link-start";
import { LanguageServerEnded } from "@common/modules/language-client/language-client";
import { reportError } from "@common/util/error-reporting";
import { languageDocument } from "../plugins/language-document";
import { type AutocompletePlugin } from ".";

export const files: AutocompletePlugin<Promise<Completion[]>> = {
  source: "File",
  applies(ctx) {
    // File autocompletion triggers as soon as we detect the start of a link
    const { text, from } = ctx.state.doc.lineAt(ctx.pos);
    const start = wikilinkStart(text.slice(0, ctx.pos - from));
    return start === null ? false : from + start;
  },
  async entries(ctx) {
    try {
      return (await ctx.state.facet(languageDocument)()?.completions(ctx.pos)) ?? [];
    } catch (error) {
      // The author's next letter asks the next server.
      if (!(error instanceof LanguageServerEnded)) {
        reportError("Could not complete the wikilink", error);
      }
      return [];
    }
  },
  // The answer holds every document, until the link ends.
  validFor: /^(?:(?!\]\]).)*$/,
  fields: [],
};
