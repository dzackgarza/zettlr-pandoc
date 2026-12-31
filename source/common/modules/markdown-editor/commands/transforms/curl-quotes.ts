/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TextTransform
 * CVM-Role:        CodeMirror command
 * Maintainer:      Wang Yile
 * License:         GNU GPL v3
 *
 * Description:     This plugin contains a single text transformer that converts
 *                  straight quotes to curly (smart) quotes based on the user's
 *                  configured Magic Quotes settings.
 *
 * END HEADER
 */

import { configField } from "../../util/configuration";
import { INLINE_MARK } from "./prose-text";
import { replaceMatches, transformSelectedText } from "./transform-selected-text";

// Characters that indicate the next quote should be an opening quote.
// Reused from autocorrect.ts handleQuote logic.
const START_CHARS = "\\s([{\\-\u2013\u2014/\\\\";

/**
 * Convert straight quotes to curly (smart) quotes, using the user's configured
 * Magic Quotes characters. This is the inverse of `straightenQuotes`.
 *
 * @return  {StateCommand}       A `StateCommand` that curls straight quotes.
 */
export const curlQuotes = transformSelectedText(function* (selected) {
  const { primary, secondary } = selected.state.field(configField).autocorrect.magicQuotes;
  for (const [quote, pair] of [
    ['"', primary],
    ["'", secondary],
  ]) {
    const [open, close] = pair.split("\u2026");
    const opening = new RegExp(`(?<=(?:^|[${START_CHARS}])${INLINE_MARK}*)${quote}`, "g");
    const closing = new RegExp(`(?<!(?:^|[${START_CHARS}])${INLINE_MARK}*)${quote}`, "g");
    yield* replaceMatches(selected, opening, () => open);
    yield* replaceMatches(selected, closing, () => close);
  }
});
