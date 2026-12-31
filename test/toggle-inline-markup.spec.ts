/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests for the commands that format text
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     States the text, and the caret or the selection, that an
 *                  author gets from bold, italic, code and the other marks.
 *
 * END HEADER
 */

import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { equal } from "assert/strict";
import {
  applyBold,
  applyCode,
  applyComment,
  applyHighlight,
  applyItalic,
  applyPandocDivOrSpan,
  applyStrikethrough,
} from "source/common/modules/markdown-editor/commands/markdown";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";

type Command = (target: EditorView) => boolean;

/**
 * The document after the command. `|` is the caret, or each end of the
 * selection, and `¦` is the bar of a table.
 */
function after(command: Command, marked: string): string {
  const [before, second, third] = marked.split("|");
  const anchor = before.length;
  const head = third === undefined ? anchor : anchor + second.length;
  const config = getDefaultConfig();
  config.boldFormatting = "**";
  config.italicFormatting = "_";
  config.highlightFormatting = "==";
  const view = new EditorView({
    state: EditorState.create({
      doc: marked.replaceAll("|", "").replaceAll("¦", "|"),
      selection: EditorSelection.single(anchor, head),
      extensions: [markdownParser(), configField.init(() => config)],
    }),
  });
  command(view);
  const { from, to, empty } = view.state.selection.main;
  const text = view.state.doc.toString().replaceAll("|", "¦");
  view.destroy();
  return `${text.slice(0, from)}|${empty ? "" : `${text.slice(from, to)}|`}${text.slice(to)}`;
}

function describeCases(
  name: string,
  command: Command,
  cases: Array<[string, string, string]>,
): void {
  describe(name, function () {
    for (const [title, input, output] of cases) {
      it(`${title}: ${JSON.stringify(input)}`, function () {
        equal(after(command, input), output);
      });
    }
  });
}

