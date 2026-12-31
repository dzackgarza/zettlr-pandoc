/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        readDocumentFile function
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Reads a file for the editor: its text, and what a later
 *                  save needs to write the same kind of file.
 *
 * END HEADER
 */

import { promises as fs } from "fs";
import extractBOM from "./extract-bom";
import { extractLinefeed } from "./extract-linefeed";
import { getFilesystemMetadata } from "./get-fs-metadata";

export interface DocumentFile {
  /** The text without its byte order mark, with LF line ends. */
  text: string;
  bom: string;
  linefeed: string;
  /** The modification time of the file when its text was read. */
  modtime: number;
}

export async function readDocumentFile(absPath: string): Promise<DocumentFile> {
  // The time comes first: a write between the two reads leaves an older time,
  // and the file counts as changed.
  const { modtime } = await getFilesystemMetadata(absPath);
  const content = await fs.readFile(absPath, { encoding: "utf8" });
  const bom = extractBOM(content);
  return {
    // Mixed line ends are split too. A save then writes the line end that the
    // file has most.
    text: content
      .substring(bom.length)
      .split(/\r\n|\n\r|\n|\r/g)
      .join("\n"),
    bom,
    linefeed: extractLinefeed(content),
    modtime,
  };
}
