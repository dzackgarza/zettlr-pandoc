/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ReferenceRename
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The preview of the rename of a label in the workspaces. A
 *                  window asks for it at the language server and shows the
 *                  changed lines. The edit stays here: the main process takes
 *                  it by the id of the preview and applies it, so a window
 *                  applies only the edit that the author saw.
 *
 * END HEADER
 */

import { randomUUID } from "node:crypto";
import type { IssuedReferenceRenamePreview } from "@dts/common/reference-rename";
import { markdownToAST } from "@dzack/pandoc-editor/markdown-utils/index";
import { previewReferenceRename } from "@dzack/pandoc-editor/references/compute-reference-edits";
import { extractReferencesFromAST } from "@dzack/pandoc-editor/references/extract-references";
import type { WorkspaceReferenceEdit } from "@dzack/pandoc-editor/references/types";
import { editedText, previewOf } from "@dzack/pandoc-editor/references/workspace-edit-preview";
import { readDocumentFile } from "@providers/fsal/util/document-file";
import type { DocumentTexts } from "../language-server/document-texts";
import type { ServiceConfig } from "../service-config";
import type { ServiceRegistry } from "../service-registry";
import type { WorkspaceIndex } from "../workspace-index";
import type { ReferenceTable } from "./reference-table";

export class ReferenceRename {
  /** The edit of the last preview. A new preview replaces it. */
  private previewed: { id: string; edit: WorkspaceReferenceEdit } | undefined;

  constructor(
    private readonly files: Pick<WorkspaceIndex, "whenIndexed">,
    private readonly texts: Pick<DocumentTexts, "openText">,
    private readonly references: Pick<ReferenceTable, "documentsNaming">,
    private readonly config: Pick<ServiceConfig, "get">,
    registry: Pick<ServiceRegistry, "handle">,
  ) {
    registry.handle("workspace-references", {
      "take-rename": ({ payload: { id } }) => {
        if (this.previewed?.id !== id) {
          return null;
        }
        const { edit } = this.previewed;
        this.previewed = undefined;
        return edit;
      },
    });
  }

  /**
   * The rename in each document that names one of the two labels, from the
   * present texts of those documents.
   */
  async preview(oldKey: string, newKey: string): Promise<IssuedReferenceRenamePreview> {
    this.previewed = undefined;
    await this.files.whenIndexed();
    const documents = await Promise.all(
      this.references.documentsNaming([oldKey, newKey]).map(async (documentPath) => {
        const source = await this.textOf(documentPath);
        const ast = markdownToAST(source, null, this.config.get("zkn.linkFormat"));
        return {
          documentPath,
          source,
          references: extractReferencesFromAST(documentPath, source, ast),
        };
      }),
    );
    const result = previewReferenceRename(
      documents.map(({ references }) => references),
      oldKey,
      newKey,
    );
    if (result.status === "rejected") {
      return result;
    }
    const { edit } = result;
    const id = randomUUID();
    this.previewed = { id, edit };
    return {
      status: "ok",
      id,
      documents: previewOf(
        documents.map(({ documentPath, source }) => ({
          documentPath,
          source,
          target: editedText(
            source,
            edit.edits.filter((change) => change.documentPath === documentPath),
          ),
        })),
      ),
    };
  }

  /**
   * The text that the edit applies to: that of an open document, or that
   * of the file.
   */
  private async textOf(documentPath: string): Promise<string> {
    return (
      this.texts.openText(documentPath)?.text.toString() ??
      (
        await readDocumentFile(documentPath).catch((cause: Error) => {
          throw new Error(`Could not read ${documentPath}: ${cause.message}`, { cause });
        })
      ).text
    );
  }
}