describe("The commands that format text", function () {
  describeCases("Bold, with a caret", applyBold, [
    ["marks the word", "the gr|een house", "the **gr|een** house"],
    ["marks a word with an apostrophe", "I do|n't", "I **do|n't**"],
    ["marks the word of a heading", "# The gr|een", "# The **gr|een**"],
    ["marks the word of a table cell", "a ¦ gr|een\n--¦--", "a ¦ **gr|een**\n--¦--"],
    ["marks an italic word", "a *gr|een* b", "a ***gr|een*** b"],
    ["marks a word with an italic part", "un*beli|ev*able", "**un*beli|ev*able**"],
    ["takes the marks of the word", "the **gr|een** house", "the gr|een house"],
    ["takes the marks written with _", "the __gr|een__ house", "the gr|een house"],
    ["takes the marks of a bold and italic word", "***gr|een***", "*gr|een*"],
    ["takes one word out of a phrase", "**the gr|een house**", "**the** gr|een **house**"],
    ["takes the first word out of a phrase", "**th|e green**", "th|e **green**"],
    ["takes a whole italic phrase out", "**a *b c|d* e**", "**a** *b c|d* **e**"],
    ["marks a formula as a whole", "of $x|y$ and", "of **$x|y$** and"],
    ["marks a citation as a whole", "by [@smi|th, p. 3]", "by **[@smi|th, p. 3]**"],
    ["marks a link as a whole from its address", "[a](htt|p://b.c)", "**[a](htt|p://b.c)**"],
    ["marks the word of a link", "[the gr|een](http://b.c)", "[the **gr|een**](http://b.c)"],
    ["opens a pair between two words", "the | house", "the **|** house"],
    ["opens a pair at the end of a word", "the|", "the**|**"],
    ["opens a pair in an empty document", "|", "**|**"],
    ["takes the empty pair", "the **|** house", "the | house"],
    ["leaves the marks at their end", "**green|** house", "**green**| house"],
    ["goes back into the marks at their end", "**green**| house", "**green|** house"],
    ["leaves the marks at their start", "a **|green**", "a |**green**"],
    ["ends the marks between two words", "**big | house**", "**big** | **house**"],
    ["marks a word in code", "    the gr|een", "    the **gr|een**"],
  ]);

  describeCases("Bold, with a selection", applyBold, [
    ["marks the word", "the |green| house", "the **|green|** house"],
    ["marks no space at an end", "the |green |house", "the **|green|** house"],
    ["takes the marks inside", "the |**green**| house", "the |green| house"],
    ["takes the marks outside", "the **|green|** house", "the |green| house"],
    ["marks all when a part is bold", "|a **b** c|", "**|a b c|**"],
    ["joins the bold text beside it", "**a** |b|", "**a** **|b|**"],
    ["joins the bold text that it reaches", "**a b|c** d|", "**a b|c d|**"],
    ["takes a part out of a phrase", "**the |green| house**", "**the** |green| **house**"],
    ["takes a part out of a word", "**gr|ee|n**", "**gr**|ee|**n**"],
    ["marks each paragraph", "|one\n\n- two\n- three|", "**|one**\n\n- **two**\n- **three|**"],
    ["takes the marks of each paragraph", "|**one**\n\n**two**|", "|one\n\ntwo|"],
    ["marks a formula", "of |$x$|", "of **|$x$|**"],
    ["does not cross italic marks", "a |b *c| d*", "a **|b *c| d***"],
    [
      "marks no code block",
      "|one\n\n```\ntwo\n```\n\nthree|",
      "**|one**\n\n```\ntwo\n```\n\n**three|**",
    ],
  ]);

  describeCases("Italic", applyItalic, [
    ["marks the word", "the gr|een house", "the _gr|een_ house"],
    ["marks a bold word", "the **gr|een** house", "the **_gr|een_** house"],
    ["takes the marks of the word", "the *gr|een* house", "the gr|een house"],
    ["takes the marks of a bold and italic word", "***gr|een***", "**gr|een**"],
    ["marks a part of a word with a sign that Pandoc reads there", "g|ree|n", "g*|ree|*n"],
    ["takes a part out of a word", "_g|ree|n_", "*g*|ree|*n*"],
  ]);

  describeCases("Code", applyCode, [
    ["marks the word", "run ma|ke now", "run `ma|ke` now"],
    ["takes the marks", "run `ma|ke` now", "run ma|ke now"],
    ["takes one word out", "run `ma|ke all`", "run ma|ke `all`"],
    ["keeps the marks inside a selection", "|a *b*|", "`|a *b*|`"],
    ["does not take a formula for code", "a |$x$|", "a `|$x$|`"],
  ]);

  describeCases("Comment", applyComment, [
    ["marks the word", "the gr|een house", "the <!-- gr|een --> house"],
    ["takes the marks", "the <!-- gr|een --> house", "the gr|een house"],
    ["marks two paragraphs as one", "|a\n\nb|", "<!-- |a\n\nb| -->"],
    ["takes the marks of two paragraphs", "<!-- |a\n\nb| -->", "|a\n\nb|"],
  ]);

  describeCases("Highlight", applyHighlight, [
    ["marks the word", "the gr|een house", "the ==gr|een== house"],
    ["takes the marks", "the ==gr|een== house", "the gr|een house"],
  ]);

  describeCases("Strikethrough", applyStrikethrough, [
    ["marks the word", "the gr|een house", "the ~~gr|een~~ house"],
    ["takes the marks", "the ~~gr|een~~ house", "the gr|een house"],
  ]);

  describeCases("A span", (view) => applyPandocDivOrSpan(view, "span", { classes: ["mark"] }), [
    ["marks the word", "the gr|een house", "the [gr|een]{.mark} house"],
    ["takes the marks", "the [gr|een]{.mark} house", "the gr|een house"],
    ["leaves another span", "the [gr|een]{.other}", "the [[gr|een]{.mark}]{.other}"],
  ]);
});
