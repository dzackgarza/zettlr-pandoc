/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        RenameTag command
 * CVM-Role:        <none>
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This command offers the rename of a tag across all files:
 *                  it sends the window the proposal of the edit of each file
 *                  that has the tag. No file changes until the author
 *                  applies it, and then each file changes or none does.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import type { AppServiceContainer } from "source/app/app-service-container";
import { unsavedDocumentTexts } from "source/app/util/unsaved-document-texts";
import { proposalOf } from "source/app/util/workspace-edit-proposal";
import ZettlrCommand from "./zettlr-command";

export default class RenameTag extends ZettlrCommand {
  constructor(app: AppServiceContainer) {
    super(app);
  }

  /**
   * Proposes the replacement of a tag in each file that has it. The text of
   * an open document is the text of its buffer.
   *
   * @param {String} evt The event name
   * @param  {Object} arg The old and the new name of the tag.
   * @return {boolean} Whether a file has the tag; then the window shows the edit.
   */
  async run(evt: string, arg: { oldName: string; newName: string }): Promise<boolean> {
    const oldName: string = arg.oldName;
    const newName: string = arg.newName.trim();
    if (newName === "") {
      throw new Error(trans('The tag "%s" needs a new name.', oldName));
    }

    const documents = await this._app.workspaceService.invoke("workspace-tags", {
      command: "rename-tag",
      payload: { oldName, newName, unsavedTexts: unsavedDocumentTexts(this._app.documents) },
    });

    const proposal = proposalOf(
      trans("Rename tag"),
      trans(
        'The tag "%s" becomes "%s" in these files. No file changes until you apply.',
        oldName,
        newName,
      ),
      documents,
    );
    if (proposal === undefined) {
      return false;
    }
    this._app.commands.propose(proposal);
    return true;
  }
}
