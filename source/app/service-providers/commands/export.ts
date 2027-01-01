/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Export command
 * CVM-Role:        <none>
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This command exports a single file.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import { PANDOC_WRITERS } from "@common/pandoc-util/pandoc-maps";
import { showNativeNotification } from "@common/util/show-notification";
import type AssetsProvider from "@providers/assets";
import type ConfigProvider from "@providers/config";
import type DocumentManager from "@providers/documents";
import type FSAL from "@providers/fsal";
import type LogProvider from "@providers/log";
import type LongRunningTaskProvider from "@providers/long-running-tasks";
import type WindowProvider from "@providers/windows";
import type WorkspaceServiceProvider from "@providers/workspace-service";
import { app as electronApp } from "electron";
import path from "path";
import type { AppServiceContainer } from "source/app/app-service-container";
import { openPath, revealPath } from "source/app/util/open-path";
import { type ResultServices, showResult } from "source/app/util/show-result";
import { makeExport } from "./exporter";
import { runnableExportItem } from "./exporter/document-html";
import { exportWorkingDirectory, withDocumentText } from "./exporter/document-source";
import { type ExportItem, exportItemKind } from "./exporter/export-items";
import { pdfFaults, staysFor } from "./exporter/pdf-faults";
import type { ExporterOptions } from "./exporter/types";
import { undefinedReferences } from "./exporter/undefined-references";
import { workspaceWikilinks } from "./exporter/wikilink-map-file";
import ZettlrCommand from "./zettlr-command";

/** The request to export one document. */
export interface ExportIPCAPI {
  /** The path of the document */
  file: string;
  /** The identity of the export item (`exporter/export-items.ts`) */
  item: string;
  /** Where the file of the export goes: "temp", "cwd" or "ask" */
  exportTo: string;
}

export default class Export extends ZettlrCommand {
  constructor(app: AppServiceContainer) {
    super(app);
  }

  /**
   * Exports a single file to another format.
   *
   * @param  {string} evt The event name
   * @param  {Object} arg An object containing hash and wanted extension.
   * @return {Boolean}     Whether or not the call succeeded.
   */
  async run(_evt: string, arg: ExportIPCAPI): Promise<void> {
    await exportDocument(this._app, arg);
  }
}

/** The services of the application that the export of one document uses. */
export interface DocumentExportServices {
  documents: Pick<DocumentManager, "isModified" | "isDocumentOpen" | "getDocument">;
  fsal: Pick<FSAL, "describeFile" | "isDir">;
  windows: ResultServices["windows"] &
    Pick<
      WindowProvider,
      "askDir" | "askExportAnyway" | "authorActs" | "showErrorMessage" | "withdrawMessage"
    >;
  lrt: LongRunningTaskProvider;
  config: ConfigProvider;
  assets: AssetsProvider;
  log: LogProvider;
  workspaceService: Pick<WorkspaceServiceProvider, "invoke">;
}

/**
 * Exports one document with one profile.
 *
 * @param   {DocumentExportServices}  app  The services of the application
 * @param   {ExportIPCAPI}            arg  The document, the profile and the destination
 */
export async function exportDocument(
  app: DocumentExportServices,
  arg: ExportIPCAPI,
): Promise<void> {
  const { file, exportTo } = arg;

  const item = await runnableExportItem(app.assets, arg.item);

  // We must have an absolute path given in file
  const { path: documentPath, name, ext, dir } = await app.fsal.describeFile(file);

  app.windows.withdrawMessage(documentPath);
  await withDocumentText(app.documents, documentPath, async (textFile) => {
    const cwd = await exportWorkingDirectory(app, documentPath, textFile);
    const exportOf = (source: string, targetDirectory: string): ExporterOptions => {
      return {
        item,
        targetDirectory,
        sourceFiles: [{ path: documentPath, name, ext, textFile: source }],
        cwd,
        commandSubject: { argument: documentPath, cwd: dir },
      };
    };

    // A command gets the document as it is on disk and decides itself what
    // it writes: it has no destination to ask for.
    if (item.engine.kind === "command") {
      await runDocumentExport(app, arg, item, exportOf(documentPath, dir));
      return;
    }

    const targetDirectory = await exportDirectory(app, exportTo, dir);
    if (targetDirectory !== undefined) {
      await runDocumentExport(app, arg, item, exportOf(textFile, targetDirectory));
    }
  }).catch((failure: Error) => {
    app.windows.showErrorMessage(
      trans("Export error"),
      failure.message,
      undefined,
      staysFor(documentPath),
    );
    app.log.error(failure.message, failure);
  });
}

/** The folder that the export writes to, or undefined when the author chooses none. */
async function exportDirectory(
  app: DocumentExportServices,
  exportTo: string,
  folder: string,
): Promise<string | undefined> {
  switch (exportTo) {
    case "ask": {
      const chosen = await app.windows.askDir(
        trans("Choose export destination"),
        null,
        trans("Save"),
      );
      return chosen.at(0);
    }
    case "temp":
      return electronApp.getPath("temp");
    default:
      return folder;
  }
}

