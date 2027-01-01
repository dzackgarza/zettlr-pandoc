/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        importFilters
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The kinds of files that the file dialog of an import offers.
 *
 * END HEADER
 */

import { import_files as FORMATS } from "@common/data.json";
import { trans } from "@common/i18n-main";
import { EXT2READER } from "@common/pandoc-util/pandoc-maps";
import { MD_EXT } from "@dzack/pandoc-editor/util/file-extension";
import type { FileFilter } from "electron";

/** The extensions of all files that an import reads, without the dot. */
export function importedExtensions(): string[] {
  return [
    ...new Set([
      ...MD_EXT.map((extension) => extension.slice(1)),
      "textbundle",
      "textpack",
      ...Object.keys(EXT2READER),
    ]),
  ];
}

/**
 * The entries of the dialog. It opens with the first one, which shows each
 * file that an import reads. "All Files" is the last one: the GTK dialog puts
 * that entry at the end and opens with the entry after it.
 */
export function importFilters(): FileFilter[] {
  return [
    { name: trans("All supported files"), extensions: importedExtensions() },
    ...FORMATS.map(([name, ...extensions]) => ({ name, extensions })),
    { name: trans("All Files"), extensions: ["*"] },
  ];
}
