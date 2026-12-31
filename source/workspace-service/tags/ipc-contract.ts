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
  /** The documents with a tag. */
  documents: {
    request: { payload: { name: string } };
    response: string[];
  };
  /**
   * The other documents that share tags with a document, the ones whose
   * shared tags weigh the most first.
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
