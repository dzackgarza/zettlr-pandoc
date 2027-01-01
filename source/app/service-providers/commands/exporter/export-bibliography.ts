/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The bibliography of an export
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The files that the documents of an export cite from: those
 *                  that the editor shows for each of them (#198). Every
 *                  format gets the same files. Pandoc puts the bibliography
 *                  of a defaults file or of its command line in place of the
 *                  one that a document names, so an export gives Pandoc the
 *                  files of the documents.
 *
 * END HEADER
 */

import { bibliographyFiles } from "@common/util/get-bibliography-for-descriptor";
import type WorkspaceServiceProvider from "@providers/workspace-service";

/**
 * The files of the bibliography of each input, in the order of the inputs and
 * without repeats.
 *
 * @param   inputs            The documents of the export and their texts
 * @param   workspaceService  Knows the bibliography of each document
 * @param   mainLibrary       The main library: the setting export.cslLibrary
 */
export async function exportBibliography(
  inputs: Array<{ path: string; markdown: string }>,
  workspaceService: Pick<WorkspaceServiceProvider, "invoke">,
  mainLibrary: string,
): Promise<string[]> {
  const files = new Set<string>();
  for (const input of inputs) {
    const database = await workspaceService.invoke("document-bibliographies", {
      command: "get-database",
      payload: { documentPath: input.path, text: input.markdown },
    });
    for (const file of bibliographyFiles(database, mainLibrary)) {
      files.add(file);
    }
  }
  return [...files];
}
