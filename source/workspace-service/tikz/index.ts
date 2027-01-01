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
import {
  type TikzFigureCall,
  type TikzFigureInput,
  TikzFigures,
} from "@dzack/tikz-render/figure-owner";
import { resolveTikzRenderConfig } from "source/app/util/resolve-tikz-render-config";
import type { MainProcess } from "../main-process";
import { OS_PRIORITY, PROCESS_PRIORITY, type ProcessQueue } from "../process-queue";
import type { ServiceConfig } from "../service-config";
import type { ServiceProvider } from "../service-provider";
import type { ServiceRegistry } from "../service-registry";
import type { TikzCheckResult } from "./ipc-contract";

export class TikzFigureService implements ServiceProvider {
  private readonly figures: TikzFigures;
  private readonly contextListeners: Array<() => void> = [];

  constructor(
    private readonly _main: MainProcess,
    private readonly _config: ServiceConfig,
    private readonly _service: ServiceRegistry,
    processes: ProcessQueue,
    userData: string,
    home: string,
    env: NodeJS.ProcessEnv,
  ) {
    this.figures = new TikzFigures({
      config: async () =>
        await resolveTikzRenderConfig(this._config.get("tikz"), home, userData, env),
      enqueue: (run, options) => processes.enqueue(run, options),
      invalidated: (keys) => {
        this._service.broadcast("tikz-figures-invalidated", keys);
      },
      contextReplaced: () => {
        for (const listener of this.contextListeners) {
          listener();
        }
      },
      osPriority: OS_PRIORITY,
      report: (error) => {
        this._main.error(`[TikZ] ${error.message}`, error);
      },
    });

    this._service.handle("tikz-figures", {
      figure: async ({ payload }, { signal }) =>
        await this.figures.figure(payload, { priority: PROCESS_PRIORITY.shown, signal }),
      replaced: async ({ payload }) => {
        await this.figures.replaced(payload);
      },
      editing: async ({ payload }) => {
        await this.figures.editing(payload);
      },
      "editing-ended": async ({ payload }) => {
        this.figures.editingEnded(payload.docPath);
      },
    });
  }

  /** The outcome of the compile and what it was made with, for the lint of a document. */
  async check(
    request: TikzRenderRequest,
    call: TikzFigureCall,
  ): Promise<{ result: TikzCheckResult; inputs: TikzFigureInput[] }> {
    return await this.figures.check(request, call);
  }

  /** The present value of an input that `check` named (`TikzFigures.input`). */
  async input(name: string, changed: () => void, unwatched: () => void): Promise<string> {
    return await this.figures.input(name, changed, unwatched);
  }

  /** The digest of the settings, the template and the filter of the figures. */
  async contextHash(): Promise<string> {
    return await this.figures.contextHash();
  }

  /** A document closed or left the workspace (`TikzFigures.documentGone`). */
  documentGone(documentPath: string): void {
    this.figures.documentGone(documentPath);
  }

  onContextChanged(listener: () => void): void {
    this.contextListeners.push(listener);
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
