/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        readDocumentFile function
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Reads a file for the editor: its text, and the format that
 *                  a later save gives back to it.
 *
 * END HEADER
 */

import type { FileFormat } from "@dts/common/fsal";
import { promises as fs } from "fs";
import { decodeFile } from "./file-format";
import { getFilesystemMetadata } from "./get-fs-metadata";

export interface DocumentFile {
  /** The text without its byte order mark, with LF line ends. */
  text: string;
  format: FileFormat;
  /** The modification time of the file when its text was read. */
  modtime: number;
}

export async function readDocumentFile(absPath: string): Promise<DocumentFile> {
  // The time comes first: a write between the two reads leaves an older time,
  // and the file counts as changed.
  const { modtime } = await getFilesystemMetadata(absPath);
  return { ...decodeFile(await fs.readFile(absPath)), modtime };
}
