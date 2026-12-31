/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Document names of the renderer
 * CVM-Role:        Utility function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The listed name and the title of a document of the
 *                  workspaces (`common/util/document-title.ts`).
 *
 * END HEADER
 */

import { documentTitle, listedDocumentName } from "@common/util/document-title";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { useConfigStore, useDescriptors } from "source/pinia";
import type { AnyDescriptor, FileNameDisplay, ListedFile } from "source/types/common/fsal";

/**
 * The name that the file manager lists for a document, by the settings of the
 * file manager. `displayOverride` is the display of a folder that sets its own.
 * Only the renderer has the stores.
 */
export default function getDocumentTitle(
  descriptor: AnyDescriptor | ListedFile,
  displayOverride?: FileNameDisplay,
): string {
  const config = useConfigStore().config;
  return listedDocumentName(
    descriptor,
    displayOverride === undefined ? config.fileNameDisplay : displayOverride,
    config.display.markdownFileExtensions,
  );
}

export interface DocumentTitles {
  /** The name that the file manager lists for a path. */
  listedName: (path: string) => string;
  /** The title of the document at a path, as its tab and the window show it. */
  title: (path: string) => string;
}

/**
 * The names of the documents that a component shows by their paths. A
 * document has its file name until the workspace service describes it.
 */
export function useDocumentTitles(paths: () => Iterable<string>): DocumentTitles {
  const descriptors = useDescriptors(paths);
  const nameOf = (path: string, name: (descriptor: AnyDescriptor) => string): string => {
    const descriptor = descriptors.value.get(path);
    return descriptor === undefined ? pathBasename(path) : name(descriptor);
  };
  return {
    listedName: (path) => nameOf(path, getDocumentTitle),
    title: (path) => nameOf(path, documentTitle),
  };
}
