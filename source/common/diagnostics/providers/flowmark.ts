/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        flowmarkDiagnosticProvider
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The lint of the workspace service for the text of one
 *                  editor. An aborted request ends the Flowmark process in
 *                  the service, unless someone else waits for that lint.
 *
 * END HEADER
 */

import type {
  ExternalDiagnostic,
  ExternalDiagnosticAction,
  ExternalLinter,
} from "@common/diagnostics/external-linter";
import { workspaceService } from "@common/modules/workspace-service";
import { askWorkspaceService } from "@common/workspace-connection/workspace-service-client";

export interface FlowmarkDiagnosticContext {
  /** Absent for a text without a file. */
  sourcePath?: string;
  /** Whether the author works in this editor, whose lint runs before that of the others. */
  focused: boolean;
}

export const flowmarkDiagnosticProvider: ExternalLinter<FlowmarkDiagnosticContext> = {
  id: "flowmark",
  async run({ text, context, signal }) {
    const { sourcePath, focused } = context;
    const diagnostics = await askWorkspaceService(
      workspaceService,
      "document-lint",
      { command: "lint-editor", payload: { path: sourcePath ?? "", text, focused } },
      signal,
    );
    return {
      diagnostics: diagnostics.map(
        (diagnostic): ExternalDiagnostic => ({
          from: diagnostic.from,
          to: diagnostic.to,
          severity: diagnostic.severity,
          message: diagnostic.message,
          source: `${diagnostic.source} (${diagnostic.rule})`,
          data: diagnostic.data,
          actions: diagnostic.suggestions?.map(
            (suggestion): ExternalDiagnosticAction => ({
              kind: "replace",
              name: suggestion.title,
              replacement: suggestion.replacement,
            }),
          ),
        }),
      ),
    };
  },
};
