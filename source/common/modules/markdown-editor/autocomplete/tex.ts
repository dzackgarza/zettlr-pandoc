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
import { isUsed } from "@common/language-server/used-first";
import type { ServerCompletion } from "@common/modules/language-client/completions";
import { completionSourceOf } from "./completion-presentation";
import { serverCompletion } from "./server-completion";
import { authoredCommands } from "./tex-commands";

const VALID_FOR = /^\\[A-Za-z@]*$/u;
const commands = serverCompletion("LaTeX", texCommandStart, VALID_FOR);

/**
 * The commands of the author come before the index of all packages: those that
 * the document uses, those that it defines, and those of the author's macros.
 */
function boostOf(entry: ServerCompletion, authored: ReadonlySet<string>): number {
  if (isUsed(entry.item)) {
    return 60;
  }
  if (completionSourceOf(entry) === "Macro") {
    return 50;
  }
  return authored.has(entry.label) ? 40 : 0;
}

export const texCommandCompletionSource: CompletionSource = (ctx) => {
  const from = commands.applies(ctx);
  // The list opens by itself after the first letter of the command.
  if (from === false || (!ctx.explicit && ctx.pos - from < 2)) {
    return null;
  }
  return Promise.all([commands.entries(ctx, ""), authoredCommands()]).then(
    ([entries, authored]): CompletionResult | null =>
      // No answer, or no commands: this place is code or a comment.
      entries === null || entries.length === 0
        ? null
        : {
            from,
            options: (entries as ServerCompletion[]).map((entry) => ({
              ...entry,
              boost: boostOf(entry, authored),
            })),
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
