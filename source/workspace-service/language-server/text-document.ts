/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TextDocument
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     One text of a document and what the server reads from it. Each
 *                  value is computed when a request needs it and then kept, as the
 *                  Markdown language service of VS Code does. A change of the text
 *                  gives a new object without values; its syntax tree is parsed
 *                  again only where the text changed.
 *
 * END HEADER
 */

import { DocInput } from "@codemirror/language";
import { Text } from "@codemirror/state";
import { offsetAt } from "@common/language-server/positions";
import { parserFor, type WikilinkFormat } from "@dzack/pandoc-editor/markdown-utils/index";
import {
  type DocumentHeading,
  documentHeadings,
} from "@dzack/pandoc-editor/util/document-headings";
import { type Tree, TreeFragment } from "@lezer/common";
import type { TextDocumentContentChangeEvent } from "vscode-languageserver-protocol";

/** The parts of earlier trees that a parse of this text can use again. */
interface ReusableTree {
  linkFormat: WikilinkFormat;
  fragments: readonly TreeFragment[];
}

export class TextDocument {
  private tree: { linkFormat: WikilinkFormat; tree: Tree } | undefined;
  private headingsOfTree: { tree: Tree; headings: DocumentHeading[] } | undefined;

  constructor(
    readonly uri: string,
    readonly version: number,
    readonly text: Text,
    private readonly reusable?: ReusableTree,
  ) {}

  static create(uri: string, version: number, content: string): TextDocument {
    return new TextDocument(uri, version, Text.of(content.split(/\r\n?|\n/u)));
  }

  /** The document after the changes, which apply one after the other. */
  update(changes: readonly TextDocumentContentChangeEvent[], version: number): TextDocument {
    let { text } = this;
    let reusable = this.reusableTree();
    for (const change of changes) {
      const insert = Text.of(change.text.split(/\r\n?|\n/u));
      if (!("range" in change)) {
        text = insert;
        reusable = undefined;
        continue;
      }
      const from = offsetAt(text, change.range.start);
      const to = offsetAt(text, change.range.end);
      text = text.replace(from, to, insert);
      if (reusable !== undefined) {
        reusable = {
          linkFormat: reusable.linkFormat,
          fragments: TreeFragment.applyChanges(reusable.fragments, [
            { fromA: from, toA: to, fromB: from, toB: from + insert.length },
          ]),
        };
      }
    }
    return new TextDocument(this.uri, version, text, reusable);
  }

  private reusableTree(): ReusableTree | undefined {
    return this.tree === undefined
      ? this.reusable
      : { linkFormat: this.tree.linkFormat, fragments: TreeFragment.addTree(this.tree.tree) };
  }

  /** The syntax tree of the text, read as Markdown. */
  syntaxTree(linkFormat: WikilinkFormat): Tree {
    if (this.tree?.linkFormat !== linkFormat) {
      const fragments =
        this.reusable?.linkFormat === linkFormat ? this.reusable.fragments : undefined;
      const tree = parserFor(linkFormat).parse(new DocInput(this.text), fragments);
      this.tree = { linkFormat, tree };
    }
    return this.tree.tree;
  }

  headings(linkFormat: WikilinkFormat): readonly DocumentHeading[] {
    const tree = this.syntaxTree(linkFormat);
    if (this.headingsOfTree?.tree !== tree) {
      this.headingsOfTree = { tree, headings: documentHeadings(this.text, tree) };
    }
    return this.headingsOfTree.headings;
  }
}
