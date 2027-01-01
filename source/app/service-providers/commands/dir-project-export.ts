/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DirProjectExport command
 * CVM-Role:        <none>
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This command exports a directory as project.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import { showNativeNotification } from "@common/util/show-notification";
import type { DocumentError } from "@dts/common/author-message";
import type LogProvider from "@providers/log";
import type WorkspaceServiceProvider from "@providers/workspace-service";
import { stat } from "fs/promises";
import path from "path";
import type { AppServiceContainer } from "source/app/app-service-container";
import { openPath } from "source/app/util/open-path";
import { type ResultServices, showResult } from "source/app/util/show-result";
import { isHtmlWriter, isTexWriter, PANDOC_WRITERS } from "source/common/pandoc-util/pandoc-maps";
import { parseReaderWriter } from "source/common/pandoc-util/parse-reader-writer";
import type { DirDescriptor, ProjectSettings } from "source/types/common/fsal";
import type AssetsProvider from "../assets";
import type ConfigProvider from "../config";
import type FSAL from "../fsal";
import type LongRunningTaskProvider from "../long-running-tasks";
import type WindowProvider from "../windows";
import { makeExport } from "./exporter";
import {
  type ExportItem,
  type ExportItemEntry,
  exportItemKind,
  exportItemOfProjectEntry,
} from "./exporter/export-items";
import { type PdfFaults, pdfFaults, staysFor } from "./exporter/pdf-faults";
import { projectOverride } from "./exporter/resolve-export";
import type { ExporterOptions, MinimalFile } from "./exporter/types";
import { undefinedReferences } from "./exporter/undefined-references";
import { workspaceWikilinks } from "./exporter/wikilink-map-file";
import ZettlrCommand from "./zettlr-command";

/**
 * Converts a path fragment to use Windows path separators by replacing / with \
 *
 * @param   {string}  pathFragment  The path fragment
 *
 * @return  {string}                The path fragment using Windows conventions.
 */
