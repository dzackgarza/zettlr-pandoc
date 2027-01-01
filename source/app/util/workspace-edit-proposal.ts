/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Workspace edit proposals
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     An edit of several documents that an action of the author
 *                  causes (a move retargets links, a tag rename changes
 *                  tags) is a proposal first: the edits, the hash of each
 *                  text they were made on, and each changed line before and
 *                  after. The window shows it; no file changes until the
 *                  author applies. WorkspaceEditProvider applies it, fenced
 *                  by those hashes.
 *
 * END HEADER
 */

import type { WorkspaceEditProposal } from "@dts/common/workspace-edit";
import { hashDocumentSource } from "@dzack/pandoc-editor/references/source-hash";
import {
  changedDocuments,
  type ProposedDocument,
  previewOf,
} from "@dzack/pandoc-editor/references/workspace-edit-preview";
import { randomUUID } from "crypto";
import { editsBetween } from "../service-providers/workspace-edits/workspace-edit-transaction";

/**
 * The proposal of the edit that takes each document from its source to its
 * target. A document whose target is its source is not in it. Answers
 * undefined when no document changes.
 */
export function proposalOf(
  title: string,
  description: string,
  documents: ProposedDocument[],
): WorkspaceEditProposal | undefined {
  const changed = changedDocuments(documents);
  if (changed.length === 0) {
    return undefined;
  }
  return {
    id: randomUUID(),
    title,
    description,
    edits: changed.flatMap(({ documentPath, source, target }) =>
      editsBetween(documentPath, source, target),
    ),
    expectedSourceHashes: Object.fromEntries(
      changed.map(({ documentPath, source }) => [documentPath, hashDocumentSource(source)]),
    ),
    documents: previewOf(changed),
  };
}
