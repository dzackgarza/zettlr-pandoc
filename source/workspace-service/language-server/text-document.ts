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
import { pathOfFileUri } from "@common/language-server/file-uri";
import { offsetAt } from "@common/language-server/positions";
import {
  firstMetadataBlock,
  type MetadataBlockRange,
  metadataMapping,
} from "@common/util/document-frontmatter";
import type { YamlMapping } from "@dts/common/fsal";
import {
  extractASTNodes,
  parserFor,
  type WikilinkFormat,
} from "@dzack/pandoc-editor/markdown-utils/index";
import { type ASTNode, parseNode } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";
import { extractReferencesFromAST } from "@dzack/pandoc-editor/references/extract-references";
import type { DocumentReferenceSnapshot } from "@dzack/pandoc-editor/references/types";
import {
  type DocumentHeading,
  documentHeadings,
} from "@dzack/pandoc-editor/util/document-headings";
import {
  type DocumentWikilink,
  documentWikilinks,
} from "@dzack/pandoc-editor/util/document-wikilinks";
import { type Tree, TreeFragment } from "@lezer/common";
import type { TextDocumentContentChangeEvent } from "vscode-languageserver-protocol";

/** The parts of earlier trees that a parse of this text can use again. */
interface ReusableTree {
  linkFormat: WikilinkFormat;
  fragments: readonly TreeFragment[];
}

/** The syntax tree of a text, and what the server read from the tree so far. */
interface Reading {
  linkFormat: WikilinkFormat;
  tree: Tree;
  ast?: ASTNode;
  headings?: DocumentHeading[];
  wikilinks?: DocumentWikilink[];
  references?: DocumentReferenceSnapshot;
  citationSources?: ReadonlySet<string>;
  citedKeys?: ReadonlySet<string>;
}

export class TextDocument {
  private reading: Reading | undefined;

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
    return this.reading === undefined
      ? this.reusable
      : {
          linkFormat: this.reading.linkFormat,
          fragments: TreeFragment.addTree(this.reading.tree),
        };
  }

  /** The reading of the text as Markdown with this link format. */
  private read(linkFormat: WikilinkFormat): Reading {
    if (this.reading?.linkFormat !== linkFormat) {
      const fragments =
        this.reusable?.linkFormat === linkFormat ? this.reusable.fragments : undefined;
      const tree = parserFor(linkFormat).parse(new DocInput(this.text), fragments);
      this.reading = { linkFormat, tree };
    }
    return this.reading;
  }

  /** The syntax tree of the text as Markdown. */
  tree(linkFormat: WikilinkFormat): Tree {
    return this.read(linkFormat).tree;
  }

  /** The Markdown AST of the text. The readers share it and must not change it. */
  ast(linkFormat: WikilinkFormat): ASTNode {
    const reading = this.read(linkFormat);
    reading.ast ??= parseNode(reading.tree.topNode, {
      substring: (from, to) => this.text.sliceString(from, to),
    });
    return reading.ast;
  }

  headings(linkFormat: WikilinkFormat): readonly DocumentHeading[] {
    const reading = this.read(linkFormat);
    reading.headings ??= documentHeadings(this.text, reading.tree);
    return reading.headings;
  }

  wikilinks(linkFormat: WikilinkFormat): readonly DocumentWikilink[] {
    const reading = this.read(linkFormat);
    reading.wikilinks ??= documentWikilinks(this.text, reading.tree);
    return reading.wikilinks;
  }

  /** What the text defines and refers to. */
  references(linkFormat: WikilinkFormat): DocumentReferenceSnapshot {
    const reading = this.read(linkFormat);
    reading.references ??= extractReferencesFromAST(
      pathOfFileUri(this.uri),
      this.text.toString(),
      this.ast(linkFormat),
    );
    return reading.references;
  }

  /** Where the front matter is, or `null` for a document without one. */
  metadataBlock(linkFormat: WikilinkFormat): MetadataBlockRange | null {
    return firstMetadataBlock(this.read(linkFormat).tree);
  }

  /** The mapping of the front matter, or `null` for a document without one. */
  frontmatter(linkFormat: WikilinkFormat): YamlMapping | null {
    const block = this.metadataBlock(linkFormat);
    return block === null
      ? null
      : metadataMapping(this.text.sliceString(block.bodyFrom, block.bodyTo));
  }

  /** The language code in the front matter, if it has one. */
  language(linkFormat: WikilinkFormat): string | undefined {
    const lang = this.frontmatter(linkFormat)?.lang;
    return typeof lang === "string" && /^[a-z]{2,3}(-[A-Z]{2,})?/u.test(lang) ? lang : undefined;
  }

  /** The text of each citation, once for citations with the same text. */
  citationSources(linkFormat: WikilinkFormat): ReadonlySet<string> {
    const reading = this.read(linkFormat);
    reading.citationSources ??= new Set(
      extractASTNodes(this.ast(linkFormat), "Citation").flatMap((node) =>
        node.type === "Citation" ? [node.parsedCitation.source] : [],
      ),
    );
    return reading.citationSources;
  }

  /** The key of each work that the text cites. */
  citedKeys(linkFormat: WikilinkFormat): ReadonlySet<string> {
    const reading = this.read(linkFormat);
    reading.citedKeys ??= new Set(
      extractASTNodes(this.ast(linkFormat), "Citation").flatMap((node) =>
        node.type === "Citation" ? node.parsedCitation.items.map(({ id }) => id) : [],
      ),
    );
    return reading.citedKeys;
  }
}
