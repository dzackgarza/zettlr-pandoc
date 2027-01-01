/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The HTML of a document
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The print window and "Copy as HTML" show a document as its
 *                  HTML export does: both run the export item `HTML.yaml`
 *                  (`makeExport`), with its filters, its bibliography and its
 *                  numbers. No other code of the application renders a
 *                  document for the outside, so the three cannot differ.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import type { DocumentExcerpt } from "@common/language-server/document-excerpt";
import type AssetsProvider from "@providers/assets";
import type ConfigProvider from "@providers/config";
import type DocumentManager from "@providers/documents";
import type FSAL from "@providers/fsal";
import type LogProvider from "@providers/log";
import type WorkspaceServiceProvider from "@providers/workspace-service";
import { app as electronApp } from "electron";
import { promises as fs } from "fs";
import path from "path";
import { pathToFileURL } from "url";
import { makeExport } from ".";
import { exportWorkingDirectory, withDocumentText, withTextFile } from "./document-source";
import type { ExportItem } from "./export-items";
import type { ExporterOptions } from "./types";
import { workspaceWikilinks } from "./wikilink-map-file";

const HTML_ITEM = "HTML.yaml";

/** The services that the HTML of a document takes. */
export interface DocumentHtmlServices {
  documents: Pick<DocumentManager, "isModified" | "isDocumentOpen" | "getDocument">;
  fsal: Pick<FSAL, "isDir">;
  config: ConfigProvider;
  assets: AssetsProvider;
  log: LogProvider;
  workspaceService: Pick<WorkspaceServiceProvider, "invoke">;
}

/**
 * The export item with an identity. The window names the item; the list of the
 * main process decides what the name means.
 */
export async function runnableExportItem(
  assets: Pick<AssetsProvider, "listExportItems">,
  id: string,
): Promise<ExportItem> {
  const entry = (await assets.listExportItems()).find((item) => item.id === id);
  if (entry === undefined) {
    throw new Error(trans("No export item has the name %s.", id));
  }
  if (entry.isInvalid) {
    throw new Error(trans("The export item %s cannot run: %s", entry.id, entry.reason));
  }
  return entry;
}

/** The HTML of a document without a page around it. */
export interface HtmlFragment {
  html: string;
  /** The URL of the folder that a relative address of the HTML starts from */
  base: string;
}

/** Runs the HTML item on one text and answers the file that it wrote and its working directory. */
async function exportHtml(
  app: DocumentHtmlServices,
  documentPath: string,
  textFile: string,
  targetDirectory: string,
  fragment?: ExporterOptions["fragment"],
): Promise<{ file: string; cwd: string }> {
  const cwd = await exportWorkingDirectory(app, documentPath, textFile);
  const { name, base, dir, ext } = path.parse(documentPath);
  const output = await makeExport(
    {
      item: await runnableExportItem(app.assets, HTML_ITEM),
      targetDirectory,
      sourceFiles: [{ path: documentPath, name: base, ext, textFile }],
      cwd,
      commandSubject: { argument: documentPath, cwd: dir },
      fragment,
    },
    app.log,
    app.config,
    app.assets,
    workspaceWikilinks(app.workspaceService),
    app.workspaceService,
  );
  if (output.code !== 0 || output.targetFile === null) {
    throw new Error(
      [trans("The export of %s wrote no file.", name + ext), ...output.stderr].join("\n"),
    );
  }
  return { file: output.targetFile, cwd };
}

/** Writes the HTML export of the present text of a document into a folder. */
export async function documentPage(
  app: DocumentHtmlServices,
  documentPath: string,
  targetDirectory: string,
): Promise<string> {
  return await withDocumentText(
    app.documents,
    documentPath,
    async (textFile) => (await exportHtml(app, documentPath, textFile, targetDirectory)).file,
  );
}

/** The HTML of an excerpt of a document. */
export async function documentFragment(
  app: DocumentHtmlServices,
  documentPath: string,
  { text, numbering }: Pick<DocumentExcerpt, "text" | "numbering">,
): Promise<HtmlFragment> {
  const target = await fs.mkdtemp(path.join(electronApp.getPath("temp"), "zettlr-html-"));
  return await withTextFile(
    documentPath,
    text,
    async (textFile) => await exportHtml(app, documentPath, textFile, target, { numbering }),
  )
    .then(async ({ file, cwd }) => ({
      html: await fs.readFile(file, { encoding: "utf8" }),
      base: pathToFileURL(path.join(cwd, path.sep)).href,
    }))
    .finally(async () => {
      await fs.rm(target, { recursive: true });
    });
}
