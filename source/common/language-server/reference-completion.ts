/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ReferenceCompletionData
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What the server says of a completion that is a
 *                  cross-reference label, beside the fields of the protocol.
 *
 * END HEADER
 */

import type { CompletionInsertionAffordance } from "@dzack/pandoc-editor/references/project-reference-status";

export interface ReferenceCompletionData {
  /** The document that defines the label. */
  documentPath: string;
  /** The place of the definition among those of its document. */
  index: number;
  /**
   * The document's definitions of the TeX commands in the excerpt. The answer
   * to a resolve request has it, as it has the excerpt itself.
   */
  texDefinitions?: string;
  /** What the insertion into the document of the request does. */
  affordance: CompletionInsertionAffordance;
}
