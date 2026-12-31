/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        documentCrossReferenceSystem
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The cross-reference system of a document. It comes from
 *                  the folder of the document, not from its file: a document
 *                  with unsaved text stays open after its file is removed
 *                  outside the app, and it keeps its Project.
 *
 * END HEADER
 */

import { resolveProjectContextForDirectory } from "@common/util/get-bibliography-for-descriptor";
import type { CrossReferenceSystem } from "@dzack/pandoc-editor/references/types";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import type FSAL from "@providers/fsal";
import path from "path";

/**
 * The cross-reference system of a document: Quarto for a document in a
 * Quarto project, pandoc-crossref for every other document.
 */
export async function documentCrossReferenceSystem(
  fsal: Pick<FSAL, "getAnyDirectoryDescriptor">,
  documentPath: string,
): Promise<CrossReferenceSystem> {
  if (!hasMarkdownExt(documentPath)) {
    return "pandoc-crossref";
  }
  const project = await resolveProjectContextForDirectory(
    path.dirname(documentPath),
    new Map(),
    async (dirPath) => await fsal.getAnyDirectoryDescriptor(dirPath),
  );
  return project?.project.manifest.kind === "quarto" ? "quarto" : "pandoc-crossref";
}
