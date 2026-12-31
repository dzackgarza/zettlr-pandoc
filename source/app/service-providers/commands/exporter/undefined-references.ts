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
 *                  half a minute to find the same. The answer is the lint of
 *                  the exported text, which the workspace service has for a
 *                  text that an editor shows.
 *
 * END HEADER
 */

import { promises as fs } from "node:fs";
import { askWorkspaceService } from "@common/workspace-connection/workspace-service-client";
import type LogProvider from "@providers/log";
import type WorkspaceServiceProvider from "@providers/workspace-service";
import type { MinimalFile } from "./types";

/** The rules of Flowmark for a key without a target. */
const RULES = new Set([
  "citation/missing-bibliography-entry",
  "reference/missing-workspace-definition",
  "reference/class-family-mismatch",
]);

/**
 * Names each citation and reference without a target. Without a lint there
 * is none to name: the export itself then finds them.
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
  const named: string[] = [];
  for (const { path, name, textFile } of sourceFiles) {
    const text = await fs.readFile(textFile, "utf8");
    try {
      const { diagnostics } = await askWorkspaceService(workspaceService, "document-lint", {
        command: "lint-text",
        payload: { path, text },
      });
      for (const { rule, from, to, message } of diagnostics) {
        // A block whose ID has the wrong prefix is a finding of its own; the
        // export lacks the target of the references to it.
        if (rule !== undefined && RULES.has(rule) && text.slice(from, to).includes("@")) {
          const line = text.slice(0, from).split("\n").length;
          named.push(`${name}:${line}: ${message}`);
        }
      }
    } catch (failure) {
      log.warning(
        `[Export] ${name} has no lint, so its references are not checked before the export`,
        failure,
      );
    }
  }
  return named;
}
