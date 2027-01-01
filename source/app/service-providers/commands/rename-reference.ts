/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        RenameReference command
 * CVM-Role:        <none>
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The commit and the undo of the rename of a reference key.
 *                  The language server previews the rename and keeps its
 *                  edit; a window commits it by the id of the preview, so it
 *                  commits only a rename that the author saw (#57). The
 *                  reference provider applies the edit.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import type { EditorEdits, WorkspaceEditStep } from "@dts/common/documents";
import type { CommitRenameOutcome, RenameStepOutcome } from "@dts/common/reference-rename";
import type DocumentManager from "@providers/documents";
import type { AppServiceContainer } from "source/app/app-service-container";
import ZettlrCommand from "./zettlr-command";

interface RenameReferenceServices extends Pick<AppServiceContainer, "references"> {
  documents: Pick<DocumentManager, "takeEditorEdits">;
  workspaceService: Pick<AppServiceContainer["workspaceService"], "invoke">;
}

export default class RenameReference extends ZettlrCommand<RenameReferenceServices> {
  /**
   * Takes a rename back or makes it again. An undo in an editor did this in
   * its own document: `edits` are of that editor, and the other documents
   * follow.
   */
  async step(arg: { step: WorkspaceEditStep; edits?: EditorEdits }): Promise<RenameStepOutcome> {
    if (arg.edits !== undefined) {
      await this._app.documents.takeEditorEdits(arg.edits);
    }
    return await this._app.references.stepRename(arg.step, arg.edits?.filePath);
  }

  /**
   * Commits the edit of a preview. The document first takes the edits of the
   * editor that asks: the preview read the text with them.
   */
  async commit(arg: { id: string; edits: EditorEdits }): Promise<CommitRenameOutcome> {
    await this._app.documents.takeEditorEdits(arg.edits);
    const edit = await this._app.workspaceService.invoke("workspace-references", {
      command: "take-rename",
      payload: { id: arg.id },
    });
    if (edit === null) {
      throw new Error(trans("The rename is no longer available. No file changed."));
    }
    return await this._app.references.commitRename(edit);
  }
}
