/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Wikilink resolutions for an export
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Resolves the wikilinks of the files an export reads, for
 *                  pandoc-config's filters/wikilinks.lua. Zettlr is the only
 *                  resolver; the filter applies what this map says.
 *
 * END HEADER
 */

import type { WikilinkFormat } from "@dzack/pandoc-editor/markdown-utils/index";
import { extractASTNodes, markdownToAST } from "@dzack/pandoc-editor/markdown-utils/index";
import type {
  Heading,
  ZettelkastenLink,
} from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";
import {
  fragmentHeadingIndex,
  type WikilinkDocument,
  WikilinkIndex,
} from "@dzack/pandoc-editor/util/wikilink-resolution";
import { splitWikilinkTarget } from "@dzack/pandoc-editor/util/wikilink-target";

/** One file of the export, in the order pandoc reads it. */
export interface ExportInput {
  path: string;
  markdown: string;
}

/** The heading that a wikilink leads to: an input and a heading in it. */
export interface WikilinkDestination {
  /** The 0-based index of the input. */
  input: number;
  /** The 0-based index of the heading in that input. */
  heading: number;
}

/**
 * The JSON file that filters/wikilinks.lua reads. `links` maps the raw target
 * of a wikilink, the part that names a document in the link format of the
 * settings, to its destination. A wikilink
 * whose target names no document of the export is not in it.
 */
export interface WikilinkExportMap {
  inputs: Array<{ headings: number }>;
  links: Record<string, WikilinkDestination>;
}

/** What the map takes from the text of an input. */
export interface ReadExportInput {
  path: string;
  headings: Heading[];
  /** The wikilinks, in the order of the text. */
  links: Array<{ raw: string; target: string; fragment: string | undefined }>;
}

/** Reads the headings and the wikilinks of the inputs of an export. */
export function readExportInputs(
  inputs: readonly ExportInput[],
  linkFormat: WikilinkFormat,
): ReadExportInput[] {
  return inputs.map(({ path, markdown }) => {
    const ast = markdownToAST(markdown, null, linkFormat);
    return {
      path,
      headings: extractASTNodes(ast, "Heading") as Heading[],
      links: (extractASTNodes(ast, "ZettelkastenLink") as ZettelkastenLink[]).map(
        ({ target: raw }) => ({ raw, ...splitWikilinkTarget(raw) }),
      ),
    };
  });
}

/**
 * Whether a link of the inputs can name an input. Only then does the map
 * depend on the other documents of the workspace, one of which can have the
 * same name: a target that no input has as a name leads out of the export,
 * and `[[#heading]]` names its own document.
 */
export function namesAnInput(
  inputs: readonly ReadExportInput[],
  documents: readonly WikilinkDocument[],
): boolean {
  const index = new WikilinkIndex(documents);
  return inputs.some(({ path, links }) =>
    links.some(({ target }) => target !== "" && index.resolve(target, path).status !== "missing"),
  );
}

/**
 * Resolves every wikilink of `inputs` that names a document of the export. A
 * link without a `#heading` leads to the first heading of its document; a
 * link whose `#heading` names no heading is left out. Throws when the same
 * raw target leads to two destinations, or a link leads to a document with no
 * heading.
 */
export function wikilinkExportMap(
  inputs: readonly ReadExportInput[],
  index: Pick<WikilinkIndex, "resolve">,
): WikilinkExportMap {
  const links: Record<string, WikilinkDestination> = {};

  const documentOf = (target: string, source: string): string | undefined => {
    if (target === "") {
      return source;
    }
    const resolution = index.resolve(target, source);
    return resolution.status === "resolved" ? resolution.path : undefined;
  };

  for (const input of inputs) {
    for (const { raw, target, fragment } of input.links) {
      const documentPath = documentOf(target, input.path);
      const destinationInput = inputs.findIndex((candidate) => candidate.path === documentPath);
      if (destinationInput < 0) {
        continue;
      }
      const { headings } = inputs[destinationInput];
      const heading =
        fragment === undefined || fragment === "" ? 0 : fragmentHeadingIndex(headings, fragment);
      if (heading < 0) {
        continue;
      }
      if (headings.length === 0) {
        throw new Error(
          `The link [[${raw}]] in ${input.path} names ${documentPath}, which has no heading to link to`,
        );
      }
      const previous = links[raw];
      if (
        previous !== undefined &&
        (previous.input !== destinationInput || previous.heading !== heading)
      ) {
        throw new Error(
          `The link [[${raw}]] leads to different places in the files of this export`,
        );
      }
      links[raw] = { input: destinationInput, heading };
    }
  }

  return { inputs: inputs.map(({ headings }) => ({ headings: headings.length })), links };
}