function pathToWin(pathFragment: string): string {
  return pathFragment.replace(/\//g, "\\");
}

export default class DirProjectExport extends ZettlrCommand {
  constructor(app: AppServiceContainer) {
    super(app);
  }

  /**
   * Exports the current project.
   * @param {String} evt The event name
   * @param  {Object} arg The hash of a directory.
   */
  async run(evt: string, arg: string): Promise<boolean> {
    return await exportProject(this._app, arg);
  }
}

/** The services of the application that a Project export uses. */
export interface ProjectExportServices {
  fsal: FSAL;
  assets: AssetsProvider;
  config: ConfigProvider;
  log: LogProvider;
  lrt: LongRunningTaskProvider;
  workspaceService: Pick<WorkspaceServiceProvider, "invoke">;
  windows: ResultServices["windows"] &
    Pick<WindowProvider, "askExportAnyway" | "authorActs" | "showErrorMessage" | "withdrawMessage">;
}

/**
 * Exports a Project with each profile of its settings.
 *
 * @param   {ProjectExportServices}  app  The services of the application
 * @param   {string}                 arg  The path of the Project folder
 *
 * @return  {Promise<boolean>}            Whether each profile exported
 */
export async function exportProject(app: ProjectExportServices, arg: string): Promise<boolean> {
  // First get the directory
  const dir = await app.fsal.getAnyDirectoryDescriptor(arg);

  if (dir === undefined) {
    throw new Error(`Could not export the project: ${arg} is not a loaded directory.`);
  }

  const config = dir.settings.project;

  if (config === null) {
    throw new Error(`Could not export the project: ${dir.name} is not a project.`);
  }

  app.windows.withdrawMessage(dir.path);

  // The export takes each chapter of the settings that is a file on disk.
  // The file filters decide what the file manager lists, not which files a
  // Project holds (§10). The author gets a message that names each other
  // chapter with its cause.
  const chapters = await Promise.all(
    config.files.map(async (file) => {
      // The settings hold Unix paths relative to the Project folder.
      const absPath = path.join(dir.path, process.platform === "win32" ? pathToWin(file) : file);
      const problem = await stat(absPath).then(
        (stats) => (stats.isFile() ? undefined : `${file}: ${absPath} is not a file`),
        (error: NodeJS.ErrnoException) => `${file}: ${error.message}`,
      );
      return { absPath, problem };
    }),
  );
  const existingFilesWithSorting = chapters
    .filter((chapter) => chapter.problem === undefined)
    .map((chapter) => chapter.absPath);
  const missingChapters = chapters.flatMap((chapter) =>
    chapter.problem === undefined ? [] : [chapter.problem],
  );

  if (existingFilesWithSorting.length === 0) {
    app.log.warning("[Project] Aborting project export: No files to export");
    app.windows.showErrorMessage(
      trans("Cannot export project"),
      trans(
        "There are no files selected for export. Please select files to be included in the project settings.",
      ),
    );
    return false; // Cannot export
  } else if (missingChapters.length > 0) {
    app.windows.showErrorMessage(
      trans("Project File Mismatch"),
      trans(
        "One or more files of the project settings are not on disk or cannot be read. The export leaves them out.",
      ),
      missingChapters.join("\n"),
    ); // Don't return, because we still can export
  }

  const items = await app.assets.listExportItems();

  const sourceFiles = existingFilesWithSorting.map((file) => {
    return { path: file, name: path.basename(file), ext: path.extname(file), textFile: file };
  });
  // Each profile exports the same chapters, so the author is asked one time.
  const known = await undefinedReferences(app.workspaceService, sourceFiles, app.log);
  if (known.length > 0 && !(await app.windows.askExportAnyway(known))) {
    return false;
  }

  const acts = app.windows.authorActs;
  // One exporter that stops does not stop the other ones. The author gets
  // one message for the whole export.
  const failed: FailedExporter[] = [];
  const withFaults: ExporterWithFaults[] = [];
  for (const entry of config.profiles) {
    const item = exportItemOfProjectEntry(entry, items);
    const name = item === undefined ? entry : item.id;
    try {
      const faults = await exportWith(app, dir, config, sourceFiles, item, known);
      if (faults !== undefined) {
        app.log.warning(
          `[Project] ${config.title} exported with ${name}, and the PDF has faults`,
          faults.errors,
        );
        withFaults.push({ name, faults });
      }
    } catch (err: unknown) {
      const cause = err instanceof Error ? err.message : String(err);
      const { errors, output } = err instanceof ExportFailure ? err : { errors: [], output: "" };
      app.log.error(
        `[Project] ${config.title} did not export with ${name}: ${[cause, output].join("\n").trim()}`,
        err,
      );
      failed.push({ name, cause, errors, output });
    }
  }

  if (failed.length > 0) {
    const names = failed.map((exporter) => exporter.name).join(", ");
    app.windows.showErrorMessage(
      trans("Export error"),
      failed.length === config.profiles.length
        ? trans('Could not export the Project "%s" with %s.', config.title, names)
        : trans(
            'Could not export the Project "%s" with %s. The other profiles exported.',
            config.title,
            names,
          ),
      failed
        .filter(({ output }) => output !== "")
        .map(({ name, output }) => `${name}\n${output}`)
        .join("\n\n"),
      {
        errors: [
          ...failed.flatMap(({ name, cause, errors }) => [
            { text: trans("%s: %s", name, cause) },
            ...errors,
          ]),
          ...withFaults.flatMap(({ name, faults }) => [
            { text: trans("%s: exported with errors", name) },
            ...faults.errors,
          ]),
        ],
        ...staysFor(dir.path),
      },
    );
    return false;
  }

  if (withFaults.length > 0) {
    // Each profile exported. The recipe wrote a PDF of chapters with a fault:
    // the author gets the faults, and no message that reads as an export
    // without one.
    const [{ faults }] = withFaults;
    app.windows.showErrorMessage(
      faults.title,
      `${trans('The Project "%s" is exported to %s.', config.title, dir.path)} ${faults.meaning}`,
      undefined,
      {
        errors: withFaults.flatMap(({ name, faults: { errors } }) => [{ text: name }, ...errors]),
        ...staysFor(dir.path),
      },
    );
    return true;
  }

  const open = (): void => {
    openShowingRefusal(app, dir.path);
  };
  const notificationShown = await showNativeNotification(
    trans('Project "%s" successfully exported. Click to show.', config.title),
    trans("Project Export"),
    open,
  );

  if (!notificationShown) {
    void showResult(app, acts, {
      title: trans("Project Export"),
      message: trans('The Project "%s" is exported to %s.', config.title, dir.path),
      action: trans("Show"),
      open,
    });
  }

  return true;
}

/** An exporter of a Project that did not export, and why. */
interface FailedExporter extends Pick<ExportFailure, "errors" | "output"> {
  name: string;
  cause: string;
}

/** An exporter that ran and wrote no file. */
class ExportFailure extends Error {
  constructor(
    message: string,
    readonly errors: DocumentError[],
    readonly output: string,
  ) {
    super(message);
  }
}

/** An exporter of a Project that wrote a PDF with faults. */
interface ExporterWithFaults {
  name: string;
  faults: PdfFaults;
}

/**
 * Exports a Project with one export item. It rejects with the cause when the
 * item did not export.
 *
 * @param   {AppServiceContainer}        app     The ASC
 * @param   {DirDescriptor}              dir     The Project folder
 * @param   {ProjectSettings}            config  The Project settings
 * @param   {MinimalFile[]}                   sourceFiles The files of the Project, in order
 * @param   {ExportItemEntry|undefined}  item    The item that the entry of the
 *                                               Project names, if one has the name
 *
 * @param   {string[]}  known  The undefined references that the author exports with
 *
 * @return  {Promise<PdfFaults|undefined>}  The faults of a PDF that the item
 *                                          still wrote; undefined without one
 */
async function exportWith(
  app: ProjectExportServices,
  dir: DirDescriptor,
  config: ProjectSettings,
  sourceFiles: MinimalFile[],
  item: ExportItemEntry | undefined,
  known: string[],
): Promise<PdfFaults | undefined> {
  if (item === undefined) {
    throw new Error(trans("No profile and no export command has this name."));
  }
  if (item.isInvalid) {
    throw new Error(item.reason);
  }
  return await exportUsingItem(app, dir, config, sourceFiles, item, known);
}

/**
 * Exports a Project with an item that can run.
 *
 * @param   {AppServiceContainer}  app     The ASC
 * @param   {DirDescriptor}        dir     The directory
 * @param   {ProjectSettings}      config  The project settings
 * @param   {MinimalFile[]}             sourceFiles The files of the Project, in order
 * @param   {ExportItem}           item    The export item
 *
 * @param   {string[]}  known  The undefined references that the author exports with
 *
 * @return  {Promise<PdfFaults|undefined>}  The faults of a PDF that the item
 *                                          still wrote; undefined without one
 */
async function exportUsingItem(
  app: ProjectExportServices,
  dir: DirDescriptor,
  config: ProjectSettings,
  sourceFiles: MinimalFile[],
  item: ExportItem,
  known: string[],
): Promise<PdfFaults | undefined> {
  const isCommand = item.engine.kind === "command";
  const task = app.lrt.registerTask(
    trans('Exporting project "%s"', config.title),
    isCommand
      ? trans("Exporting using custom command %s", item.id)
      : trans("Exporting using profile %s", item.id),
  );
  const stop = (err: Error): never => {
    task.update({
      title: trans('Could not export project "%s".', config.title),
      info: isCommand
        ? trans("Export with command %s was unsuccessful: %s.", item.id, err.message)
        : trans("Export with profile %s was unsuccessful: %s.", item.id, err.message),
    });
    task.endTask("error", err);
    throw err;
  };

  const opt: ExporterOptions = {
    item,
    sourceFiles,
    targetDirectory: dir.path,
    cwd: dir.path,
    // A command gets the folder of the Project and runs in it.
    commandSubject: { argument: dir.path, cwd: dir.path },
    // The template and the citation style of the Project for this item
    // (`projectOverride`): the record that the Project window shows for the
    // item is made of the same values.
    defaultsOverride: {
      title: config.title,
      ...projectOverride(item, {
        templates: config.templates,
        cslStyle: typeof config.cslStyle === "string" ? config.cslStyle : "",
      }),
    },
  };

  app.log.info(`[Project] Exporting ${config.title} using ${item.id}.`);
  const result = await makeExport(
    opt,
    app.log,
    app.config,
    app.assets,
    workspaceWikilinks(app.workspaceService),
    app.workspaceService,
  ).catch(stop);
  if (result.code !== 0) {
    stop(
      new ExportFailure(
        isCommand
          ? trans("The command ended with the exit code %s.", result.code)
          : trans("The export ended with the exit code %s.", result.code),
        result.texErrors,
        result.stderr.join("\n").trim(),
      ),
    );
  }

  const { targetFile } = result;
  if (targetFile === null) {
    // A command decides what it writes: the export names no file to open.
    task.endTask("success");
    return undefined;
  }

  const kind = exportItemKind(item);
  const readableFormat = kind in PANDOC_WRITERS ? PANDOC_WRITERS[kind] : kind;
  const faults = pdfFaults(result, known);
  task.update({
    title:
      faults === undefined
        ? trans('Project "%s" has been exported.', config.title)
        : trans('Project "%s" has been exported with errors.', config.title),
    info: trans("%s: %s", readableFormat, targetFile),
    successInteraction: () => {
      openShowingRefusal(app, targetFile);
    },
  });
  task.endTask("success");
  return faults;
}

/**
 * Opens an export or the Project folder with the application of the desktop.
 * The export does not wait for that application; a refusal is a message of
 * its own.
 */
function openShowingRefusal(
  app: Pick<ProjectExportServices, "log" | "windows">,
  target: string,
): void {
  openPath(target).catch((refusal: Error) => {
    app.log.error(refusal.message, refusal);
    app.windows.showErrorMessage(trans("Could not open the export"), refusal.message);
  });
}
