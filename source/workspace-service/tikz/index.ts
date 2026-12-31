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

import { TikzFigures } from "@dzack/tikz-render/figure-owner";
import type PQueue from "p-queue";
import { resolveTikzRenderConfig } from "source/app/util/resolve-tikz-render-config";
import type { MainProcess } from "../main-process";
import { enqueueProcess, PROCESS_PRIORITY } from "../process-queue";
import type { ServiceConfig } from "../service-config";
import type { ServiceProvider } from "../service-provider";
import type { ServiceRegistry } from "../service-registry";

export class TikzFigureService implements ServiceProvider {
  private readonly figures: TikzFigures;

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
      report: (error) => {
        this._main.error(`[TikZ] ${error.message}`, error);
      },
    });

    this._service.handle("tikz-figures", {
      figure: async ({ payload }, { signal }) =>
        await this.figures.figure(payload, { priority: PROCESS_PRIORITY.visible, signal }),
      check: async ({ payload }, { signal }) =>
        await this.figures.check(payload, { priority: PROCESS_PRIORITY.workspace, signal }),
      "template-hash": async () => await this.figures.templateHash(),
    });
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
