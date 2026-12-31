/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TikzFigureService
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The TikZ figures of the application: it runs the one owner
 *                  of the figures (`TikzFigures` of @dzack/tikz-render) with
 *                  the settings of the author. The views of each window and
 *                  the lint ask here, and each window hears which figures
 *                  are not valid any longer.
 *
 * END HEADER
 */

import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import { type TikzFigureCall, TikzFigures } from "@dzack/tikz-render/figure-owner";
import type PQueue from "p-queue";
import { resolveTikzRenderConfig } from "source/app/util/resolve-tikz-render-config";
import type { MainProcess } from "../main-process";
import { enqueueProcess, PROCESS_PRIORITY } from "../process-queue";
import type { ServiceConfig } from "../service-config";
import type { ServiceProvider } from "../service-provider";
import type { ServiceRegistry } from "../service-registry";
import type { TikzCheckResult } from "./ipc-contract";

export class TikzFigureService implements ServiceProvider {
  private readonly figures: TikzFigures;
  private readonly templateListeners: Array<() => void> = [];

  constructor(
    private readonly _main: MainProcess,
    private readonly _config: ServiceConfig,
    private readonly _service: ServiceRegistry,
    processes: PQueue,
    userData: string,
    home: string,
    env: NodeJS.ProcessEnv,
  ) {
    this.figures = new TikzFigures({
      config: async () =>
        await resolveTikzRenderConfig(this._config.get("tikz"), home, userData, env),
      enqueue: (run, options) => enqueueProcess(processes, run, options),
      invalidated: (keys) => {
        this._service.broadcast("tikz-figures-invalidated", keys);
      },
      contextReplaced: () => {
        for (const listener of this.templateListeners) {
          listener();
        }
      },
      report: (error) => {
        this._main.error(`[TikZ] ${error.message}`, error);
      },
    });

    this._service.handle("tikz-figures", {
      figure: async ({ payload }, { signal }) =>
        await this.figures.figure(payload, { priority: PROCESS_PRIORITY.visible, signal }),
    });
  }

  /** The outcome of the compile, for the lint of a document. */
  async check(request: TikzRenderRequest, call: TikzFigureCall): Promise<TikzCheckResult> {
    return await this.figures.check(request, call);
  }

  /** The digest of the template of the figures with the local files that it reads. */
  async templateHash(): Promise<string> {
    return await this.figures.templateHash();
  }

  onTemplateChanged(listener: () => void): void {
    this.templateListeners.push(listener);
  }

  async boot(): Promise<void> {
    this._main.verbose("TikZ figure service booting up");
    this._config.on("update", (option) => {
      if (option === undefined || option.startsWith("tikz")) {
        void this.figures.contextChanged();
      }
    });
  }

  async shutdown(): Promise<void> {
    this._main.verbose("TikZ figure service shutting down ...");
    await this.figures.close();
  }
}
