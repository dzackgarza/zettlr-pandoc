/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Autocorrect
 * CVM-Role:        Utility Function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This is the autocorrect plugin, but since it basically just
 *                  consists of commands, we added it to the commands folder.
 *
 * END HEADER
 */

import { insertNewlineAndIndent, isolateHistory } from "@codemirror/commands";
import { insertNewlineContinueMarkup } from "@codemirror/lang-markdown";
// The autocorrect plugin is basically just a keymap that listens to spaces and enters
import { type ChangeSpec, EditorSelection, type StateCommand } from "@codemirror/state";
import { type Command, type EditorView } from "@codemirror/view";
import { configField } from "../util/configuration";
import { isTypedProse } from "../util/construct-at";

// These characters can be directly followed by a starting magic quote
const startChars = " ([{-–—\n\r\t\v\f/\\";

/** White space, and the brackets, quotes and emphasis signs that may open a word. */
const WORD_START = /(?:^|\s)["'“‘„‚«‹([{*_]*$/u;

/**
 * Whether a key of the table that ends a word begins inside it, as `m2` does in
 * `item2` and `1/2` in `src/1/2`. LibreOffice Writer replaces an entry only if
 * white space stands before it, apart from opening quotes and brackets
 * (`SvxAutocorrWordList::WordMatches`), and so leaves each name and path alone.
 * A unit after its number is a word of its own too: `10km2`. Dashes, dots
 * and signs close a word, but not where a path goes on, as in `src/...`.
 */
function beginsInWord(before: string, key: string): boolean {
  if (!/^[\p{L}\p{N}]/u.test(key)) {
    return /[/\\]$/u.test(before);
  }
  const number = /^\p{L}/u.test(key) ? /\d[\d.,]*$/u : /$/u;
  return !WORD_START.test(before.replace(number, ""));
}

/**
 * Replaces the text before each place by its entry in the table of
 * replacements, where the author types prose.
 */
function replaceBefore(view: EditorView, places: readonly number[]): void {
  const { state } = view;
  // The config field is only present in the main editor, not in the assets
  // manager code editors or elsewhere.
  const autocorrect = state.field(configField, false)?.autocorrect;
  if (autocorrect === undefined || !autocorrect.active) {
    return;
  }

  // The longest key that fits is the one that was typed.
  const replacements = [...autocorrect.replacements].sort((a, b) => b.key.length - a.key.length);
  const changes: ChangeSpec[] = [];
  for (const to of places) {
    const line = state.doc.lineAt(to);
    const typed = state.sliceDoc(line.from, to);
    const replacement = replacements.find(({ key }) => typed.endsWith(key));
    if (replacement === undefined) {
      continue;
    }
    const { key, value } = replacement;
    const from = to - key.length;
    if (
      (autocorrect.replacePartsOfWords || !beginsInWord(state.sliceDoc(line.from, from), key)) &&
      isTypedProse(state, from, to)
    ) {
      changes.push({ from, to, insert: value });
    }
  }

  if (changes.length > 0) {
    // Isolate the transaction in the undo-history so that a user
    // can override the replacement without removed the space/newline
    view.dispatch({ changes, annotations: isolateHistory.of("full") });
  }
}

/**
 * Runs a command that types white space at the carets, and then replaces the
 * words that it ended. In this order the replacement comes after the white space
 * in the undo history, and one undo takes back the replacement alone.
 */
function endWords(view: EditorView, type: StateCommand): boolean {
  let ends: number[] = [];
  const typed = type({
    state: view.state,
    dispatch(tr) {
      ends = tr.startState.selection.ranges
        .filter(({ empty }) => empty)
        .map(({ head }) => tr.changes.mapPos(head, -1));
      view.dispatch(tr);
    },
  });
  replaceBefore(view, ends);
  return typed;
}

/** The space key. */
export const handleAutocorrectSpace: Command = (view) =>
  endWords(view, ({ state, dispatch }) => {
    dispatch(
      state.update(state.replaceSelection(" "), { userEvent: "input.type", scrollIntoView: true }),
    );
    return true;
  });

/** The Enter key, which continues a list or a quotation as that of CodeMirror does. */
export const handleAutocorrectEnter: Command = (view) =>
  endWords(view, (target) => insertNewlineContinueMarkup(target) || insertNewlineAndIndent(target));

/**
 * Handles backspace presses that turn magic quotes into regular quotes
 *
 * @param   {EditorView}  view  The editor view
 *
 * @return  {boolean}           Whether the function has replaced a quote
 */
export function handleBackspace(view: EditorView): boolean {
  // The config field is only present in the main editor, not in the assets
  // manager code editors or elsewhere.
  const config = view.state.field(configField, false);
  if (config === undefined) {
    return false;
  }

  const { autocorrect } = config;
  if (!autocorrect.active) {
    return false;
  }

  const primaryMagicQuotes = autocorrect.magicQuotes.primary.split("…");
  const secondaryMagicQuotes = autocorrect.magicQuotes.secondary.split("…");

  // This checks if we have a magic quote right before the cursor. If so,
  // pressing Backspace will not remove the quote, but rather replace it with a
  // simple " or ' quote.
  const changes: ChangeSpec[] = [];

  for (const range of view.state.selection.ranges) {
    if (range.from === 0 || !range.empty || !isTypedProse(view.state, range.from)) {
      continue;
    }

    const slice = view.state.sliceDoc(range.from - 1, range.from);
    if (primaryMagicQuotes.includes(slice) && slice !== '"') {
      changes.push({ from: range.from - 1, to: range.from, insert: '"' });
    } else if (secondaryMagicQuotes.includes(slice) && slice !== "'") {
      changes.push({ from: range.from - 1, to: range.from, insert: "'" });
    }
  }

  if (changes.length > 0) {
    view.dispatch({ changes });
  }

  return changes.length > 0; // If we've replaced a quote, we must stop Codemirror from removing it
}

/**
 * Adds magic quotes instead of simple quotes, if applicable
 *
 * @param   {string}  quote  The quote to replace, either ' or "
 *
 * @return  {Command}        Returns a Command function
 */
export function handleQuote(quote: string): Command {
  return function (view: EditorView): boolean {
    // The config field is only present in the main editor, not in the assets
    // manager code editors or elsewhere.
    const config = view.state.field(configField, false);
    if (config === undefined) {
      return false;
    }

    const { autocorrect } = config;
    if (!autocorrect.active) {
      return false;
    }

    const primary = autocorrect.magicQuotes.primary.split("…");
    const secondary = autocorrect.magicQuotes.secondary.split("…");
    const quotes = quote === '"' ? primary : secondary;

    const transaction = view.state.changeByRange((range) => {
      // NOTE we're running through the hassle of definitely inserting quotes as
      // otherwise the quote character would be swallowed, even in "protected"
      // areas of the document.
      const isFromProtected = !isTypedProse(view.state, range.from);
      const isToProtected = !isTypedProse(view.state, range.to);

      if (range.empty) {
        // Check the character before and insert an appropriate quote
        const charBefore = view.state.sliceDoc(range.from - 1, range.from);
        const insert = isFromProtected
          ? quote // `from` is protected so no fancy quotes
          : startChars.includes(charBefore)
            ? quotes[0]
            : quotes[1];

        return {
          range: EditorSelection.cursor(range.to + insert.length),
          changes: {
            from: range.from,
            to: range.to,
            insert,
          },
        };
      } else {
        // Surround the selection with quotes
        const text = view.state.sliceDoc(range.from, range.to);
        const quoteStart = isFromProtected ? quote : quotes[0];
        const quoteEnd = isToProtected ? quote : quotes[1];
        return {
          range: EditorSelection.range(range.from + quoteStart.length, range.to + quoteEnd.length),
          changes: { from: range.from, to: range.to, insert: `${quoteStart}${text}${quoteEnd}` },
        };
      }
    });

    view.dispatch(transaction);

    return true;
  };
}
