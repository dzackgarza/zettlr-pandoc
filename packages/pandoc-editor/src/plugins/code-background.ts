/**
 * The background of code and comments.
 *
 * The background is a CSS background of the text itself, as in the inline
 * decorations of VS Code. The browser paints it with the text, so nothing has
 * to ask for the place of a letter. As VS Code asks of the colors of its
 * decorations, `--zettlr-editor-code-bg` is translucent: the selection is
 * drawn below the text and shows through it.
 */

import type { Extension, Range } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { stripMathDelimiters } from "../util/math-delimiters";
import { syntaxTreeChanged, visitVisibleSyntaxNodes } from "../util/visible-syntax-nodes";

const inlineCode = Decoration.mark({ class: "inline-code-background" });

const blockLines = ["", " top", " bottom", " top bottom"].map((ends) =>
  Decoration.line({ class: `code-block-line-background${ends}` }),
);

function codeBackgrounds(view: EditorView): DecorationSet {
  const { doc } = view.state;
  const ranges: Range<Decoration>[] = [];
  // The visible ranges can lie in one line or one block of code.
  const lines = new Set<number>();
  const isEquation = (from: number, to: number): boolean =>
    stripMathDelimiters(doc.sliceString(from, to)) !== null;

  const addLines = (from: number, to: number): void => {
    const first = doc.lineAt(from).number;
    const last = doc.lineAt(to).number;
    const lastVisible = Math.min(last, doc.lineAt(view.viewport.to).number);
    let number = Math.max(first, doc.lineAt(view.viewport.from).number);
    for (; number <= lastVisible; number++) {
      if (!lines.has(number)) {
        lines.add(number);
        const ends = (number === first ? 1 : 0) + (number === last ? 2 : 0);
        ranges.push(blockLines[ends].range(doc.line(number).from));
      }
    }
  };

  visitVisibleSyntaxNodes(view, (node) => {
    switch (node.name) {
      case "CodeText": {
        // The grammar gives an equation the nodes of code. Only code has a
        // background.
        const parent = node.node.parent;
        if (parent === null || !isEquation(parent.from, parent.to)) {
          addLines(node.from, node.to);
        }
        return false;
      }
      case "CommentBlock":
        addLines(node.from, node.to);
        return false;
      case "InlineCode":
        if (!isEquation(node.from, node.to) && node.from + 1 < node.to - 1) {
          ranges.push(inlineCode.range(node.from + 1, node.to - 1));
        }
        return false;
      case "Comment":
        if (node.from < node.to) {
          ranges.push(inlineCode.range(node.from, node.to));
        }
        return false;
    }
  });

  return Decoration.set(ranges, true);
}

const codeBackgroundPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = codeBackgrounds(view);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged || syntaxTreeChanged(update)) {
        this.decorations = codeBackgrounds(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

export const codeBackground: Extension = [
  codeBackgroundPlugin,
  EditorView.baseTheme({
    ".inline-code-background": {
      borderRadius: "2px",
      boxDecorationBreak: "clone",
    },
    ".code-block-line-background.top": {
      borderTopLeftRadius: "4px",
      borderTopRightRadius: "4px",
    },
    ".code-block-line-background.bottom": {
      borderBottomLeftRadius: "4px",
      borderBottomRightRadius: "4px",
    },
  }),
];
