/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        withWikilinkMap
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Writes the wikilink resolutions of the files of an export
 *                  for pandoc-config's filters/wikilinks.lua, which reads the
 *                  file that PANDOC_WIKILINKS names.
 *
 * END HEADER
 */

import { readDocumentFile } from "@providers/fsal/util/document-file";
import type WorkspaceServiceProvider from "@providers/workspace-service";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import type { ExportInput, WikilinkExportMap } from "source/workspace-service/links/export-map";
import type { MinimalFile } from "./types";

/** Gives where the wikilinks of an export lead. */
export type ResolveWikilinks = (inputs: ExportInput[]) => Promise<WikilinkExportMap>;

/** The wikilinks of an export as the workspace service resolves them. */
export function workspaceWikilinks(
  service: Pick<WorkspaceServiceProvider, "invoke">,
): ResolveWikilinks {
  return async (inputs) =>
    await service.invoke("workspace-links", { command: "export-map", payload: { inputs } });
}

/**
 * Reads the text of each file of an export. The text is that of its
 * `textFile`; a link resolves from the document `path`.
 */
export async function exportInputs(sourceFiles: MinimalFile[]): Promise<ExportInput[]> {
  return await Promise.all(
    sourceFiles.map(async (file) => ({
      path: file.path,
      markdown: (await readDocumentFile(file.textFile)).text,
    })),
  );
}

/**
 * Writes the wikilink resolutions of `inputs` to a file, runs `run` with the
 * path of that file, and removes the file afterwards.
 */
export async function withWikilinkMap<T>(
  inputs: ExportInput[],
  resolveWikilinks: ResolveWikilinks,
  run: (mapFile: string) => Promise<T>,
): Promise<T> {
  const map = await resolveWikilinks(inputs);
  const mapDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "zettlr-wikilinks-"));
  const mapFile = path.join(mapDirectory, "wikilinks.json");
  await fs.writeFile(mapFile, JSON.stringify(map), "utf8");
  try {
    return await run(mapFile);
  } finally {
    await fs.rm(mapDirectory, { recursive: true, force: true });
  }
}
