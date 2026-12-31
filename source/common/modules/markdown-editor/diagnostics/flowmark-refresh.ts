/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        flowmarkRefresh
 * CVM-Role:        Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Lints the text of an editor again when the workspace
 *                  service says that its lint is outdated: another document
 *                  defined a label, a bibliography changed, or the author
 *                  asked again for the lints that failed. The editor asks
 *                  again also after the service process ended, because the
 *                  notices of the time between did not arrive.
 *
 * END HEADER
 */

import { type EditorView, ViewPlugin } from "@codemirror/view";
import { workspaceService } from "@common/modules/workspace-service";
import { configField } from "../util/configuration";
import { externalLintAgain } from "./external-linter-adapter";

const views = new Set<EditorView>();

function lintAgain(isOutdated: (documentPath: string) => boolean): void {
  for (const view of views) {
    if (isOutdated(view.state.field(configField, false)?.metadata.path ?? "")) {
      view.dispatch({ effects: externalLintAgain.of(null) });
    }
  }
}

// The window has the listeners from the load of the module, so the set of
// its listeners does not change with each editor (#70).
workspaceService.on("document-lint-refresh", (paths) => {
  lintAgain((documentPath) => paths === null || paths.includes(documentPath));
});
workspaceService.onReconnect(() => {
  lintAgain(() => true);
});

export const flowmarkRefresh = ViewPlugin.define((view) => {
  views.add(view);
  return {
    destroy() {
      views.delete(view);
    },
  };
});
