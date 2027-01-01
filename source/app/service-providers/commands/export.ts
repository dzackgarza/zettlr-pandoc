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
import { promises as fs } from "fs";
import path from "path";
import type { AppServiceContainer } from "source/app/app-service-container";
import { openPath, revealPath } from "source/app/util/open-path";
import { type ResultServices, showResult } from "source/app/util/show-result";
import { makeExport } from "./exporter";
import { type ExportItem, exportItemKind } from "./exporter/export-items";
import { pdfFaults } from "./exporter/pdf-faults";
import type { ExporterOptions } from "./exporter/types";
import { undefinedReferences } from "./exporter/undefined-references";
import { workspaceWikilinks } from "./exporter/wikilink-map-file";
import ZettlrCommand from "./zettlr-command";

/**
 * Reads the `zettlr.pandoc_working_dir` override out of a file's frontmatter.
 * The frontmatter holds whatever YAML the user wrote, so every step down to the
 * value is checked.
 *
 * @param   {unknown}          frontmatter  The file's parsed frontmatter
 *
 * @return  {string|undefined}              The declared directory, if any
 */
function frontmatterWorkingDir(frontmatter: unknown): string | undefined {
  if (!(frontmatter instanceof Object) || !("zettlr" in frontmatter)) {
    return undefined;
  }

  const { zettlr } = frontmatter;
  if (!(zettlr instanceof Object) || !("pandoc_working_dir" in zettlr)) {
    return undefined;
  }

  const workingDir = zettlr.pandoc_working_dir;
  return typeof workingDir === "string" ? workingDir : undefined;
}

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
  documents: Pick<DocumentManager, "isModified" | "getDocument">;
  fsal: Pick<FSAL, "describeFile" | "isDir">;
  windows: ResultServices["windows"] &
    Pick<WindowProvider, "askDir" | "askExportAnyway" | "authorActs" | "showErrorMessage">;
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

  // The window names the item; the list of the main process decides what
  // the name means.
  const entry = (await app.assets.listExportItems()).find((item) => item.id === arg.item);
  if (entry === undefined) {
    throw new Error(trans("No export item has the name %s.", arg.item));
  }
  if (entry.isInvalid) {
    throw new Error(trans("The export item %s cannot run: %s", entry.id, entry.reason));
  }
  const item = entry;

  // We must have an absolute path given in file
  const fileDescriptor = await app.fsal.describeFile(file);

  // The export runs in the folder of the document. A document can name
  // another folder in its front matter (zettlr.pandoc_working_dir), as an
  // absolute path or as a path from its own folder.
  let cwd = fileDescriptor.dir;
  const declaredWorkingDir =
    fileDescriptor.type === "file"
      ? frontmatterWorkingDir(
          (
            await app.workspaceService.invoke("workspace-index", {
              command: "get-document-preview",
              payload: file,
            })
          ).frontmatter,
        )
      : undefined;
  if (declaredWorkingDir !== undefined) {
    cwd = path.resolve(fileDescriptor.dir, declaredWorkingDir);
    if (!(await app.fsal.isDir(cwd))) {
      app.windows.showErrorMessage(
        trans("Export error"),
        trans(
          "%s declares the working directory %s, which is no folder. The document was not exported.",
          fileDescriptor.name,
          cwd,
        ),
      );
      return;
    }
  }

  const { path: documentPath, name, ext } = fileDescriptor;
  const exportOf = (textFile: string, targetDirectory: string): ExporterOptions => {
    return {
      item,
      targetDirectory,
      sourceFiles: [{ path: documentPath, name, ext, textFile }],
      cwd,
      commandSubject: { argument: documentPath, cwd: fileDescriptor.dir },
    };
  };

  // A command gets the document as it is on disk and decides itself what
  // it writes: it has no destination to ask for.
  if (item.engine.kind === "command") {
    await runDocumentExport(app, arg, item, exportOf(documentPath, fileDescriptor.dir));
    return;
  }

  let targetDirectory = fileDescriptor.dir;
  switch (exportTo) {
    case "ask": {
      const folderSelection = await app.windows.askDir(
        trans("Choose export destination"),
        null,
        trans("Save"),
      );
      // The author cancelled the dialog: a choice, and no failure.
      if (folderSelection.length === 0) {
        return;
      }
      targetDirectory = folderSelection[0];
      break;
    }
    case "temp":
      targetDirectory = electronApp.getPath("temp");
      break;
    case "cwd":
    default:
      break;
  }

  if (!app.documents.isModified(file)) {
    await runDocumentExport(app, arg, item, exportOf(documentPath, targetDirectory));
    return;
  }

  // The document has unsaved text. The export is of that text, as the
  // document that it is: its path, its folder and its resources stay. The
  // text goes to a file in a directory of this export, which the export
  // removes.
  const scratch = await fs.mkdtemp(path.join(electronApp.getPath("temp"), "zettlr-export-"));
  const textFile = path.join(scratch, name);
  await app.documents
    .getDocument(file)
    .then(async (unsaved) => {
      await fs.writeFile(textFile, unsaved.content, { encoding: "utf8" });
      await runDocumentExport(app, arg, item, exportOf(textFile, targetDirectory));
    })
    .finally(async () => {
      await fs.rm(scratch, { recursive: true });
    });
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
      const contents = output.stderr.join("\n");
      app.windows.showErrorMessage(title, message, contents);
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
      app.log.warning(`[Export] ${targetFile} has faults`, faults.list);
      app.windows.showErrorMessage(
        faults.title,
        `${trans("The export wrote %s.", targetFile)} ${faults.meaning}`,
        faults.list.join("\n"),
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
      app.windows.showErrorMessage(trans("Export error"), message);
      app.log.error(message, err);
      task.endTask("error", err);
    } else {
      app.log.error("Export failed with an unknown error.", err);
      task.endTask("error", new Error("Unknown error"));
    }
  }
}
