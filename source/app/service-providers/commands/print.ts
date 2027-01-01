/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Print command
 * CVM-Role:        <none>
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This command shows the print window.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import { app as electronApp, type WebContents } from "electron";
import { rmSync } from "fs";
import { mkdtemp } from "fs/promises";
import path from "path";
import type { AppServiceContainer } from "source/app/app-service-container";
import { pathToFileURL } from "url";
import { documentPage } from "./exporter/document-html";
import ZettlrCommand from "./zettlr-command";

export default class Print extends ZettlrCommand {
  constructor(app: AppServiceContainer) {
    super(app);
  }

  /**
   * Prints the current file (in: opening the print window)
   *
   * @param  {string}  evt The event name
   * @param  {any}     arg The argument
   */
  async run(_evt: string, arg?: string): Promise<void> {
    const filePath = arg;

    if (filePath == null) {
      throw new Error("Cannot print: no document was given.");
    }

    // A loaded document has its text without its file (§14).
    if (this._app.documents.isDocumentOpen(filePath)) {
      this._app.windows.showPrintWindow(filePath);
      return;
    }

    const file = await this._app.fsal.describeFile(filePath);
    this._app.windows.showPrintWindow(file.path);
  }

  /**
   * Writes the HTML export of the present text of a document for a print
   * window, and answers the address of the page. The page has a folder of its
   * own, which the window takes with it when it closes.
   */
  async page(filePath: string, window: WebContents): Promise<string> {
    const folder = await mkdtemp(path.join(electronApp.getPath("temp"), "zettlr-print-"));
    const remove = (): void => {
      rmSync(folder, { recursive: true, force: true });
    };
    window.once("destroyed", remove);
    return await documentPage(this._app, filePath, folder)
      .then((page) => pathToFileURL(page).href)
      .catch((failure: Error) => {
        // The author closed the window before the page was there.
        if (window.isDestroyed()) {
          return "";
        }
        throw failure;
      })
      .finally(() => {
        if (window.isDestroyed()) {
          remove();
        }
      });
  }

  /**
   * Prints the page of a print window alone, without the window around it,
   * when its formulas are typeset.
   */
  async send(window: WebContents): Promise<void> {
    const page = window.mainFrame.frames.at(0);
    if (page === undefined) {
      throw new Error(trans("The print window shows no page."));
    }
    await page.executeJavaScript(
      "Promise.resolve(window.MathJax?.startup?.promise).then(() => { window.print(); })",
      true,
    );
  }
}
