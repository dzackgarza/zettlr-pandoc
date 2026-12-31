/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        linkUpdateOf
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The edit that keeps each link naming the file it named
 *                  before a move or a rename, as a proposal.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import type { PathMove } from "@common/util/replace-links";
import type CommandProvider from "@providers/commands";
import type DocumentManager from "@providers/documents";
import type WorkspaceServiceProvider from "@providers/workspace-service";
import { openDocumentTexts } from "./open-document-texts";
import { proposalOf } from "./workspace-edit-proposal";

export interface LinkUpdateServices {
  commands: Pick<CommandProvider, "propose">;
  documents: Pick<DocumentManager, "loadedDocuments" | "readMarkdownBufferContent">;
  workspaceService: Pick<WorkspaceServiceProvider, "invoke">;
}

/**
 * Asks the workspace service which links `move` breaks. The caller asks
 * before it moves the file, while each link still names what the author
 * wrote. It gives the step to run after the move, which proposes the edit.
 * Nothing changes until the author applies the proposal. A failure of the
 * request does not stop the move: the step throws it.
 */
export async function linkUpdateOf(
  { commands, documents, workspaceService }: LinkUpdateServices,
  move: PathMove,
): Promise<() => Promise<void>> {
  const retargeted = workspaceService.invoke("workspace-links", {
    command: "retarget-links",
    payload: { move, openTexts: openDocumentTexts(documents) },
  });
  await Promise.allSettled([retargeted]);
  return async () => {
    const proposal = proposalOf(
      trans("Update links"),
      trans(
        "%s moved to %s. These links follow it. No file changes until you apply.",
        move.from,
        move.to,
      ),
      await retargeted,
    );
    if (proposal !== undefined) {
      commands.propose(proposal);
    }
  };
}
