/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FileParser
 * CVM-Role:        Utility Function
 * Maintainer:      Hendrik Ery
 * License:         GNU GPL v3
 *
 * Description:     This utility function takes a file descriptor and some file
 *                  contents and then parses the contents into the descriptor.
 *
 * END HEADER
 */

import { countAll } from "@common/util/counter";
import { documentFrontmatter } from "@common/util/document-frontmatter";
import { documentTitleMetadataFromAST } from "@common/util/document-title-metadata";
import { fileLinkUrls } from "@common/util/replace-links";
import type { MDFileDescriptor, YamlValue } from "@dts/common/fsal";
import {
  extractASTNodes,
  markdownToAST,
  type WikilinkFormat,
} from "@dzack/pandoc-editor/markdown-utils/index";
import type {
  CitationNode,
  ZettelkastenLink,
  ZettelkastenTag,
} from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";
import { extractReferencesFromAST } from "@dzack/pandoc-editor/references/extract-references";
import { getAppServiceContainer, isAppServiceContainerReady } from "../../../app-service-container";
import extractBOM from "./extract-bom";
import extractFileId from "./extract-file-id";
import { extractLinefeed } from "./extract-linefeed";

/**
 * The version of what the parser extracts. A change to what it extracts must
 * move it, so that cached descriptors of another version are parsed again.
 */
const PARSER_VERSION = 9;

/**
 * A parser of Markdown files with the settings that decide what it extracts.
 * A descriptor whose `parsedWith` is not the `identity` of the parser is
 * parsed again.
 */
export interface MarkdownFileParser {
  identity: string;
  parse: (file: MDFileDescriptor, content: string) => void;
}

/**
 * Parses some Markdown `content` into the properties of the `file` descriptor.
 *
 * @param  {string}          idREPattern  The ID RegExp pattern of the settings
 * @param  {WikilinkFormat}  linkFormat   How a wikilink names its document
 */
export default function getMarkdownFileParser(
  idREPattern: string,
  linkFormat: WikilinkFormat,
): MarkdownFileParser {
  const identity = JSON.stringify([PARSER_VERSION, idREPattern, linkFormat]);
  const parse = function parseMarkdownFile(file: MDFileDescriptor, content: string): void {
    file.parsedWith = identity;
    // First of all, determine all the things that have nothing to do with any
    // Markdown contents.
    file.bom = extractBOM(content);
    file.linefeed = extractLinefeed(content);
    file.id = extractFileId(file.name, content, idREPattern);

    const ast = markdownToAST(content, null, linkFormat);

    const tags = extractASTNodes(ast, "ZettelkastenTag") as ZettelkastenTag[];
    file.tags = [...new Set(tags.map((tag) => tag.value.toLowerCase()))];

    const links = extractASTNodes(ast, "ZettelkastenLink") as ZettelkastenLink[];
    file.links = links.map((link) => link.target);
    file.fileLinks = fileLinkUrls(content, linkFormat);

    const citations = extractASTNodes(ast, "Citation") as CitationNode[];
    file.citekeys = citations.flatMap((node) => node.parsedCitation.items.map((item) => item.id));

    // Extract the document's reference surface from the same parse pass
    // (issue #1): the descriptor snapshot can never diverge from the shared
    // extractor's output over identical content.
    file.references = extractReferencesFromAST(file.path, content, ast);

    const titleMetadata = documentTitleMetadataFromAST(ast);
    file.firstHeading = titleMetadata.firstHeading;
    file.firstSentence = titleMetadata.firstSentence;

    const locale: string | undefined = isAppServiceContainerReady()
      ? getAppServiceContainer().config.get("appLang")
      : undefined;

    const counts = countAll(ast, locale);

    file.wordCount = counts.words;
    file.charCount = counts.chars;

    // Reset frontmatter-related stuff
    file.yamlTitle = undefined;
    file.aliases = [];
    file.frontmatter = null;

    const frontmatter = documentFrontmatter(ast);
    if (frontmatter === null) {
      return; // Nothing more to do
    }
    file.frontmatter = frontmatter;

    // Extract the frontmatter title if applicable
    if ("title" in frontmatter && typeof frontmatter.title === "string") {
      const title = frontmatter.title.trim();
      if (title !== "") {
        file.yamlTitle = title;
      }
    }

    // Obsidian's `aliases`: one name or a list of names
    if ("aliases" in frontmatter) {
      const aliases: YamlValue[] = Array.isArray(frontmatter.aliases)
        ? frontmatter.aliases
        : [frontmatter.aliases];
      file.aliases = aliases
        .filter(
          (alias): alias is string | number =>
            typeof alias === "string" || typeof alias === "number",
        )
        .map((alias) => String(alias).trim())
        .filter((alias) => alias !== "");
    }

    for (const prop of ["keywords", "tags"]) {
      const declared = frontmatter[prop];
      if (declared == null) {
        continue;
      }
      // The user can just write "keywords: something", in which case it won't be
      // an array, but a simple string (or even a number <.<). I am beginning to
      // understand why programmers despise the YAML-format.
      let keywords: YamlValue[];
      if (typeof declared === "string") {
        const keys = declared.split(",");
        // The user may have split the tags by comma
        keywords = keys.length > 1 ? keys.map((tag) => tag.trim()) : [declared];
      } else if (Array.isArray(declared)) {
        keywords = declared;
      } else {
        // It's likely a Number or a Boolean
        keywords = [String(declared)];
      }
      frontmatter[prop] = keywords;

      // If the user decides to use just numbers for the keywords (e.g. #1997),
      // the YAML parser will obviously cast those to numbers, but we don't want
      // this, so forcefully cast everything to string (see issue #1433).
      const sanitizedKeywords = keywords.map(String).map((tag) => tag.toLowerCase());
      file.tags = [...new Set([...file.tags, ...sanitizedKeywords])];
    }
  };
  return { identity, parse };
}
