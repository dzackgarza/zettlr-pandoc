/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The text and the working directory of an exported document
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     An export is of the text that the author sees, as the
 *                  document that it is: its path, its folder and its
 *                  resources stay. Text that is not on disk goes to a file in
 *                  a folder of this export, which is removed when the export
 *                  ends.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import isFile from "@common/util/is-file";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import type DocumentManager from "@providers/documents";
import type FSAL from "@providers/fsal";
import type WorkspaceServiceProvider from "@providers/workspace-service";
import { app as electronApp } from "electron";
import { promises as fs } from "fs";
import path from "path";

/** Runs `run` with a file that holds `text`, in a folder that is removed afterwards. */
export async function withTextFile<T>(
  documentPath: string,
  text: string,
  run: (textFile: string) => Promise<T>,
): Promise<T> {
  const scratch = await fs.mkdtemp(path.join(electronApp.getPath("temp"), "zettlr-export-"));
  const textFile = path.join(scratch, path.basename(documentPath));
  return await fs
    .writeFile(textFile, text, { encoding: "utf8" })
    .then(async () => await run(textFile))
    .finally(async () => {
      await fs.rm(scratch, { recursive: true });
    });
}

/**
 * Runs `run` with the file that holds the present text of a document: the
 * document itself, or a file with the text that is not on disk, as unsaved
 * text and the text of a document whose file another program removed.
 */
export async function withDocumentText<T>(
  documents: Pick<DocumentManager, "isModified" | "isDocumentOpen" | "getDocument">,
  documentPath: string,
  run: (textFile: string) => Promise<T>,
): Promise<T> {
  const isOnDisk =
    !documents.isModified(documentPath) &&
    (isFile(documentPath) || !documents.isDocumentOpen(documentPath));
  if (isOnDisk) {
    return await run(documentPath);
  }
  const { content } = await documents.getDocument(documentPath);
  return await withTextFile(documentPath, content, run);
}

/**
 * Reads the `zettlr.pandoc_working_dir` override out of a file's frontmatter.
 * The frontmatter holds whatever YAML the user wrote, so every step down to the
 * value is checked.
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

/**
 * The folder that an export of a document runs in: the folder of the
 * document, or the folder that its front matter names
 * (`zettlr.pandoc_working_dir`), as an absolute path or as a path from the
 * folder of the document. A name of no folder refuses the export.
 */
export async function exportWorkingDirectory(
  app: {
    fsal: Pick<FSAL, "isDir">;
    workspaceService: Pick<WorkspaceServiceProvider, "invoke">;
  },
  documentPath: string,
  textFile: string,
): Promise<string> {
  const folder = path.dirname(documentPath);
  if (!hasMarkdownExt(documentPath)) {
    return folder;
  }
  const { frontmatter } = await app.workspaceService.invoke("workspace-index", {
    command: "get-document-preview",
    payload: textFile,
  });
  const declared = frontmatterWorkingDir(frontmatter);
  if (declared === undefined) {
    return folder;
  }
  const workingDirectory = path.resolve(folder, declared);
  if (!(await app.fsal.isDir(workingDirectory))) {
    throw new Error(
      trans(
        "%s declares the working directory %s, which is no folder. The document was not exported.",
        path.basename(documentPath),
        workingDirectory,
      ),
    );
  }
  return workingDirectory;
}