/**
 * Runs the export of one document and tells the author its result.
 *
 * @param   {DocumentExportServices}  app              The services of the application
 * @param   {ExportIPCAPI}            arg              The document and the destination
 * @param   {ExportItem}              item             The export item
 * @param   {ExporterOptions}         exporterOptions  What the exporter gets
 */
async function runDocumentExport(
  app: DocumentExportServices,
  arg: ExportIPCAPI,
  item: ExportItem,
  exporterOptions: ExporterOptions,
): Promise<void> {
  const { file } = arg;
  const [{ path: subject }] = exporterOptions.sourceFiles;

  const task = app.lrt.registerTask(
    trans("Exporting file %s", path.basename(file)),
    trans("Exporting using profile %s", item.id),
  );

  // Call the exporter. Don't throw the "big" error as this is single-file export
  try {
    // A command decides itself what it does with the document.
    const known =
      item.engine.kind === "command"
        ? []
        : await undefinedReferences(app.workspaceService, exporterOptions.sourceFiles, app.log);
    if (known.length > 0 && !(await app.windows.askExportAnyway(known))) {
      task.endTask("abort");
      return;
    }

    const acts = app.windows.authorActs;
    app.log.verbose(
      `[Exporter] Exporting ${exporterOptions.sourceFiles.length} files to ${exporterOptions.targetDirectory}`,
    );
    const output = await makeExport(
      exporterOptions,
      app.log,
      app.config,
      app.assets,
      workspaceWikilinks(app.workspaceService),
      app.workspaceService,
    );
    if (output.code !== 0) {
      const title = trans("Export failed");
      const message =
        item.engine.kind === "command"
          ? trans("The command ended with the exit code %s.", output.code)
          : trans("The export of %s wrote no file.", path.basename(file));
      app.windows.showErrorMessage(title, message, output.stderr.join("\n"), {
        errors: output.texErrors,
        ...staysFor(subject),
      });
      task.endTask("error", new Error(`Export failed with status ${output.code}`));
      return;
    }

    const { targetFile } = output;
    if (targetFile === null) {
      // A command decides what it writes: the export names no file to open.
      app.log.info(`[Export] ${item.id} ended for ${path.basename(file)}.`);
      if (output.stdout.length > 0) {
        app.log.info("This export command produced additional output.", output.stdout);
      }
      showNativeNotification(trans("Exported with %s", item.id));
      task.update({ info: trans("Exported file successfully.") });
      task.endTask("success");
      return;
    }

    app.log.info(`Successfully exported file to ${targetFile}`);
    const kind = exportItemKind(item);
    const readableFormat = kind in PANDOC_WRITERS ? PANDOC_WRITERS[kind] : kind;
    const faults = pdfFaults(output, known);
    if (faults !== undefined) {
      // The recipe wrote the PDF of a document with a fault. The author gets
      // the fault, and no message that reads as an export without one.
      app.log.warning(`[Export] ${targetFile} has faults`, faults.errors);
      app.windows.showErrorMessage(
        faults.title,
        `${trans("The export wrote %s.", targetFile)} ${faults.meaning}`,
        undefined,
        { errors: faults.errors, ...staysFor(subject) },
      );
    }
    // The export is done when the file is written. An open of the file
    // that the desktop refuses is a message of its own, and the command
    // does not wait for the application that shows the file. A textbundle is
    // a folder and a textpack an archive: the file browser shows them, as no
    // application opens them.
    const isBundle = item.engine.kind === "bundle";
    const openExportedFile = (): void => {
      (isBundle ? revealPath(targetFile) : openPath(targetFile)).catch((refusal: Error) => {
        app.log.error(refusal.message, refusal);
        app.windows.showErrorMessage(trans("Could not open the exported file"), refusal.message);
      });
    };
    if (faults === undefined) {
      showNativeNotification(trans("Exported to %s", targetFile), undefined, openExportedFile);
    }
    task.update({
      title:
        faults === undefined
          ? trans("File %s has been exported", path.basename(file))
          : trans("File %s has been exported with errors", path.basename(file)),
      info: trans("%s: %s", readableFormat, targetFile),
      successInteraction: openExportedFile,
    });
    task.endTask("success");

    if (app.config.get().export.autoOpenExportedFiles) {
      void showResult(app, acts, {
        title: trans("File %s has been exported", path.basename(file)),
        message: targetFile,
        action: isBundle ? trans("Show") : trans("Open"),
        open: openExportedFile,
      });
    }
  } catch (err: unknown) {
    if (err instanceof Error) {
      const message: string = err.message;
      app.windows.showErrorMessage(trans("Export error"), message, undefined, staysFor(subject));
      app.log.error(message, err);
      task.endTask("error", err);
    } else {
      app.log.error("Export failed with an unknown error.", err);
      task.endTask("error", new Error("Unknown error"));
    }
  }
}
