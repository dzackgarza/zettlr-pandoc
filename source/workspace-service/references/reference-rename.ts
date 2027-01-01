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
import { texReferenceSnapshot } from "@dzack/pandoc-editor/references/tex-references";
import type {
  DefinitionPlace,
  DocumentReferenceSnapshot,
  WorkspaceReferenceEdit,
} from "@dzack/pandoc-editor/references/types";
import { editedText, previewOf } from "@dzack/pandoc-editor/references/workspace-edit-preview";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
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
    private readonly references: Pick<ReferenceTable, "documentsNaming" | "ownLabelSites">,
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
   * present texts of those documents. A LaTeX document that gives the old
   * label itself keeps it: its references do not find the renamed block, and
   * a change would give a paper of its own another label. `authored` is the
   * definition where the author wrote the new key already.
   */
  async preview(
    oldKey: string,
    newKey: string,
    authored?: DefinitionPlace,
  ): Promise<IssuedReferenceRenamePreview> {
    this.previewed = undefined;
    await this.files.whenIndexed();
    const { references } = this;
    const markdown = references.documentsNaming([oldKey, newKey]).filter(hasMarkdownExt);
    const latex = references.documentsNaming([oldKey]).filter((file) => !hasMarkdownExt(file));
    const [changed = [], kept = []] = [false, true].map((own) =>
      latex.filter((file) => references.ownLabelSites(file, oldKey).length > 0 === own),
    );
    const documents = await Promise.all(
      [
        ...new Set([
          ...markdown,
          ...changed.flatMap((file) => [file, ...references.ownLabelSites(file, newKey)]),
        ]),
      ].map(async (documentPath) => {
        const source = await this.textOf(documentPath);
        return { documentPath, source, references: this.referencesIn(documentPath, source) };
      }),
    );
    const result = previewReferenceRename(
      documents.map(({ references }) => references),
      oldKey,
      newKey,
      authored,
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
      kept: kept.sort(),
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

  private referencesIn(documentPath: string, source: string): DocumentReferenceSnapshot {
    return hasMarkdownExt(documentPath)
      ? extractReferencesFromAST(
          documentPath,
          source,
          markdownToAST(source, null, this.config.get("zkn.linkFormat")),
        )
      : texReferenceSnapshot(documentPath, source);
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
