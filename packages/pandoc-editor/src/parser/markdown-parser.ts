/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Markdown Parser
 * CVM-Role:        Lezer Parser
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This is the main parser for Markdown documents. Most of the
 *                  code in here is boilerplate that adds various code
 *                  highlighting languages to the parser.
 *
 * END HEADER
 */

import { html } from "@codemirror/lang-html";
import { commonmarkLanguage, markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { styleTags } from "@lezer/highlight";
import { Pandoc, type ZknLinkParserConfig } from "@lezer/markdown";
import {
  foldNodeProp,
  indentNodeProp,
  type Language,
  LanguageDescription,
  LanguageSupport,
  type LRLanguage,
  StreamLanguage,
  type StreamParser,
} from "../language";
import { customTags } from "../util/custom-tags";

// Editor-only parser adapters. Pandoc Markdown grammar lives in the vendored
// @lezer/markdown fork; nothing below redefines Pandoc syntax.
import { yamlCodeParse } from "./frontmatter-parser";
import { highlightParser } from "./highlight-parser";
import { mathCodeParse } from "./math-parser";
import { rawLatexLanguageParse, tikzCdLanguage, tikzLanguage } from "./tikz-parser";
import { zknTagParser } from "./zkn-tag-parser";

/**
 * A code language that the parser loads when a document first uses it. The
 * editor parses the code block again when the language has arrived.
 */
function loadedLanguage(
  selectors: string[],
  load: () => Promise<LanguageSupport>,
): LanguageDescription {
  return LanguageDescription.of({ name: selectors[0], alias: selectors.slice(1), load });
}

function legacyLanguage(
  selectors: string[],
  load: () => Promise<StreamParser<unknown>>,
): LanguageDescription {
  return loadedLanguage(
    selectors,
    async () => new LanguageSupport(StreamLanguage.define(await load())),
  );
}

/**
 * The HTML in a document. A line in an element starts where the line before it
 * does, since Pandoc reads four spaces as code. The editor closes the tags
 * (`insertedBrackets`), which knows which of them it added.
 */
const tags = html({ matchClosingTags: false, autoCloseTags: false });
const htmlTagLanguage = new LanguageSupport(
  (tags.language as LRLanguage).configure({
    props: [indentNodeProp.add({ "Element Document": () => null })],
  }),
  tags.support,
);

/** The languages that the parser of the document itself uses. */
const ownLanguages: Array<{ mode: Language; selectors: string[] }> = [
  { mode: markdownLanguage, selectors: ["markdown", "md"] },
  { mode: tikzLanguage, selectors: ["tikz"] },
  { mode: tikzCdLanguage, selectors: ["tikzcd"] },
  {
    // Hear me out: There may be no mermaid syntax highlighting, BUT we need it
    // to be inside a 'FencedCode' Syntax node so that our renderer can pick it
    // up. By defining an empty StreamParser, we can ensure that there will be
    // such a structure, even if it's basically just plain text.
    mode: StreamLanguage.define({
      token(stream, _state) {
        stream.skipToEnd();
        return null;
      },
    }),
    selectors: ["mermaid"],
  },
];

const codeLanguages: LanguageDescription[] = [
  loadedLanguage(["angular"], async () => (await import("@codemirror/lang-angular")).angular()),
  loadedLanguage(["c++", "cpp"], async () => (await import("@codemirror/lang-cpp")).cpp()),
  loadedLanguage(["css"], async () => (await import("@codemirror/lang-css")).css()),
  loadedLanguage(["go"], async () => (await import("@codemirror/lang-go")).go()),
  loadedLanguage(["html"], async () => (await import("@codemirror/lang-html")).html()),
  loadedLanguage(["java"], async () => (await import("@codemirror/lang-java")).java()),
  loadedLanguage(["javascript", "js", "node"], async () =>
    (await import("@codemirror/lang-javascript")).javascript(),
  ),
  loadedLanguage(["typescript", "ts"], async () =>
    (await import("@codemirror/lang-javascript")).javascript({ typescript: true }),
  ),
  loadedLanguage(["jinja"], async () => (await import("@codemirror/lang-jinja")).jinja()),
  loadedLanguage(["json"], async () => (await import("@codemirror/lang-json")).json()),
  loadedLanguage(["less"], async () => (await import("@codemirror/lang-less")).less()),
  loadedLanguage(["lezer"], async () => (await import("@codemirror/lang-lezer")).lezer()),
  loadedLanguage(["liquid"], async () => (await import("@codemirror/lang-liquid")).liquid()),
  loadedLanguage(["nix"], async () => (await import("@replit/codemirror-lang-nix")).nix()),
  // NOTE: The PHP parser usually expects the PHP code to start with <?, unless "plain" is set
  loadedLanguage(["php"], async () => (await import("@codemirror/lang-php")).php({ plain: true })),
  loadedLanguage(["python", "py"], async () => (await import("@codemirror/lang-python")).python()),
  loadedLanguage(["rust", "rs"], async () => (await import("@codemirror/lang-rust")).rust()),
  loadedLanguage(["scss"], async () =>
    (await import("@codemirror/lang-sass")).sass({ indented: false }),
  ),
  loadedLanguage(["sql"], async () => (await import("@codemirror/lang-sql")).sql()),
  loadedLanguage(["vue"], async () => (await import("@codemirror/lang-vue")).vue()),
  loadedLanguage(["wast"], async () => (await import("@codemirror/lang-wast")).wast()),
  loadedLanguage(["xml"], async () => (await import("@codemirror/lang-xml")).xml()),
  loadedLanguage(["yaml", "yml"], async () => (await import("@codemirror/lang-yaml")).yaml()),
  loadedLanguage(["hcl", "terraform"], async () => (await import("codemirror-lang-hcl")).hcl()),
  loadedLanguage(
    ["elixir", "ex", "exs"],
    async () => new LanguageSupport((await import("codemirror-lang-elixir")).elixirLanguage),
  ),
  legacyLanguage(["c"], async () => (await import("@codemirror/legacy-modes/mode/clike")).c),
  legacyLanguage(
    ["clojure"],
    async () => (await import("@codemirror/legacy-modes/mode/clojure")).clojure,
  ),
  legacyLanguage(
    ["cobol"],
    async () => (await import("@codemirror/legacy-modes/mode/cobol")).cobol,
  ),
  legacyLanguage(
    ["clisp", "commonlisp"],
    async () => (await import("@codemirror/legacy-modes/mode/commonlisp")).commonLisp,
  ),
  legacyLanguage(
    ["c#", "csharp", "cs"],
    async () => (await import("@codemirror/legacy-modes/mode/clike")).csharp,
  ),
  legacyLanguage(
    ["dart", "dt"],
    async () => (await import("@codemirror/legacy-modes/mode/clike")).dart,
  ),
  legacyLanguage(["diff"], async () => (await import("@codemirror/legacy-modes/mode/diff")).diff),
  legacyLanguage(
    ["docker", "dockerfile"],
    async () => (await import("@codemirror/legacy-modes/mode/dockerfile")).dockerFile,
  ),
  legacyLanguage(["elm"], async () => (await import("@codemirror/legacy-modes/mode/elm")).elm),
  legacyLanguage(
    ["fortran"],
    async () => (await import("@codemirror/legacy-modes/mode/fortran")).fortran,
  ),
  legacyLanguage(
    ["f#", "fsharp"],
    async () => (await import("@codemirror/legacy-modes/mode/mllike")).fSharp,
  ),
  legacyLanguage(
    ["haskell", "hs"],
    async () => (await import("@codemirror/legacy-modes/mode/haskell")).haskell,
  ),
  legacyLanguage(
    ["julia", "jl"],
    async () => (await import("@codemirror/legacy-modes/mode/julia")).julia,
  ),
  legacyLanguage(
    ["kotlin", "kt"],
    async () => (await import("@codemirror/legacy-modes/mode/clike")).kotlin,
  ),
  legacyLanguage(["lua"], async () => (await import("@codemirror/legacy-modes/mode/lua")).lua),
  legacyLanguage(
    ["objective-c", "objectivec", "objc"],
    async () => (await import("@codemirror/legacy-modes/mode/clike")).objectiveC,
  ),
  legacyLanguage(
    ["octave"],
    async () => (await import("@codemirror/legacy-modes/mode/octave")).octave,
  ),
  legacyLanguage(
    ["pascal"],
    async () => (await import("@codemirror/legacy-modes/mode/pascal")).pascal,
  ),
  legacyLanguage(
    ["perl", "pl"],
    async () => (await import("@codemirror/legacy-modes/mode/perl")).perl,
  ),
  legacyLanguage(
    ["powershell"],
    async () => (await import("@codemirror/legacy-modes/mode/powershell")).powerShell,
  ),
  legacyLanguage(["r"], async () => (await import("@codemirror/legacy-modes/mode/r")).r),
  legacyLanguage(
    ["ruby", "rb"],
    async () => (await import("@codemirror/legacy-modes/mode/ruby")).ruby,
  ),
  legacyLanguage(
    ["scala"],
    async () => (await import("@codemirror/legacy-modes/mode/clike")).scala,
  ),
  legacyLanguage(
    ["scheme"],
    async () => (await import("@codemirror/legacy-modes/mode/scheme")).scheme,
  ),
  legacyLanguage(
    ["shell", "sh", "bash"],
    async () => (await import("@codemirror/legacy-modes/mode/shell")).shell,
  ),
  legacyLanguage(
    ["smalltalk", "st"],
    async () => (await import("@codemirror/legacy-modes/mode/smalltalk")).smalltalk,
  ),
  legacyLanguage(
    ["sparql"],
    async () => (await import("@codemirror/legacy-modes/mode/sparql")).sparql,
  ),
  legacyLanguage(
    ["latex", "tex"],
    async () => (await import("@codemirror/legacy-modes/mode/stex")).stex,
  ),
  legacyLanguage(
    ["math"],
    async () => (await import("@codemirror/legacy-modes/mode/stex")).stexMath,
  ),
  legacyLanguage(
    ["swift"],
    async () => (await import("@codemirror/legacy-modes/mode/swift")).swift,
  ),
  legacyLanguage(["tcl"], async () => (await import("@codemirror/legacy-modes/mode/tcl")).tcl),
  legacyLanguage(
    ["toml", "ini"],
    async () => (await import("@codemirror/legacy-modes/mode/toml")).toml,
  ),
  legacyLanguage(
    ["turtle", "ttl"],
    async () => (await import("@codemirror/legacy-modes/mode/turtle")).turtle,
  ),
  legacyLanguage(
    ["vb.net", "vb", "visualbasic"],
    async () => (await import("@codemirror/legacy-modes/mode/vb")).vb,
  ),
  legacyLanguage(
    ["verilog", "v", "systemverilog"],
    async () => (await import("@codemirror/legacy-modes/mode/verilog")).verilog,
  ),
  legacyLanguage(
    ["vhdl", "vhd"],
    async () => (await import("@codemirror/legacy-modes/mode/vhdl")).vhdl,
  ),
];

// Add code folding to custom nodes
const customFoldNodeProp = foldNodeProp.add((type) => {
  if (type.is("PandocDiv") || type.is("YAMLFrontmatter")) {
    return (node, state) => ({ from: state.doc.lineAt(node.from).to, to: node.to });
  }

  return undefined;
});

// Pandoc syntax nodes are defined by the vendored @lezer/markdown fork. The
// application only assigns editor-theme tags to those existing node types; it
// does not redefine their recognition rules here.
const pandocStyleProps = styleTags({
  "YAMLFrontmatter/...": customTags.YAMLFrontmatter,
  YAMLFrontmatterStart: customTags.YAMLFrontmatterStart,
  YAMLFrontmatterEnd: customTags.YAMLFrontmatterEnd,
  "Citation/...": customTags.Citation,
  CitationMark: customTags.CitationMark,
  CitationPrefix: customTags.CitationPrefix,
  CitationSuppressAuthorFlag: customTags.CitationSuppressAuthorFlag,
  CitationAtSign: customTags.CitationAtSign,
  CitationCitekey: customTags.CitationCitekey,
  CitationLocator: customTags.CitationLocator,
  CitationSuffix: customTags.CitationSuffix,
  "Footnote/...": customTags.Footnote,
  "FootnoteRef/...": customTags.FootnoteRef,
  FootnoteRefLabel: customTags.FootnoteRefLabel,
  "ZknLink/...": customTags.ZknLink,
  ZknLinkMark: customTags.ZknLinkMark,
  ZknLinkContent: customTags.ZknLinkContent,
  ZknLinkTitle: customTags.ZknLinkTitle,
  ZknLinkPipe: customTags.ZknLinkPipe,
  PandocAttribute: customTags.PandocAttribute,
  PandocAttributeMark: customTags.PandocAttributeMark,
  "PandocDiv/...": customTags.PandocDiv,
  PandocDivInfo: customTags.PandocDivInfo,
  PandocDivMark: customTags.PandocDivMark,
  "PandocSpan/...": customTags.PandocSpan,
  PandocSpanMark: customTags.PandocSpanMark,
  "Table/...": customTags.Table,
  TableHeader: customTags.TableHeader,
  TableDelimiter: customTags.TableDelimiter,
  TableRow: customTags.TableRow,
  TableCell: customTags.TableCell,
});

export interface MarkdownParserConfig {
  zknLinkParserConfig?: ZknLinkParserConfig;
}

// TIP: Uncomment the following line to get a full list of all unique characters
// that are capable of belonging to a selector
// console.log([...new Set(codeLanguages.map(x => x.alias).flat().join('').split(''))])

// This file returns a syntax extension that provides parsing and syntax
// capabilities
export default function markdownParser(config?: MarkdownParserConfig): LanguageSupport {
  return markdown({
    // Start from CommonMark rather than CodeMirror's GFM convenience parser.
    // The vendored fork adds the Pandoc dialect explicitly; carrying GFM's
    // table/autolink/emoji grammar underneath it would make the tree accept
    // syntax that Pandoc's `markdown` reader does not.
    base: commonmarkLanguage,
    codeLanguages: (infoString) => {
      // infostrings must start with the language and can be surrounded by curly
      // brackets. We just extract everything from the beginning that is an
      // allowed selector-part
      const match = /^{?([a-z.#+-]+)/.exec(infoString.toLowerCase());
      if (match === null) {
        return null;
      }

      // Additional check: For simple info strings, we need to use the entire
      // match, but if the user has opted for a fenced code attribute, we need
      // to account for the dot in the beginning.
      const infoLang = match[1].startsWith(".") ? match[1].slice(1) : match[1];

      // Return an adequate language
      const own = ownLanguages.find(({ selectors }) => selectors.includes(infoLang));
      return own?.mode ?? LanguageDescription.matchLanguageName(codeLanguages, infoLang, false);
    },
    addKeymap: false,
    htmlTagLanguage,
    extensions: [
      Pandoc({
        wikilinks: config?.zknLinkParserConfig?.format,
      }),
      {
        props: [customFoldNodeProp, pandocStyleProps],
        wrap: (inner, input, fragments, ranges) =>
          yamlCodeParse()(
            mathCodeParse()(
              rawLatexLanguageParse()(inner, input, fragments, ranges),
              input,
              fragments,
              ranges,
            ),
            input,
            fragments,
            ranges,
          ),
        // These are application syntax, not Pandoc Markdown. They intentionally
        // remain as thin extensions on top of the fork-owned dialect.
        parseInline: [zknTagParser, highlightParser],
        defineNodes: [
          { name: "HighlightMark", style: customTags.HighlightMark },
          {
            name: "HighlightContent",
            style: { "HighlightContent/...": customTags.HighlightContent },
          },
          { name: "ZknTag", style: { "ZknTag/...": customTags.ZknTag } },
          { name: "ZknTagMark", style: customTags.ZknTagMark },
        ],
      },
    ],
  });
}
