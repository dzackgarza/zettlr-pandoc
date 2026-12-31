/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TeX command autocomplete
 * CVM-Role:        Autocomplete Plugin
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Completes a TeX command with the commands of the packages
 *                  that the document loads and with its own macros, which the
 *                  language server knows. Markdown, LaTeX and YAML documents
 *                  have it, also in a front matter.
 *
 * END HEADER
 */

import {
  autocompletion,
  type CompletionResult,
  type CompletionSource,
} from "@codemirror/autocomplete";
import { texCommandStart } from "@common/language-server/completion-start";
import { completionSourceOf } from "./completion-presentation";
import { serverCompletion } from "./server-completion";

const VALID_FOR = /^\\[A-Za-z@]*$/u;
const commands = serverCompletion("LaTeX", texCommandStart, VALID_FOR);

export const texCommandCompletionSource: CompletionSource = (ctx) => {
  const from = commands.applies(ctx);
  // The list opens by itself after the first letter of the command.
  if (from === false || (!ctx.explicit && ctx.pos - from < 2)) {
    return null;
  }
  return commands.entries(ctx, "").then((entries): CompletionResult | null =>
    // No commands: this place is code or a comment.
    entries.length === 0
      ? null
      : {
          from,
          options: entries.map((entry) =>
            completionSourceOf(entry) === "Macro" ? { ...entry, boost: 50 } : entry,
          ),
          validFor: VALID_FOR,
        },
  );
};

/** Standalone completion UI for non-Markdown editors. */
export const texCommandAutocomplete = autocompletion({
  activateOnTyping: true,
  selectOnOpen: true,
  closeOnBlur: true,
  maxRenderedOptions: 20,
  override: [texCommandCompletionSource],
  defaultKeymap: false,
});
