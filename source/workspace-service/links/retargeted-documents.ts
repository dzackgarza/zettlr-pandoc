/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        retargetedDocuments
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The documents whose links a move of a file or a directory
 *                  breaks, with the text that repairs them. The names after
 *                  the move follow from the names before it, so the answer
 *                  exists before the move, as an editor gives it for the
 *                  request `workspace/willRenameFiles` of the language
 *                  server protocol.
 *
 * END HEADER
 */

import {
  movedPath,
  type PathMove,
  retargetedFileLink,
  retargetedLink,
  retargetLinks,
} from "@common/util/replace-links";
import type { UnsavedTexts } from "@dts/common/documents";
import type { WikilinkFormat } from "@dzack/pandoc-editor/markdown-utils/index";
import type { ProposedDocument } from "@dzack/pandoc-editor/references/workspace-edit-preview";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import {
  type WikilinkDocument,
  WikilinkIndex,
} from "@dzack/pandoc-editor/util/wikilink-resolution";
import { splitWikilinkTarget } from "@dzack/pandoc-editor/util/wikilink-target";
import { readDocumentFile } from "@providers/fsal/util/document-file";
import { existsSync } from "fs";
import type { IndexedMarkdownFile } from "../workspace-index/indexed-file";

/**
 * Computes the documents that `move` changes. `documents` are the documents
 * of the workspaces before the move, and `names` is the index of their names.
 * `nameOf` gives the names of a document at a path after the move.
 */
export async function retargetedDocuments(
  move: PathMove,
  documents: ReadonlyMap<string, IndexedMarkdownFile>,
  names: WikilinkIndex,
  nameOf: (filePath: string, descriptor: IndexedMarkdownFile) => WikilinkDocument,
  unsavedTexts: UnsavedTexts,
  linkFormat: WikilinkFormat,
): Promise<ProposedDocument[]> {
  // The move replaces a file that is at a destination.
  const kept = [...documents].filter(([filePath]) => {
    const isMoved = movedPath(filePath, move) !== filePath;
    return isMoved || !isDestination(filePath, move, documents);
  });
  const after = new WikilinkIndex(
    kept
      .map(([filePath, descriptor]) => nameOf(movedPath(filePath, move), descriptor))
      .filter((document) => hasMarkdownExt(document.path)),
  );

  const proposed: ProposedDocument[] = [];
  for (const [sourcePath, { links, fileLinks }] of kept) {
    // The index has the links of the file on disk. An unsaved document can have
    // other links.
    const isAffected =
      unsavedTexts[sourcePath] !== undefined ||
      links.some(
        (link) =>
          retargetedLink(splitWikilinkTarget(link).target, sourcePath, move, names, after) !==
          undefined,
      ) ||
      fileLinks.some((url) => retargetedFileLink(url, sourcePath, move, existsSync) !== undefined);
    if (!isAffected) {
      continue;
    }
    const source = unsavedTexts[sourcePath] ?? (await readDocumentFile(sourcePath)).text;
    let target = source;
    const replacements = retargetLinks(
      source,
      sourcePath,
      move,
      names,
      after,
      linkFormat,
      existsSync,
    );
    // From the end, so that each range is a range of the source.
    for (const { from, to, text } of replacements.reverse()) {
      target = target.slice(0, from) + text + target.slice(to);
    }
    if (target !== source) {
      proposed.push({ documentPath: movedPath(sourcePath, move), source, target });
    }
  }
  return proposed;
}

/** Whether a document moves to `filePath`. */
function isDestination(
  filePath: string,
  move: PathMove,
  documents: ReadonlyMap<string, IndexedMarkdownFile>,
): boolean {
  const origin = movedPath(filePath, { from: move.to, to: move.from });
  return origin !== filePath && documents.has(origin);
}
