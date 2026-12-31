/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FixAll command
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Applies Flowmark's machine-applicable fixes to the focused
 *                  document, the open documents or the workspace. Flowmark
 *                  decides which findings carry a `fix`; this command only
 *                  applies them.
 *
 *                  - 'preview-fix-all' { scope } asks the lint of the
 *                    workspace service for the plan: per document, the
 *                    fixes of one pass and the hash of the text they were
 *                    planned on. Nothing changes.
 *                  - 'commit-fix-all' { plan } applies the plan through the
 *                    journaled workspace-edit transaction, fenced by those
 *                    hashes: a document that changed since the preview is a
 *                    conflict, and then nothing is applied anywhere. Open
 *                    buffers change through the document authority and are
 *                    saved; closed files are written.
 *                  - 'apply-lint-fix' applies one fix of the Problems view.
 *
 * END HEADER
 */

import { askWorkspaceService } from "@common/workspace-connection/workspace-service-client";
import type { FixAllOutcome, FixAllPlan, FixAllRequest } from "@dts/common/fix-all";
import type { ApplyProblemFixRequest } from "@dts/common/problems";
import type { WorkspaceTextEdit } from "@dzack/pandoc-editor/references/types";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import { app } from "electron";
import type { AppServiceContainer } from "source/app/app-service-container";
import { applyWorkspaceEdit } from "../../util/workspace-edit-proposal";
import ZettlrCommand from "./zettlr-command";

export default class FixAll extends ZettlrCommand {
  constructor(app: AppServiceContainer) {
    super(app);
  }

  async applyProblemFix(request: ApplyProblemFixRequest): Promise<FixAllOutcome> {
    const isCurrent = await askWorkspaceService(this._app.workspaceService, "document-lint", {
      command: "has-current-fix",
      payload: request,
    });
    if (!isCurrent) {
      return { status: "conflict", documentPath: request.documentPath };
    }
    return await this.commit({
      documents: [
        {
          documentPath: request.documentPath,
          sourceHash: request.sourceHash,
          edits: [{ from: request.from, to: request.to, insert: request.replacement, rule: "" }],
        },
      ],
      documentsChecked: 1,
      unlinted: [],
    });
  }

  async preview(request: FixAllRequest): Promise<FixAllPlan> {
    const paths = this.documentsIn(request);
    const open = this._app.documents.loadedDocuments
      .filter(
        ({ filePath }) => hasMarkdownExt(filePath) && (paths === null || paths.includes(filePath)),
      )
      .map(({ filePath, document }) => ({ path: filePath, text: document.toString() }));
    return await askWorkspaceService(this._app.workspaceService, "document-lint", {
      command: "plan-fixes",
      payload: { paths, open },
    });
  }

  /** The documents of a scope; null for all of the workspace, which the service knows. */
  private documentsIn(request: FixAllRequest): string[] | null {
    switch (request.scope) {
      case "document":
        return [request.documentPath];
      case "open":
        return this._app.documents.loadedDocuments
          .map((document) => document.filePath)
          .filter((filePath) => hasMarkdownExt(filePath));
      case "workspace":
        return null;
    }
  }

  async commit(plan: FixAllPlan): Promise<FixAllOutcome> {
    const edits: WorkspaceTextEdit[] = plan.documents.flatMap((document) =>
      document.edits.map((edit) => ({
        documentPath: document.documentPath,
        range: { from: edit.from, to: edit.to },
        insert: edit.insert,
      })),
    );
    const expectedSourceHashes = Object.fromEntries(
      plan.documents.map((document) => [document.documentPath, document.sourceHash]),
    );
    const outcome = await applyWorkspaceEdit(this._app.documents, app.getPath("userData"), {
      edits,
      expectedSourceHashes,
    });
    return outcome.status === "conflict" ? outcome : { ...outcome, fixesApplied: edits.length };
  }
}
