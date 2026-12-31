/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ENCODING_NAMES
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The name of each encoding in a message to the author.
 *
 * END HEADER
 */

import type { FileEncoding } from "@dts/common/fsal";

export const ENCODING_NAMES: Record<FileEncoding, string> = {
  "utf-8": "UTF-8",
  "utf-16le": "UTF-16 LE",
  "utf-16be": "UTF-16 BE",
  "iso-8859-1": "ISO-8859-1",
  "windows-1252": "Windows-1252",
};
