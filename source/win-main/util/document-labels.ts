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

import { type DocumentLabel, documentLabel, documentTitle } from "@common/util/document-title";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { useConfigStore, useDescriptors } from "source/pinia";
import type { AnyDescriptor, FileNameDisplay, ListedFile } from "source/types/common/fsal";

/**
 * The label of a document by the settings of the file manager.
 * `displayOverride` is the display of a folder that sets its own. Only the
 * renderer has the stores.
 */
export default function getDocumentLabel(
  descriptor: AnyDescriptor | ListedFile,
  displayOverride?: FileNameDisplay,
): DocumentLabel {
  const config = useConfigStore().config;
  return documentLabel(
    descriptor,
    displayOverride === undefined ? config.fileNameDisplay : displayOverride,
    config.display.markdownFileExtensions,
  );
}

export interface DocumentTitles {
  /** The label of the document at a path, as every list and tab shows it. */
  label: (path: string) => DocumentLabel;
  /** The title of the document at a path: what the contents of a book show. */
  title: (path: string) => string;
}

/**
 * The names of the documents that a component shows by their paths. A
 * document has its file name until the workspace service describes it.
 */
export function useDocumentTitles(paths: () => Iterable<string>): DocumentTitles {
  const descriptors = useDescriptors(paths);
  return {
    label: (path) => {
      const descriptor = descriptors.value.get(path);
      return descriptor === undefined
        ? { name: pathBasename(path), fileNameIs: "name" }
        : getDocumentLabel(descriptor);
    },
    title: (path) => {
      const descriptor = descriptors.value.get(path);
      return descriptor === undefined ? pathBasename(path) : documentTitle(descriptor);
    },
  };
}
