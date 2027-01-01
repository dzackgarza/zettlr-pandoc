/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        WorkspaceTagsIPCContract
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The requests of the `workspace-tags` channel of the
 *                  workspace service.
 *
 * END HEADER
 */

import type { UnsavedTexts } from "@dts/common/documents";
import type { ProposedDocument } from "@dzack/pandoc-editor/references/workspace-edit-preview";

/** The colour and the description that the author gave a tag. */
export interface ColoredTag {
  name: string;
  color: string;
  desc: string;
}

/** A tag of the documents of the workspaces. */
export interface TagUse {
  /** The name without the `#`. */
  name: string;
  /** The number of documents with the tag. */
  count: number;
  /** The weight of the tag, larger for a rare one: the logarithm of all uses over its uses. */
  idf: number;
}

export type WorkspaceTagsIPCContract = {
  /** The tags of the workspaces, the most used one first. */
  tags: {
    request: { payload?: undefined };
    response: TagUse[];
  };
  /**
   * The documents that the new name of a tag changes, each with its text
   * before and after. The text of an open document that has unsaved changes
   * is in `unsavedTexts`.
   */
  "rename-tag": {
    request: { payload: { oldName: string; newName: string; unsavedTexts: UnsavedTexts } };
    response: ProposedDocument[];
  };
  /**
   * The other documents that share tags with a document, the ones whose
   * shared tags weigh the most first, as far as the files are read.
   */
  "related-documents": {
    request: { payload: { filePath: string } };
    response: Array<{ path: string; tags: string[] }>;
  };
  "get-colored-tags": {
    request: { payload?: undefined };
    response: ColoredTag[];
  };
  /** Replaces the coloured tags. */
  "set-colored-tags": {
    request: { payload: ColoredTag[] };
    response: void;
  };
};
