/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        lintTikzFigures
 * CVM-Role:        Test
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The TikZ figures for a spec that runs the document lint:
 *                  the owner of the workspace service, in the process of the
 *                  spec.
 *
 * END HEADER
 */

import { TikzFigures } from "@dzack/tikz-render/figure-owner";
import type { TikzRenderConfig } from "@dzack/tikz-render/tikz-render";
import type { DocumentLintDependencies } from "source/app/service-providers/document-lint";
import { resolveTikzRenderConfig } from "source/app/util/resolve-tikz-render-config";
import {
  createProcessQueue,
  enqueueProcess,
  PROCESS_PRIORITY,
} from "source/workspace-service/process-queue";

export function lintTikzFigures(
  config: () => Promise<TikzRenderConfig>,
): DocumentLintDependencies["tikzFigures"] {
  const processes = createProcessQueue();
  const figures = new TikzFigures({
    config,
    enqueue: (run, options) => enqueueProcess(processes, run, options),
    invalidated: () => {},
    report: (error) => {
      throw error;
    },
  });
  return {
    check: async (request, signal) =>
      await figures.check(request, { priority: PROCESS_PRIORITY.workspace, signal }),
    templateHash: async () => await figures.templateHash(),
  };
}

/** The figures with the settings of an author, as the application resolves them. */
export function authorTikzFigures(
  settings: { dataDir: string; figuresDir: string },
  home: string,
  userData: string,
): DocumentLintDependencies["tikzFigures"] {
  return lintTikzFigures(async () => await resolveTikzRenderConfig(settings, home, userData, {}));
}
