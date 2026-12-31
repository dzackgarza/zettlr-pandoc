/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        WorkspaceReferencesIPCContract
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The requests of the `workspace-references` channel of the
 *                  workspace service. The windows ask about references at the
 *                  language server.
 *
 * END HEADER
 */

import type { WorkspaceReferenceEdit } from "@dzack/pandoc-editor/references/types";

export type WorkspaceReferencesIPCContract = {
  /**
   * The edit of the last preview of a rename, once, by the id that the
   * window got with the preview. Null for any other id.
   */
  "take-rename": {
    request: { payload: { id: string } };
    response: WorkspaceReferenceEdit | null;
  };
};
