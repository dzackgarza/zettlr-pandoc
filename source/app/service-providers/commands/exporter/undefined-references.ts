/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        undefinedReferences
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The citations and references of the documents of an export
 *                  that have no target. The editor marks each one as an
 *                  error, so an export can name them before TeX runs for
 *                  half a minute to find the same. This reads what the lint
 *                  has found, and starts no lint: a thesis takes Flowmark a
 *                  minute, and an author who exports does not wait for a
 *                  check. The recipe names what is not known here.
 *
 * END HEADER
 */

import { askWorkspaceService } from "@common/workspace-connection/workspace-service-client";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import { readDocumentFile } from "@providers/fsal/util/document-file";
import type LogProvider from "@providers/log";
import type WorkspaceServiceProvider from "@providers/workspace-service";
import type { DocumentLintLookup } from "source/workspace-service/document-lint/ipc-contract";
import type { MinimalFile } from "./types";

/** The rules of Flowmark for a key without a target. */
const RULES = new Set([
  "citation/missing-bibliography-entry",
  "reference/missing-workspace-definition",
  "reference/class-family-mismatch",
]);

/**
 * Names each citation and reference without a target that the lint of the
 * exported text has found, as the Problems list shows them.
 *
 * @param   {MinimalFile[]}  sourceFiles  The documents of the export
 *
 * @return  {Promise<string[]>}           One line for each, in the order of the text
 */
export async function undefinedReferences(
  workspaceService: Pick<WorkspaceServiceProvider, "invoke">,
  sourceFiles: MinimalFile[],
  log: Pick<LogProvider, "warning">,
): Promise<string[]> {
  const documents = await Promise.all(
    sourceFiles.map(async ({ path, name, textFile }) => ({
      path,
      name,
      text: (await readDocumentFile(textFile)).text,
    })),
  );
  let known: DocumentLintLookup[];
  try {
    known = await askWorkspaceService(workspaceService, "document-lint", {
      command: "results",
      payload: documents.map(({ path, text }) => ({ path, revision: sha256Text(text) })),
    });
  } catch (failure) {
    log.warning("[Export] The references are not checked before the export", failure);
    return [];
  }
  return documents.flatMap(({ name, text }, index) => {
    const { current, record } = known[index];
    if (!current || record === undefined) {
      return [];
    }
    return record.diagnostics
      .filter(
        // A block whose ID has the wrong prefix is a finding of its own; the
        // export lacks the target of the references to it.
        ({ rule, from, to }) =>
          rule !== undefined && RULES.has(rule) && text.slice(from, to).includes("@"),
      )
      .map(({ from, message }) => `${name}:${text.slice(0, from).split("\n").length}: ${message}`);
  });
}
