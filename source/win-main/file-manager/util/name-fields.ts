/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        nameFieldsOf
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The open name fields (rename, new file, new folder) of the
 *                  tree and of the file list, by the path of their row.
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import { nextTick, reactive } from "vue";

export type NameFieldKind = "rename" | "createFile" | "createDir";

export interface NameField {
  kind: NameFieldKind;
  /** The text of the field. */
  text: string;
  /** True until the field had the focus once: the first focus selects the name. */
  selectOnFocus: boolean;
  /** What had the keyboard before the field took it. */
  keyboardFrom?: Element;
}

export type FileManagerSurface = "tree" | "list";

// Both lists are virtual scrollers, which give a component instance to
// another row when the rows change or scroll. A field belongs to its row, so
// its state is kept by the path of the row and not in the instance.
const fields: Record<FileManagerSurface, Map<string, NameField>> = {
  tree: reactive(new Map()),
  list: reactive(new Map()),
};

/** The open name fields of one surface of the window, by the path of their row. */
export function nameFieldsOf(surface: FileManagerSurface): Map<string, NameField> {
  return fields[surface];
}

/**
 * Closes the name field of a path. When nothing else took the keyboard from the
 * field, it goes back to where it was, as at the end of a dialog.
 */
export function closeNameField(surface: FileManagerSurface, path: string): void {
  const from = fields[surface].get(path)?.keyboardFrom;
  fields[surface].delete(path);
  nextTick(() => {
    if (from instanceof HTMLElement && document.activeElement === document.body) {
      from.focus({ preventScroll: true });
    }
  }).catch((err) => reportError(err));
}

/** Closes the open name fields of a surface whose row is not in its list any more. */
export function closeFieldsWithoutRow(
  surface: FileManagerSurface,
  hasRow: (path: string) => boolean,
): void {
  for (const path of [...fields[surface].keys()]) {
    if (!hasRow(path)) {
      fields[surface].delete(path);
    }
  }
}

/**
 * Brings the row of a path into view. It gives false when the surface is
 * hidden or has no such row.
 */
type RevealRow = (path: string) => boolean;

const revealers: Partial<Record<FileManagerSurface, RevealRow>> = {};

/** Sets how a row of a surface is brought into view; undefined when the surface goes. */
export function setRowRevealer(surface: FileManagerSurface, reveal: RevealRow | undefined): void {
  revealers[surface] = reveal;
}

/**
 * Open the rename field of the row of `filePath`, in the list or the tree,
 * whichever shows that row (#202): the context menu of a row and the key of
 * "Rename file" ask for the name in one field.
 *
 * @param   filePath  The path of the file
 * @param   name      The name of the file, the text of the field
 *
 * @return  False when the file manager shows no row of the file
 */
export function openRowRenameField(filePath: string, name: string): boolean {
  for (const surface of ["list", "tree"] as const) {
    if (revealers[surface]?.(filePath) === true) {
      fields[surface].set(filePath, { kind: "rename", text: name, selectOnFocus: true });
      return true;
    }
  }
  return false;
}

/**
 * Whether the author sees the list of rows: a hidden file manager has no
 * width (`paneSlide`) and keeps its lists.
 */
export function isShown(list: HTMLElement): boolean {
  const box = list.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && list.checkVisibility({ visibilityProperty: true });
}
