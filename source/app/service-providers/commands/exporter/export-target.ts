/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The file that an export writes
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Names the file of an export. An export of a Markdown
 *                  document to Markdown, in the folder of the document, has
 *                  the name of the document. That file is the source of the
 *                  author, so the export gets the format in its name, as an
 *                  output of Quarto does (`paper.md` gives `paper-gfm.md`).
 *
 * END HEADER
 */

import path from "path";
import type { ExporterOptions } from "./types";

/**
 * The path of the file that an export writes: never one of its documents.
 *
 * @param   options    The options of the export
 * @param   title      The name of the file without its extension
 * @param   format     The name of the format, for an export beside its source
 * @param   extension  The extension of the format
 */
export function exportTarget(
  options: Pick<ExporterOptions, "sourceFiles" | "targetDirectory">,
  title: string,
  format: string,
  extension: string,
): string {
  const target = path.join(options.targetDirectory, `${title}.${extension}`);
  return options.sourceFiles.some((source) => path.resolve(source.path) === path.resolve(target))
    ? path.join(options.targetDirectory, `${title}-${format}.${extension}`)
    : target;
}
